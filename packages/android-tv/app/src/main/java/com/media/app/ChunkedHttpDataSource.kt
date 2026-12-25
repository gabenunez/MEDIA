package com.media.app

import androidx.media3.common.C
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.HttpUtil
import java.io.EOFException
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit

internal class ProgressiveChunkReadPolicy(
    private val clockMs: () -> Long,
) {
    private var activeIoMs = 0L

    val isExpired: Boolean get() = activeIoMs >= MAX_ACTIVE_IO_MS

    fun reset() {
        activeIoMs = 0L
    }

    // Media3 can leave an HTTP range open while a full playback buffer drains.
    // Time only the calls that could be waiting for bytes from the server.
    inline fun <T> trackIo(block: () -> T): T {
        val startedAt = clockMs()
        try {
            return block()
        } finally {
            activeIoMs += clockMs() - startedAt
        }
    }

    companion object {
        const val MAX_ACTIVE_IO_MS = 25_000L
    }
}

/**
 * Keep HTTP requests bounded without exposing chunk boundaries to Media3.
 * Returning the first Range's length or EOF makes the extractor treat a
 * normal boundary as a truncated file (or the end of the title).
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class ChunkedHttpDataSource(
    private val upstream: HttpDataSource,
    private val maxChunkBytes: Long,
    private val lookAheadFactory: HttpDataSource.Factory? = null,
) : HttpDataSource by upstream {
    private var request: DataSpec? = null
    private var consumed = 0L
    private var total = 0L
    private var chunkRemaining = 0L
    private var pending: OrderedRangeReadAhead? = null
    private var cached: OrderedRangeReadAhead? = null
    private var cachedOffset = 0
    private var attemptedLookAhead = false
    private var upstreamOpen = false
    private val chunkBytes = if (lookAheadFactory == null) maxChunkBytes else
        minOf(maxChunkBytes, OrderedRangeReadAhead.MAX_BYTES.toLong())
    private val chunkReadPolicy = ProgressiveChunkReadPolicy { TimeUnit.NANOSECONDS.toMillis(System.nanoTime()) }

    override fun open(dataSpec: DataSpec): Long {
        if (dataSpec.length in 1..chunkBytes) return upstream.open(dataSpec)

        openChunk(dataSpec.subrange(0L, chunkBytes))
        val contentRange = upstream.responseHeaders.entries
            .firstOrNull { it.key.equals("Content-Range", ignoreCase = true) }
            ?.value?.firstOrNull()
        val size = HttpUtil.getDocumentSize(contentRange)
        if (upstream.responseCode != 206 || size == C.LENGTH_UNSET.toLong()) {
            // A server ignoring Range must not be reopened at every boundary
            // (DefaultHttpDataSource would skip from byte zero each time).
            closeUpstream()
            return upstream.open(dataSpec)
        }

        request = dataSpec
        consumed = 0L
        val available = (size - dataSpec.position).coerceAtLeast(0L)
        total = if (dataSpec.length == C.LENGTH_UNSET.toLong()) available else minOf(available, dataSpec.length)
        chunkRemaining = minOf(chunkBytes, total)
        return total
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        val spec = request ?: return upstream.read(buffer, offset, length)
        if (length == 0) return 0
        if (consumed == total) return C.RESULT_END_OF_INPUT
        if (chunkRemaining == 0L) {
            closeUpstream()
            cached = pending
            pending = null
            cachedOffset = 0
            chunkRemaining = cached?.length?.toLong() ?: minOf(chunkBytes, total - consumed)
            if (cached == null) openChunk(spec.subrange(consumed, chunkRemaining))
        }
        val ready = cached
        if (ready != null) {
            val count = ready.read(cachedOffset, buffer, offset, length)
            if (count > 0) {
                cachedOffset += count
                consumed += count
                chunkRemaining -= count
                if (chunkRemaining == 0L) {
                    ready.abandon()
                    cached = null
                }
                return count
            }
            // A short response cannot create a gap or replay bytes. Reopen
            // at the next position already expected by the extractor.
            ready.abandon()
            cached = null
            PlaybackDiag.event("RANGE_AHEAD_RETRY", "pos" to spec.position + consumed, "len" to chunkRemaining)
            openChunk(spec.subrange(consumed, chunkRemaining))
        } else if (chunkReadPolicy.isExpired) {
            throw SocketTimeoutException("HTTP range exceeded ${ProgressiveChunkReadPolicy.MAX_ACTIVE_IO_MS}ms of active I/O")
        }

        val count = chunkReadPolicy.trackIo {
            upstream.read(buffer, offset, minOf(length.toLong(), chunkRemaining).toInt())
        }
        if (count == C.RESULT_END_OF_INPUT) throw EOFException("Truncated HTTP range at ${spec.position + consumed}")
        consumed += count
        chunkRemaining -= count
        // Skip metadata probes and short seeks. Wait for some bytes actually
        // consumed from this foreground range before pipelining the next one.
        if (chunkRemaining in 1L..(chunkBytes - 256 * 1024)) {
            maybeReadAhead(spec)
        }
        return count
    }

    private fun maybeReadAhead(spec: DataSpec) {
        val sourceFactory = lookAheadFactory ?: return
        if (attemptedLookAhead || spec.httpMethod != DataSpec.HTTP_METHOD_GET) return
        attemptedLookAhead = true
        val relativeStart = consumed + chunkRemaining
        val length = minOf(chunkBytes, total - relativeStart)
        if (length <= 0L) return
        val next = spec.subrange(relativeStart, length)
        val documentSize = HttpUtil.getDocumentSize(upstream.responseHeaders.entries
            .firstOrNull { it.key.equals("Content-Range", ignoreCase = true) }?.value?.firstOrNull())
        if (documentSize == C.LENGTH_UNSET.toLong()) return
        pending = OrderedRangeReadAhead.start(length.toInt()) { readAhead ->
            val source = sourceFactory.createDataSource()
            val policy = ProgressiveChunkReadPolicy { TimeUnit.NANOSECONDS.toMillis(System.nanoTime()) }
            val startedAt = System.nanoTime()
            var bytesRead = 0L
            PlaybackDiag.event("RANGE_AHEAD_START", "pos" to next.position, "len" to length)
            try {
                policy.trackIo { source.open(next) }
                val actualRange = source.responseHeaders.entries
                    .firstOrNull { it.key.equals("Content-Range", ignoreCase = true) }?.value?.firstOrNull()
                if (source.responseCode != 206 ||
                    actualRange != "bytes ${next.position}-${next.position + length - 1}/$documentSize"
                ) return@start
                readAhead.produce { target, offset, size ->
                    if (policy.isExpired) throw SocketTimeoutException("Progressive read-ahead timed out")
                    policy.trackIo { source.read(target, offset, size) }.also { count ->
                        if (count > 0) bytesRead += count
                    }
                }
            } catch (_: java.io.IOException) {
                // The original foreground connection still handles playback.
            } finally {
                runCatching { source.close() }
                PlaybackDiag.event(
                    "RANGE_AHEAD_END",
                    "bytes" to bytesRead,
                    "elapsedMs" to TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt),
                )
            }
        }
    }

    override fun close() {
        request = null
        pending?.abandon()
        cached?.abandon()
        pending = null
        cached = null
        upstreamOpen = false
        upstream.close()
    }

    private fun closeUpstream() {
        if (!upstreamOpen) return
        upstreamOpen = false
        upstream.close()
    }

    private fun openChunk(spec: DataSpec) {
        chunkReadPolicy.reset()
        attemptedLookAhead = false
        upstreamOpen = true
        chunkReadPolicy.trackIo { upstream.open(spec) }
    }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class ChunkedHttpDataSourceFactory(
    private val upstream: HttpDataSource.Factory,
    private val maxChunkBytes: Long,
    private val lookAheadFactory: HttpDataSource.Factory? = null,
) : HttpDataSource.Factory {
    override fun createDataSource(): HttpDataSource {
        return ChunkedHttpDataSource(upstream.createDataSource(), maxChunkBytes, lookAheadFactory)
    }

    override fun setDefaultRequestProperties(
        defaultRequestProperties: MutableMap<String, String>,
    ): HttpDataSource.Factory {
        upstream.setDefaultRequestProperties(defaultRequestProperties)
        return this
    }
}
