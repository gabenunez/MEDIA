package com.media.app

/** Wait for a deeper reserve when original 4K is arriving close to real time. */
internal class UhdPlaybackReserve(
    private val normalStartUs: Long,
    private val normalRebufferUs: Long,
) {
    private var preparedAtMs: Long? = null
    private var sample: Pair<Long, Long>? = null
    private var startupTargetUs: Long? = null
    private var minimumReadyAtMs: Long? = null
    private var rebufferStartedAtMs: Long? = null
    private var started = false

    fun reset(nowMs: Long) {
        preparedAtMs = nowMs
        sample = null
        startupTargetUs = null
        minimumReadyAtMs = null
        rebufferStartedAtMs = null
        started = false
    }

    fun shouldStart(bufferedUs: Long, atCapacity: Boolean, rebuffering: Boolean, nowMs: Long): Boolean {
        val regularTargetUs = if (rebuffering) normalRebufferUs else normalStartUs
        // A high-bitrate file or low-memory TV may fill the allocator before it
        // can hold the target duration. Don't wait for a reserve that cannot fit.
        if (atCapacity && bufferedUs >= minOf(regularTargetUs, 1_000_000L)) {
            started = true
            rebufferStartedAtMs = null
            return true
        }
        val targetUs = when {
            rebuffering -> {
                val beganAt = rebufferStartedAtMs ?: nowMs.also { rebufferStartedAtMs = it }
                // Don't turn the extra reserve into another long pause. Older
                // server pages also have a 20s backup watchdog during playback.
                if (nowMs - beganAt >= 12_000L) regularTargetUs else maxOf(regularTargetUs, 24_000_000L)
            }
            started -> regularTargetUs // A seek gets the usual short refill.
            else -> {
                val preparedAt = preparedAtMs ?: nowMs.also { preparedAtMs = it }
                val anchor = sample ?: (bufferedUs to nowMs).also { sample = it }
                if (bufferedUs < regularTargetUs) return false
                val minimumReadyAt = minimumReadyAtMs ?: nowMs.also { minimumReadyAtMs = it }
                // The deeper reserve is optional. Resume as soon as the minimum
                // is available if setup (including index reads) used the budget.
                if (nowMs - preparedAt >= STARTUP_BUDGET_MS ||
                    nowMs - minimumReadyAt >= EXTRA_RESERVE_BUDGET_MS
                ) regularTargetUs else startupTargetUs ?: run {
                    val elapsedMs = nowMs - anchor.second
                    val growthUs = bufferedUs - anchor.first
                    // Filling under 1.4× playback speed leaves little margin
                    // for variation in source bitrate or transfer rate.
                    val needsReserve = elapsedMs >= 2_000L && growthUs < elapsedMs * 1_400L
                    (if (needsReserve) maxOf(regularTargetUs, 36_000_000L) else regularTargetUs)
                        .also { startupTargetUs = it }
                }
            }
        }
        if (bufferedUs < targetUs) return false
        started = true
        rebufferStartedAtMs = null
        return true
    }

    private companion object {
        const val STARTUP_BUDGET_MS = 15_000L
        const val EXTRA_RESERVE_BUDGET_MS = 5_000L
    }
}
