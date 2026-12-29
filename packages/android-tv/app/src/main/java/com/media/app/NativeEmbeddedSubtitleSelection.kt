package com.media.app

import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.Tracks

internal data class NativeEmbeddedSubtitleChoice(
    val group: Tracks.Group,
    val trackIndex: Int,
)

/** Resolve an embedded bitmap subtitle by its ordinal among bitmap text tracks. */
internal object NativeEmbeddedSubtitleSelection {
    fun isBitmapFormat(mimeType: String?): Boolean =
        mimeType == MimeTypes.APPLICATION_PGS || mimeType == MimeTypes.APPLICATION_VOBSUB

    fun find(groups: Iterable<Tracks.Group>, ordinal: Int): NativeEmbeddedSubtitleChoice? {
        if (ordinal < 0) return null
        var current = 0
        for (group in groups) {
            if (group.type != C.TRACK_TYPE_TEXT) continue
            for (trackIndex in 0 until group.length) {
                val format = group.getTrackFormat(trackIndex)
                if (!isBitmapFormat(format.sampleMimeType)) continue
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
