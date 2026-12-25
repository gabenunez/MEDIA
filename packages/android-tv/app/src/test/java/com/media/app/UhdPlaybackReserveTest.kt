package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UhdPlaybackReserveTest {
    private val reserve = UhdPlaybackReserve(8_000_000L, 8_000_000L)

    @Test
    fun keepsTheShortStartupOnAConnectionWithHeadroom() {
        assertFalse(reserve.shouldStart(1_000_000L, false, false, 1_000L))
        assertTrue(reserve.shouldStart(8_000_000L, false, false, 4_000L))
    }

    @Test
    fun slowButSteadyResumeWaitsAtMostFiveExtraSecondsOncePlayable() {
        reserve.reset(0L)
        assertFalse(reserve.shouldStart(1_000_000L, false, false, 1_000L))
        assertFalse(reserve.shouldStart(8_000_000L, false, false, 8_000L))
        assertFalse(reserve.shouldStart(12_000_000L, false, false, 12_999L))
        assertTrue(reserve.shouldStart(12_000_000L, false, false, 13_000L))
        assertTrue(reserve.shouldStart(8_000_000L, false, false, 14_000L)) // Seek.
    }

    @Test
    fun resumeCountsIndexReadsAgainstTheOptionalStartupBudget() {
        reserve.reset(0L)
        assertFalse(reserve.shouldStart(0L, false, false, 5_000L))
        assertFalse(reserve.shouldStart(8_000_000L, false, false, 14_999L))
        assertTrue(reserve.shouldStart(8_000_000L, false, false, 15_000L))
    }

    @Test
    fun expiredBudgetStillWaitsForTheMinimumPlayableData() {
        reserve.reset(0L)
        assertFalse(reserve.shouldStart(3_000_000L, false, false, 18_000L))
        assertTrue(reserve.shouldStart(8_000_000L, false, false, 20_000L))
    }

    @Test
    fun anUnderrunRefillsDeeperButTheMemoryLimitCanReleaseTheGate() {
        assertTrue(reserve.shouldStart(8_000_000L, true, false, 7_000L))
        assertFalse(reserve.shouldStart(8_000_000L, false, true, 20_000L))
        assertTrue(reserve.shouldStart(24_000_000L, false, true, 30_000L))
        assertTrue(reserve.shouldStart(5_000_000L, true, true, 45_000L))
        assertFalse(reserve.shouldStart(0L, true, true, 46_000L))
    }

    @Test
    fun longerMidMoviePauseStopsWaitingForTheExtraReserve() {
        assertFalse(reserve.shouldStart(0L, false, true, 20_000L))
        assertFalse(reserve.shouldStart(8_000_000L, false, true, 31_999L))
        assertTrue(reserve.shouldStart(8_000_000L, false, true, 32_000L))
    }
}
