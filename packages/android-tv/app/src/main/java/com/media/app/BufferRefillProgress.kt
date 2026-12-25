package com.media.app

/** A refill is making progress only when more playable media becomes available. */
internal class BufferRefillProgress {
    private var bufferedEndMs: Long? = null
    var lastAdvanceAtMs: Long? = null
        private set

    fun update(refilling: Boolean, bufferedEndMs: Long, nowMs: Long): Boolean {
        if (!refilling) {
            clear()
            return false
        }
        val previousEnd = this.bufferedEndMs
        if (previousEnd == null || bufferedEndMs < previousEnd - 1_000L) {
            // Initial sample, or a seek that discarded the previous buffer.
            this.bufferedEndMs = bufferedEndMs
            lastAdvanceAtMs = null
        } else if (bufferedEndMs >= previousEnd + 250L) {
            this.bufferedEndMs = bufferedEndMs
            lastAdvanceAtMs = nowMs
        }
        return lastAdvanceAtMs?.let { nowMs - it < 5_000L } ?: false
    }

    fun clear() {
        bufferedEndMs = null
        lastAdvanceAtMs = null
    }
}
