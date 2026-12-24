package com.media.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerOriginTest {
    private val server = "https://media.example.com/media-app"

    @Test
    fun acceptsOnlyTheConfiguredOrigin() {
        assertTrue(ServerOrigin.matches("https://media.example.com/api/stream/1", server, false))
        assertTrue(ServerOrigin.matches("/api/subtitles/2", server, false))
        assertTrue(ServerOrigin.matches("https://MEDIA.example.com:443/media-app/api/stream/1", server, false))
    }

    @Test
    fun rejectsOtherHostsSchemesAndPorts() {
        assertFalse(ServerOrigin.matches("https://evil.example/api/stream/1", server, false))
        assertFalse(ServerOrigin.matches("https://media.example.com:8443/api/stream/1", server, false))
        assertFalse(ServerOrigin.matches("http://media.example.com/api/stream/1", server, false))
        assertFalse(ServerOrigin.matches("https://user@media.example.com/api/stream/1", server, false))
    }

    @Test
    fun cleartextRequiresExplicitOptIn() {
        val lan = "http://192.168.1.20:8096"
        assertFalse(ServerOrigin.matches("http://192.168.1.20:8096/api/stream/1", lan, false))
        assertTrue(ServerOrigin.matches("http://192.168.1.20:8096/api/stream/1", lan, true))
        assertFalse(ServerOrigin.matches("http://192.168.1.21:8096/api/stream/1", lan, true))
    }
}
