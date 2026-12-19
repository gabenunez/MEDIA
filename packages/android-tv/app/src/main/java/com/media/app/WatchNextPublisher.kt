package com.media.app

/** Optional launcher integration. Play builds compile only the no-op factory. */
interface WatchNextPublisher {
    fun update(
        payload: PlaybackPayload,
        positionMs: Long,
        durationMs: Long,
        ended: Boolean,
        engagedAtMs: Long,
    )
}
