package com.media.app

import org.json.JSONObject

data class PlaybackPayload(
    val url: String,
    val title: String,
    val posterUrl: String?,
    val fileId: Int,
    val itemType: String,
    val startSeconds: Double,
    val durationMs: Long,
    val isHls: Boolean,
    val subtitleUrl: String?,
    val isHdr: Boolean,
    val dolbyVision: Boolean,
    /** Keep the current player running until this payload is ready to take over. */
    val handoff: Boolean,
    /** Source coded height when known — picks a tighter ExoPlayer buffer for UHD. */
    val sourceHeight: Int,
    /** Source coded width when known. */
    val sourceWidth: Int,
    val sourceFps: Float = 0f,
    /** Zero-based audio stream ordinal selected in the server probe, or -1. */
    val audioTrackIndex: Int = -1,
    /** Zero-based embedded bitmap subtitle ordinal rendered directly by Media3, or -1. */
    val embeddedSubtitleIndex: Int = -1,
    /** Active MEDIA! profile sent with native media requests, or 0 when unknown. */
    val profileId: Int = 0,
) {
    /** Media3 may omit frame rate on MKV and MPEG-TS. Prefer the active track when known. */
    fun contentFrameRate(trackFps: Float?): Float =
        trackFps?.takeIf { it.isFinite() && it > 0f }
            ?: sourceFps.takeIf { it.isFinite() && it > 0f }
            ?: 0f

    /**
     * Prefer the UHD mid-band buffer when coded size is UHD or still unknown.
     * Unknown defaults to the safe profile so an older web shell cannot ask
     * ExoPlayer to hold ~2 minutes of 4K before the hard byte ceiling applies.
     *
     * Match the shared resolution tiers' 4K slack for mod-16 crops and scope
     * encodes (e.g. 3835x1632) instead of requiring a full 3840-pixel width.
     */
    val isUhd: Boolean
        get() {
            if (sourceHeight <= 0 && sourceWidth <= 0) return true
            val longSide = maxOf(sourceHeight, sourceWidth)
            val shortSide = minOf(sourceHeight, sourceWidth)
            return longSide >= 3800 || shortSide >= 2000
        }


    companion object {
        fun parse(json: String): PlaybackPayload? {
            return try {
                val obj = JSONObject(json)
                PlaybackPayload(
                    url = PlaybackUrl.sanitize(obj.getString("url")),
                    title = obj.optString("title", "MEDIA!"),
                    posterUrl = obj.optString("posterUrl").takeIf { it.isNotBlank() }
                        ?.let(PlaybackUrl::sanitize),
                    fileId = obj.getInt("fileId"),
                    itemType = obj.getString("itemType"),
                    startSeconds = obj.optDouble("startSeconds", 0.0),
                    durationMs = obj.optLong("durationMs", 0L),
                    isHls = obj.optBoolean("isHls", false),
                    subtitleUrl = obj.optString("subtitleUrl").takeIf { it.isNotBlank() }
                        ?.let(PlaybackUrl::sanitize),
                    isHdr = obj.optBoolean("isHdr", false),
                    dolbyVision = obj.optBoolean("dolbyVision", false),
                    handoff = obj.optBoolean("handoff", false),
                    sourceHeight = obj.optInt("sourceHeight", 0),
                    sourceWidth = obj.optInt("sourceWidth", 0),
                    sourceFps = obj.optDouble("sourceFps", 0.0).toFloat(),
                    audioTrackIndex = obj.optInt("audioTrackIndex", -1),
                    embeddedSubtitleIndex = obj.optInt("embeddedSubtitleIndex", -1),
                    profileId = obj.optInt("profileId", 0),
                )
            } catch (_: Exception) {
                null
            }
        }
    }
}
