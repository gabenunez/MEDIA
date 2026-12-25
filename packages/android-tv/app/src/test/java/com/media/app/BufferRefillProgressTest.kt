package com.media.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BufferRefillProgressTest {
    @Test
    fun slowButDecodableRefillsStayHealthyAndRealStallsStillExpire() {
        val refill = BufferRefillProgress()
        assertFalse(refill.update(true, 1_000L, 0L))
        assertTrue(refill.update(true, 1_500L, 4_000L))
        assertTrue(refill.update(true, 2_000L, 8_000L))
        assertTrue(refill.update(true, 2_500L, 12_000L))
        assertEquals(12_000L, refill.lastAdvanceAtMs)
        assertFalse(refill.update(true, 2_500L, 17_000L))
        assertEquals(12_000L, refill.lastAdvanceAtMs)
    }

    @Test
    fun seekingOrLeavingBufferingDoesNotCarryAnOldRefillIntoANewPosition() {
        val refill = BufferRefillProgress()
        refill.update(true, 10_000L, 0L)
        assertTrue(refill.update(true, 10_500L, 1_000L))
        assertFalse(refill.update(true, 2_000L, 2_000L))
        assertNull(refill.lastAdvanceAtMs)
        assertTrue(refill.update(true, 2_300L, 3_000L))
        assertFalse(refill.update(false, 2_500L, 4_000L))
        assertNull(refill.lastAdvanceAtMs)
    }
}
