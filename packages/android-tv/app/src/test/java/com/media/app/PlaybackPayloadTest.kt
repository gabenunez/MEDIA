package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackPayloadTest {
    private fun payload(height: Int, width: Int) =
        PlaybackPayload(
            url = "https://example.test/media-app/api/stream/1",
            title = "MEDIA!",
            posterUrl = null,
            fileId = 1,
            itemType = "movie",
            startSeconds = 0.0,
            durationMs = 0L,
            isHls = false,
            subtitleUrl = null,
            isHdr = false,
            dolbyVision = false,
            handoff = false,
            sourceHeight = height,
            sourceWidth = width,
        )

    @Test
    fun fallsBackToProbeOnlyWhenTheActiveTrackHasNoFrameRate() {
        val film = payload(1080, 1920).copy(sourceFps = 23.976f)
        assertEquals(23.976f, film.contentFrameRate(-1f))
        assertEquals(23.976f, film.contentFrameRate(null))
        assertEquals(25f, film.contentFrameRate(25f))
        assertEquals(0f, payload(1080, 1920).contentFrameRate(Float.NaN))
    }

    @Test
    fun treatsMissingDimensionsAsUhdSafe() {
        assertTrue(payload(0, 0).isUhd)
    }

    @Test
    fun treatsExplicitUhdAsUhd() {
        assertTrue(payload(2160, 3840).isUhd)
    }

    @Test
    fun treatsCroppedAndScopeUhdAsUhd() {
        assertTrue(payload(1632, 3835).isUhd)
        assertTrue(payload(1600, 3840).isUhd)
        assertTrue(payload(2076, 3824).isUhd)
    }

    @Test
    fun treatsHdDimensionsAsNonUhd() {
        assertFalse(payload(1080, 1920).isUhd)
        assertFalse(payload(1440, 2560).isUhd)
    }

    @Test
    fun carriesTheActiveProfileForNativeRequests() {
        assertEquals(0, payload(1080, 1920).profileId)
        assertEquals(3, payload(1080, 1920).copy(profileId = 3).profileId)
    }

    @Test
    fun defaultsEmbeddedBitmapSubtitleToOffAndCarriesAnOrdinal() {
        assertEquals(-1, payload(1080, 1920).embeddedSubtitleIndex)
        assertEquals(2, payload(1080, 1920).copy(embeddedSubtitleIndex = 2).embeddedSubtitleIndex)
    }

}
