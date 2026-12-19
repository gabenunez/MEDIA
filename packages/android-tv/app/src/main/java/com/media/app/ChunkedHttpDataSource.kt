package com.media.app

import androidx.media3.common.C
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.HttpUtil
import java.io.EOFException

/**
 * Keep HTTP requests bounded without exposing chunk boundaries to Media3.
 * Returning the first Range's length or EOF makes the extractor treat a
 * normal boundary as a truncated file (or the end of the title).
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class ChunkedHttpDataSource(
    private val upstream: HttpDataSource,
    private val maxChunkBytes: Long,
) : HttpDataSource by upstream {
    private var request: DataSpec? = null
    private var consumed = 0L
    private var total = 0L
    private var chunkRemaining = 0L

    override fun open(dataSpec: DataSpec): Long {
        if (dataSpec.length in 1..maxChunkBytes) return upstream.open(dataSpec)

        upstream.open(dataSpec.subrange(0L, maxChunkBytes))
        val contentRange = upstream.responseHeaders.entries
            .firstOrNull { it.key.equals("Content-Range", ignoreCase = true) }
            ?.value?.firstOrNull()
        val size = HttpUtil.getDocumentSize(contentRange)
        if (upstream.responseCode != 206 || size == C.LENGTH_UNSET.toLong()) {
            // A server ignoring Range must not be reopened at every boundary
            // (DefaultHttpDataSource would skip from byte zero each time).
            upstream.close()
            return upstream.open(dataSpec)
        }

        request = dataSpec
        consumed = 0L
        val available = (size - dataSpec.position).coerceAtLeast(0L)
        total = if (dataSpec.length == C.LENGTH_UNSET.toLong()) available else minOf(available, dataSpec.length)
        chunkRemaining = minOf(maxChunkBytes, total)
        return total
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        val spec = request ?: return upstream.read(buffer, offset, length)
        if (length == 0) return 0
        if (consumed == total) return C.RESULT_END_OF_INPUT
        if (chunkRemaining == 0L) {
            upstream.close()
            chunkRemaining = minOf(maxChunkBytes, total - consumed)
            upstream.open(spec.subrange(consumed, chunkRemaining))
        }

        val count = upstream.read(buffer, offset, minOf(length.toLong(), chunkRemaining).toInt())
        if (count == C.RESULT_END_OF_INPUT) throw EOFException("Truncated HTTP range at ${spec.position + consumed}")
        consumed += count
        chunkRemaining -= count
        return count
    }

    override fun close() {
        request = null
        upstream.close()
    }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class ChunkedHttpDataSourceFactory(
    private val upstream: HttpDataSource.Factory,
    private val maxChunkBytes: Long,
) : HttpDataSource.Factory {
    override fun createDataSource(): HttpDataSource {
        return ChunkedHttpDataSource(upstream.createDataSource(), maxChunkBytes)
    }

    override fun setDefaultRequestProperties(
        defaultRequestProperties: MutableMap<String, String>,
    ): HttpDataSource.Factory {
        upstream.setDefaultRequestProperties(defaultRequestProperties)
        return this
    }
}
