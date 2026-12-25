package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProgressiveChunkReadPolicyTest {
    @Test
    fun abortsAProgressiveRangeThatStaysOpenLongEnoughToDrainTheUhdBuffer() {
        val openedAt = 1_000L

        assertFalse(ProgressiveChunkReadPolicy.isExpired(openedAt, 24_999L))
        assertTrue(
            ProgressiveChunkReadPolicy.isExpired(
                openedAt,
                openedAt + ProgressiveChunkReadPolicy.MAX_CHUNK_DURATION_MS,
            ),
        )
        assertFalse(ProgressiveChunkReadPolicy.isExpired(0L, Long.MAX_VALUE))
    }
}
