package com.media.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerPreferencesTest {
    @Test
    fun playBuildRejectsCleartextServerAddresses() {
        assertFalse(ServerPreferences.isAllowedServerUrl("http://media.example.com", allowCleartext = false))
        assertTrue(ServerPreferences.isAllowedServerUrl("https://media.example.com:8443/media-app", allowCleartext = false))
        assertTrue(ServerPreferences.isAllowedServerUrl("http://192.168.1.10:1818", allowCleartext = true))
        assertFalse(ServerPreferences.isAllowedServerUrl("https://", allowCleartext = false))
    }

    @Test
    fun normalize_keepsHttpsUrlWithoutPortAndWithPath() {
        assertEquals(
            "https://media.example.com/media-app",
            ServerPreferences.normalizeServerUrl(
                "https://media.example.com/media-app",
                "1818",
            ),
        )
    }

    @Test
    fun normalize_keepsHttpsUrlWhenPortFieldEmpty() {
        assertEquals(
            "https://media.example.com/media-app",
            ServerPreferences.normalizeServerUrl(
                "https://media.example.com/media-app",
                "",
            ),
        )
    }

    @Test
    fun normalize_omitsDefaultHttpsPort() {
        assertEquals(
            "https://media.example.com/media-app",
            ServerPreferences.normalizeServerUrl(
                "https://media.example.com:443/media-app",
                "",
            ),
        )
    }

    @Test
    fun normalize_publicHostWithPathDefaultsToHttpsWithoutPort() {
        assertEquals(
            "https://media.example.com/media-app",
            ServerPreferences.normalizeServerUrl(
                "media.example.com/media-app",
                "",
            ),
        )
    }

    @Test
    fun normalize_doesNotAppendPortAfterPath() {
        assertEquals(
            "http://media.example.com:1818/media-app",
            ServerPreferences.normalizeServerUrl(
                "media.example.com/media-app",
                "1818",
            ),
        )
    }

    @Test
    fun normalize_lanHostDefaultsToMediaPort() {
        assertEquals(
            "http://192.168.1.10:1818",
            ServerPreferences.normalizeServerUrl("192.168.1.10", ""),
        )
    }

    @Test
    fun normalize_lanHostUsesExplicitPort() {
        assertEquals(
            "http://10.0.0.5:9000",
            ServerPreferences.normalizeServerUrl("10.0.0.5", "9000"),
        )
    }

    @Test
    fun normalize_rejectsEmptyHost() {
        assertNull(ServerPreferences.normalizeServerUrl("   ", "1818"))
    }

    @Test
    fun isLanOrLocalHost_detectsPrivateRanges() {
        assertTrue(ServerPreferences.isLanOrLocalHost("192.168.1.10"))
        assertTrue(ServerPreferences.isLanOrLocalHost("10.0.0.1"))
        assertTrue(ServerPreferences.isLanOrLocalHost("172.16.4.2"))
        assertTrue(ServerPreferences.isLanOrLocalHost("localhost"))
        assertTrue(ServerPreferences.isLanOrLocalHost("media.local"))
        assertFalse(ServerPreferences.isLanOrLocalHost("media.example.com"))
        assertFalse(ServerPreferences.isLanOrLocalHost("example.com"))
    }
}
