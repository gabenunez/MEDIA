package com.media.app

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NativeEmbeddedSubtitleSelectionTest {
    private val formats = arrayOf(
        Format.Builder().setSampleMimeType(MimeTypes.TEXT_SSA).build(),
        Format.Builder().setSampleMimeType(MimeTypes.APPLICATION_PGS).build(),
        Format.Builder().setSampleMimeType(MimeTypes.APPLICATION_PGS).build(),
        Format.Builder().setSampleMimeType(MimeTypes.APPLICATION_VOBSUB).build(),
    )

    private val group = Tracks.Group(
        TrackGroup(*formats),
        false,
        intArrayOf(
            C.FORMAT_HANDLED,
            C.FORMAT_HANDLED,
            C.FORMAT_HANDLED,
            C.FORMAT_HANDLED,
        ),
        booleanArrayOf(false, false, false, false),
    )

    @Test
    fun mapsOrdinalsAcrossOnlyBitmapSubtitleTracks() {
        assertEquals(1, NativeEmbeddedSubtitleSelection.find(listOf(group), 0)?.trackIndex)
        assertEquals(2, NativeEmbeddedSubtitleSelection.find(listOf(group), 1)?.trackIndex)
        assertEquals(3, NativeEmbeddedSubtitleSelection.find(listOf(group), 2)?.trackIndex)
    }

    @Test
    fun mapsMedia3WrappedBitmapCodecsByOriginalCodec() {
        val wrapped = arrayOf(
            Format.Builder()
                .setSampleMimeType(MimeTypes.APPLICATION_MEDIA3_CUES)
                .setCodecs(MimeTypes.TEXT_SSA)
                .build(),
            Format.Builder()
                .setSampleMimeType(MimeTypes.APPLICATION_MEDIA3_CUES)
                .setCodecs(MimeTypes.APPLICATION_PGS)
                .build(),
            Format.Builder()
                .setSampleMimeType(MimeTypes.APPLICATION_MEDIA3_CUES)
                .setCodecs(MimeTypes.APPLICATION_VOBSUB)
                .build(),
            Format.Builder()
                .setSampleMimeType(MimeTypes.APPLICATION_MEDIA3_CUES)
                .setCodecs(MimeTypes.APPLICATION_DVBSUBS)
                .build(),
        )
        val wrappedGroup = Tracks.Group(
            TrackGroup(*wrapped),
            false,
            IntArray(wrapped.size) { C.FORMAT_HANDLED },
            BooleanArray(wrapped.size),
        )

        assertEquals(1, NativeEmbeddedSubtitleSelection.find(listOf(wrappedGroup), 0)?.trackIndex)
        assertEquals(2, NativeEmbeddedSubtitleSelection.find(listOf(wrappedGroup), 1)?.trackIndex)
        assertEquals(3, NativeEmbeddedSubtitleSelection.find(listOf(wrappedGroup), 2)?.trackIndex)
        assertNull(NativeEmbeddedSubtitleSelection.find(listOf(wrappedGroup), 3))
    }

    @Test
    fun refusesUnsupportedOrMissingBitmapTracks() {
        val supported = Tracks.Group(
            TrackGroup(formats[1], formats[2], formats[3]),
            false,
            intArrayOf(C.FORMAT_HANDLED, C.FORMAT_UNSUPPORTED_TYPE, C.FORMAT_HANDLED),
            booleanArrayOf(false, false, false),
        )
        assertNull(NativeEmbeddedSubtitleSelection.find(listOf(supported), 1))
        assertNull(NativeEmbeddedSubtitleSelection.find(listOf(supported), -1))
        assertNull(NativeEmbeddedSubtitleSelection.find(listOf(supported), 3))
    }
}
