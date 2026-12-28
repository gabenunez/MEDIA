package com.media.app

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NativeAudioTrackSelectionTest {
    private val formats = arrayOf(
        Format.Builder().setSampleMimeType(MimeTypes.AUDIO_AC3).build(),
        Format.Builder().setSampleMimeType(MimeTypes.AUDIO_TRUEHD).build(),
        Format.Builder().setSampleMimeType(MimeTypes.AUDIO_AAC).build(),
    )

    private val group = Tracks.Group(
        TrackGroup(*formats),
        false,
        intArrayOf(
            C.FORMAT_HANDLED,
            C.FORMAT_UNSUPPORTED_TYPE,
            C.FORMAT_HANDLED,
        ),
        booleanArrayOf(false, false, false),
    )

    @Test
    fun skipsAnUnsupportedTrueHdTrackInsteadOfApplyingItsOverride() {
        assertNull(NativeAudioTrackSelection.findSupported(listOf(group), 1))
    }

    @Test
    fun resolvesSupportedAc3AndAacOrdinals() {
        assertEquals(0, NativeAudioTrackSelection.findSupported(listOf(group), 0)?.trackIndex)
        assertEquals(2, NativeAudioTrackSelection.findSupported(listOf(group), 2)?.trackIndex)
    }

    @Test
    fun ignoresNegativeAndOutOfRangeOrdinals() {
        assertNull(NativeAudioTrackSelection.findSupported(listOf(group), -1))
        assertNull(NativeAudioTrackSelection.findSupported(listOf(group), 3))
    }
}
