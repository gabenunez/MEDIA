package com.media.app

import android.net.MediaTestUri
import androidx.media3.common.C
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ChunkedHttpDataSourceTest {
    @Test
    fun keepsBothPrefetchWorkersBusyWhileCachedBytesAreConsumed() {
        val chunk = CHUNK.toLong()
        val size = 6 * CHUNK
        val gateTwo = CountDownLatch(1)
        val gateThree = CountDownLatch(1)
        val foreground = FakeRangeBackend("foreground", size)
        val lookAhead =
            FakeRangeBackend(
                role = "lookahead",
                size = size,
                gates = mapOf(2L * chunk to gateTwo, 3L * chunk to gateThree),
            )
        val source = newSource(foreground, lookAhead)
        try {
            assertEquals(size.toLong(), source.open(DataSpec(MediaTestUri())))

            readAndVerify(source, absoluteStart = 0L, length = CHUNK)

            awaitOpened(lookAhead, 2L * chunk)
            awaitOpened(lookAhead, 3L * chunk)
            assertEquals(1L, gateTwo.count)
            assertEquals(1L, gateThree.count)

            // The cached range is already draining while both workers are
            // still fetching later ranges in parallel.
            readAndVerify(source, absoluteStart = chunk, length = CHUNK / 2)
            assertFalse(lookAhead.finishedStarts.contains(2L * chunk))
            assertFalse(lookAhead.finishedStarts.contains(3L * chunk))

            gateTwo.countDown()
            gateThree.countDown()
            readAndVerify(
                source,
                absoluteStart = chunk + CHUNK / 2,
                length = size - CHUNK - CHUNK / 2,
            )

            assertEquals(listOf(0L), foreground.opened.map { it.position })
            assertEquals(
                (1 until size / CHUNK).map { it * chunk },
                lookAhead.opened.map { it.position }.sorted(),
            )
        } finally {
            gateTwo.countDown()
            gateThree.countDown()
            source.close()
        }
    }

    @Test
    fun partialPrefetchFailureResumesAtTheExactUnreadByteWithoutGapOrReplay() {
        val chunk = CHUNK.toLong()
        val size = 6 * CHUNK
        val partialBytes = 128 * 1024
        val foreground = FakeRangeBackend("foreground", size)
        val lookAhead =
            FakeRangeBackend(
                role = "lookahead",
                size = size,
                partialFailureAt = chunk,
                partialBytes = partialBytes,
            )
        val source = newSource(foreground, lookAhead)
        try {
            assertEquals(size.toLong(), source.open(DataSpec(MediaTestUri())))

            readAndVerify(source, absoluteStart = 0L, length = CHUNK)
            readAndVerify(source, absoluteStart = chunk, length = partialBytes)

            // The next read consumes the failed prefix, then the source must
            // retry only the missing tail before continuing with the ranges
            // already queued behind it.
            readAndVerify(
                source,
                absoluteStart = chunk + partialBytes,
                length = size - CHUNK - partialBytes,
            )

            assertEquals(
                listOf(
                    OpenedRange("foreground", 0L, chunk),
                    OpenedRange("foreground", chunk + partialBytes, chunk - partialBytes),
                ),
                foreground.opened,
            )
        } finally {
            source.close()
        }
    }

    @Test
    fun closingAndSeekingAbandonsOldRangesAndRestartsAtTheNewPosition() {
        val chunk = CHUNK.toLong()
        val size = 8 * CHUNK
        val oldGate = CountDownLatch(1)
        val foreground = FakeRangeBackend("foreground", size)
        val lookAhead =
            FakeRangeBackend(
                role = "lookahead",
                size = size,
                gates = mapOf(chunk to oldGate),
            )
        val source = newSource(foreground, lookAhead)
        try {
            assertEquals(size.toLong(), source.open(DataSpec(MediaTestUri())))
            readAndVerify(source, absoluteStart = 0L, length = 384 * 1024)
            awaitOpened(lookAhead, chunk)

            source.close()
            oldGate.countDown()

            val seekPosition = 4L * chunk
            assertEquals(
                size.toLong() - seekPosition,
                source.open(DataSpec(MediaTestUri(), seekPosition, C.LENGTH_UNSET.toLong())),
            )
            readAndVerify(source, absoluteStart = seekPosition, length = (size - seekPosition).toInt())

            assertEquals(listOf(0L, seekPosition), foreground.opened.map { it.position })
            assertTrue(lookAhead.opened.any { it.position == chunk })
            assertTrue(lookAhead.opened.any { it.position == 5L * chunk })
        } finally {
            oldGate.countDown()
            source.close()
        }
    }

    private fun newSource(
        foreground: FakeRangeBackend,
        lookAhead: FakeRangeBackend,
    ): ChunkedHttpDataSource {
        val factory = ChunkedHttpDataSourceFactory(foreground, CHUNK.toLong(), lookAhead)
        return factory.createDataSource() as ChunkedHttpDataSource
    }

    private fun readAndVerify(source: HttpDataSource, absoluteStart: Long, length: Int) {
        val buffer = ByteArray(64 * 1024)
        var read = 0
        while (read < length) {
            val wanted = minOf(buffer.size, length - read)
            val count = source.read(buffer, 0, wanted)
            assertTrue("Expected $wanted bytes at ${absoluteStart + read}, got $count", count > 0)
            for (index in 0 until count) {
                val expected = byteAt(absoluteStart + read + index)
                assertEquals(
                    "Mismatch at byte ${absoluteStart + read + index}",
                    expected,
                    buffer[index],
                )
            }
            read += count
        }
    }

    private fun awaitOpened(backend: FakeRangeBackend, position: Long) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (backend.opened.none { it.position == position }) {
            assertTrue(
                "Timed out waiting for prefetch at $position; saw ${backend.opened}",
                System.nanoTime() < deadline,
            )
            Thread.sleep(10)
        }
    }

    private data class OpenedRange(val role: String, val position: Long, val length: Long)

    private class FakeRangeBackend(
        private val role: String,
        private val size: Int,
        private val partialFailureAt: Long? = null,
        private val partialBytes: Int = 0,
        private val gates: Map<Long, CountDownLatch> = emptyMap(),
    ) : HttpDataSource.Factory {
        val opened = CopyOnWriteArrayList<OpenedRange>()
        val finishedStarts = CopyOnWriteArrayList<Long>()

        override fun createDataSource(): HttpDataSource = FakeSource()

        override fun setDefaultRequestProperties(
            defaultRequestProperties: MutableMap<String, String>,
        ): HttpDataSource.Factory = this

        private inner class FakeSource : HttpDataSource {
            private var start = 0L
            private var rangeLength = 0
            private var remaining = 0
            private var readSoFar = 0

            override fun open(dataSpec: DataSpec): Long {
                start = dataSpec.position
                val requested =
                    if (dataSpec.length == C.LENGTH_UNSET.toLong()) size - start else dataSpec.length
                check(start >= 0L && requested > 0L && start + requested <= size.toLong()) {
                    "Invalid range $start+$requested for $size"
                }
                rangeLength = requested.toInt()
                remaining = rangeLength
                readSoFar = 0
                opened.add(OpenedRange(role, start, requested))
                return requested
            }

            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                val gate = gates[start]
                if (gate != null && !gate.await(5, TimeUnit.SECONDS)) {
                    throw IOException("Timed out waiting for test gate at $start")
                }
                if (remaining <= 0) return C.RESULT_END_OF_INPUT
                val failAfter = partialBytes.takeIf { partialFailureAt == start }
                if (failAfter != null && readSoFar >= failAfter) {
                    throw IOException("Injected partial range failure at $start")
                }
                val allowedByFailure =
                    if (failAfter == null) length else minOf(length, failAfter - readSoFar)
                val count = minOf(remaining, allowedByFailure)
                for (index in 0 until count) {
                    buffer[offset + index] = byteAt(start + readSoFar + index)
                }
                readSoFar += count
                remaining -= count
                if (remaining == 0) finishedStarts.add(start)
                return count
            }

            override fun close() = Unit
            override fun getUri() = MediaTestUri()
            override fun getResponseCode(): Int = 206
            override fun getResponseHeaders(): Map<String, List<String>> {
                val end = start + rangeLength - 1L
                return mapOf("Content-Range" to listOf("bytes $start-$end/$size"))
            }

            override fun setRequestProperty(name: String, value: String) = Unit
            override fun clearRequestProperty(name: String) = Unit
            override fun clearAllRequestProperties() = Unit
            override fun addTransferListener(transferListener: androidx.media3.datasource.TransferListener) = Unit
        }
    }

    private companion object {
        const val CHUNK = 1024 * 1024

        fun byteAt(position: Long): Byte =
            ((position % 251L).toInt() xor ((position / 251L) % 241L).toInt()).toByte()
    }
}
