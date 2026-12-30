package com.media.app

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.Tracks

internal data class NativeEmbeddedSubtitleChoice(
    val group: Tracks.Group,
    val trackIndex: Int,
)

/** Resolve an embedded bitmap subtitle by its ordinal among bitmap text tracks. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal object NativeEmbeddedSubtitleSelection {
    private fun isNativeBitmapMimeType(mimeType: String?): Boolean {
        val normalized = mimeType?.substringBefore(',')?.trim()?.lowercase() ?: return false
        return normalized == MimeTypes.APPLICATION_PGS ||
            normalized == MimeTypes.APPLICATION_VOBSUB ||
            normalized == MimeTypes.APPLICATION_DVBSUBS
    }

    /**
     * Media3 1.6 wraps parsed subtitles as application/x-media3-cues and keeps
     * the original bitmap codec in Format.codecs. Older extractors exposed the
     * bitmap MIME type directly on sampleMimeType, so accept both shapes.
     */
    fun isBitmapFormat(format: Format): Boolean {
        val sampleMimeType = format.sampleMimeType
        if (isNativeBitmapMimeType(sampleMimeType)) return true
        if (sampleMimeType != MimeTypes.APPLICATION_MEDIA3_CUES) return false
        return format.codecs?.split(',')?.any(::isNativeBitmapMimeType) == true
    }

    fun find(groups: Iterable<Tracks.Group>, ordinal: Int): NativeEmbeddedSubtitleChoice? {
        if (ordinal < 0) return null
        var current = 0
        for (group in groups) {
            if (group.type != C.TRACK_TYPE_TEXT) continue
            for (trackIndex in 0 until group.length) {
                val format = group.getTrackFormat(trackIndex)
                if (!isBitmapFormat(format)) continue
                if (current == ordinal) {
                    return if (group.isTrackSupported(trackIndex)) {
                        NativeEmbeddedSubtitleChoice(group, trackIndex)
                    } else {
                        null
                    }
                }
                current += 1
            }
        }
        return null
    }
}
