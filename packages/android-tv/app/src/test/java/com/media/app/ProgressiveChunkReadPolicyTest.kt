package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProgressiveChunkReadPolicyTest {
    @Test
    fun boundsTimeSpentWaitingForAProgressiveRange() {
        var now = 0L
        val range = ProgressiveChunkReadPolicy { now }
        range.trackIo { now += 5_000L }
        range.trackIo { now += 19_999L }
        assertFalse(range.isExpired)
        range.trackIo { now += 1L }
        assertTrue(range.isExpired)
        range.reset()
        assertFalse(range.isExpired)
    }

    @Test
    fun aFullBufferCanPauseTheSameRangeWithoutExpiringIt() {
        var now = 0L
        val range = ProgressiveChunkReadPolicy { now }
        range.trackIo { now += 2_000L }
        now += 52_000L // 60-second buffer drains to the 8-second refill point.
        range.trackIo { now += 3_000L }
        assertFalse(range.isExpired)
        range.trackIo { now += 20_000L }
        assertTrue(range.isExpired)
    }
}
