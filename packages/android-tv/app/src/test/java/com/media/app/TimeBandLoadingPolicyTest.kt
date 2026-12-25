package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TimeBandLoadingPolicyTest {
    @Test
    fun fillsUntilMinEvenWhenOverByteCap() {
        assertTrue(
            TimeBandLoadingPolicy.shouldContinueLoading(
                bufferedUs = 10_000_000L,
                minBufferUs = 20_000_000L,
                maxBufferUs = 40_000_000L,
                allocatedBytes = 400L * 1024L * 1024L,
                maxAllocatedBytes = 240L * 1024L * 1024L,
                wasLoading = false,
            ),
        )
    }

    @Test
    fun pausesAtMaxTime() {
        assertFalse(
            TimeBandLoadingPolicy.shouldContinueLoading(
                bufferedUs = 40_000_000L,
                minBufferUs = 20_000_000L,
                maxBufferUs = 40_000_000L,
                allocatedBytes = 50L * 1024L * 1024L,
                maxAllocatedBytes = 240L * 1024L * 1024L,
                wasLoading = true,
            ),
        )
    }

    @Test
    fun pausesAtByteCapOncePastMin() {
        assertFalse(
            TimeBandLoadingPolicy.shouldContinueLoading(
                bufferedUs = 25_000_000L,
                minBufferUs = 20_000_000L,
                maxBufferUs = 40_000_000L,
                allocatedBytes = 240L * 1024L * 1024L,
                maxAllocatedBytes = 240L * 1024L * 1024L,
                wasLoading = true,
            ),
        )
    }

    @Test
    fun keepsHysteresisBetweenMinAndMaxUnderByteCap() {
        assertTrue(
            TimeBandLoadingPolicy.shouldContinueLoading(
                bufferedUs = 25_000_000L,
                minBufferUs = 20_000_000L,
                maxBufferUs = 40_000_000L,
                allocatedBytes = 80L * 1024L * 1024L,
                maxAllocatedBytes = 240L * 1024L * 1024L,
                wasLoading = true,
            ),
        )
        assertFalse(
            TimeBandLoadingPolicy.shouldContinueLoading(
                bufferedUs = 25_000_000L,
                minBufferUs = 20_000_000L,
                maxBufferUs = 40_000_000L,
                allocatedBytes = 80L * 1024L * 1024L,
                maxAllocatedBytes = 240L * 1024L * 1024L,
                wasLoading = false,
            ),
        )
    }

    @Test
    fun typicalUhdPlaybackRefillsBeforeAHighBitrateSceneCanDrainItsReserve() {
        // The Hisense paused loading with 51s buffered and only reopened at 8s.
        // It started underrunning soon afterward, despite transferring data.
        fun shouldLoad(aheadMs: Long, allocatedMb: Long) = TimeBandLoadingPolicy.shouldContinueLoading(
            bufferedUs = aheadMs * 1000L,
            minBufferUs = 8_000_000L,
            maxBufferUs = 60_000_000L,
            allocatedBytes = allocatedMb * 1024L * 1024L,
            maxAllocatedBytes = 165L * 1024L * 1024L,
            wasLoading = false,
            pausedAtBufferedUs = 51_354_000L,
        )
        assertFalse(shouldLoad(aheadMs = 40_000L, allocatedMb = 130L))
        assertFalse(shouldLoad(aheadMs = 38_000L, allocatedMb = 146L))
        assertTrue(shouldLoad(aheadMs = 38_000L, allocatedMb = 130L))
    }
}
