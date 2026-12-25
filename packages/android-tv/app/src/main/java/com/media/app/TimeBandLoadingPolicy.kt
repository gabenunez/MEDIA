package com.media.app

/**
 * Pure loading hysteresis for [TimeBandLoadControl].
 *
 * Always fill until [minBufferUs]. Pause at [maxBufferUs], or earlier once the
 * min band is met and [allocatedBytes] hits [maxAllocatedBytes] (4K safety).
 * For original UHD, a previous full buffer can trigger an earlier refill when
 * both the media duration and the allocator have room.
 */
object TimeBandLoadingPolicy {
    fun shouldContinueLoading(
        bufferedUs: Long,
        minBufferUs: Long,
        maxBufferUs: Long,
        allocatedBytes: Long,
        maxAllocatedBytes: Long,
        wasLoading: Boolean,
        pausedAtBufferedUs: Long = 0L,
    ): Boolean {
        val minUs = maxOf(minBufferUs, 500_000L)
        return when {
            bufferedUs < minUs -> true
            bufferedUs >= maxBufferUs -> false
            maxAllocatedBytes > 0L && allocatedBytes >= maxAllocatedBytes -> false
            wasLoading -> true
            // Refill a full UHD buffer before it shrinks to the emergency floor.
            // Keep both time and allocator headroom so topping up doesn't thrash.
            pausedAtBufferedUs > minUs &&
                bufferedUs < minOf(pausedAtBufferedUs * 3 / 4, pausedAtBufferedUs - 6_000_000L) &&
                (maxAllocatedBytes <= 0L || allocatedBytes <= maxAllocatedBytes * 85 / 100) -> true
            else -> false
        }
    }
}
