package com.media.app

import androidx.media3.common.C
import androidx.media3.common.Tracks

/** One audio track whose decoder passed Media3's renderer capability check. */
internal data class NativeAudioTrackChoice(
    val group: Tracks.Group,
    val trackIndex: Int,
)

internal object NativeAudioTrackSelection {
    /** Resolve a server audio-track ordinal without applying an unsupported decoder. */
    fun findSupported(groups: Iterable<Tracks.Group>, ordinal: Int): NativeAudioTrackChoice? {
        if (ordinal < 0) return null
        var current = 0
        for (group in groups) {
            if (group.type != C.TRACK_TYPE_AUDIO) continue
            for (trackIndex in 0 until group.length) {
                if (current == ordinal) {
                    return if (group.isTrackSupported(trackIndex)) {
                        NativeAudioTrackChoice(group, trackIndex)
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
