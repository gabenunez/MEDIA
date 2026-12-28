package com.media.app

import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OrderedRangeReadAheadTest {
    @Test
    fun readReturnsAUsablePrefixBeforeTheRestOfTheRangeArrives() {
        val range = OrderedRangeReadAhead(6)
        val resume = CountDownLatch(1)
        val executor = Executors.newFixedThreadPool(2)
        try {
            val producer = executor.submit {
                range.produce { out, offset, _ ->
                    if (offset == 0) {
                        byteArrayOf(1, 2, 3).copyInto(out)
                    } else {
                        check(resume.await(3, TimeUnit.SECONDS))
                        byteArrayOf(4, 5, 6).copyInto(out, offset)
                    }
                    3
                }
            }
            val data = ByteArray(6)
            val consumed = executor.submit<Int> { range.read(0, data, 0, data.size) }
            assertEquals(3, consumed.get(2, TimeUnit.SECONDS).toInt())
            resume.countDown()
            producer.get(2, TimeUnit.SECONDS)
            assertEquals(3, range.read(3, data, 3, 3))
            assertArrayEquals(byteArrayOf(1, 2, 3, 4, 5, 6), data)
        } finally {
            resume.countDown()
            executor.shutdownNow()
        }
    }

    @Test
    fun partialNetworkFailureLeavesOnlyTheUnreadTailForTheForeground() {
        val range = OrderedRangeReadAhead(7)
        range.produce { data, offset, _ ->
            if (offset != 0) throw IOException("closed connection")
            byteArrayOf(1, 2, 3).copyInto(data)
            3
        }
        val data = ByteArray(7)
        assertEquals(3, range.read(0, data, 0, data.size))
        assertEquals(-1, range.read(3, data, 3, 4))
        assertArrayEquals(byteArrayOf(1, 2, 3, 0, 0, 0, 0), data)
    }

    @Test
    fun memoryReservationCoversCachedBytesAndBothParallelFetches() {
        assertEquals(3L * 1024 * 1024, OrderedRangeReadAhead.reservedBytes(1024 * 1024L))
        assertEquals(24L * 1024 * 1024, OrderedRangeReadAhead.reservedBytes(16L * 1024 * 1024))
        assertEquals(0L, OrderedRangeReadAhead.reservedBytes(0L))
    }

    @Test
    fun abandoningARequestUnblocksAnExtractorWaitingForBytes() {
        val range = OrderedRangeReadAhead(5)
        val executor = Executors.newSingleThreadExecutor()
        val waiting = CountDownLatch(1)
        try {
            val consumed = executor.submit<Int> {
                waiting.countDown()
                range.read(0, ByteArray(5), 0, 5)
            }
            assertTrue(waiting.await(2, TimeUnit.SECONDS))
            range.abandon()
            assertEquals(-1, consumed.get(2, TimeUnit.SECONDS).toInt())
        } finally {
            executor.shutdownNow()
        }
    }
}
