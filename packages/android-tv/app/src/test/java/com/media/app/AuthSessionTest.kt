package com.media.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthSessionTest {
    @Test
    fun rememberedTokenRestoresPersistentCookiesForBothShells() {
        val cookies = AuthSession.webViewCookies("https://media.example.com/reel", "tv_token")
        val attributes = "Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000; Secure"
        assertEquals(listOf("media_session=tv_token; $attributes", "reel_session=tv_token; $attributes"), cookies)
    }

    @Test
    fun legacyTokenStillRestoresOverLanWithoutExtendingItsLifetime() {
        val cookies = AuthSession.webViewCookies("http://media.local:8096", "legacy.token")
        assertTrue(cookies.all { it.contains("Path=/") })
        assertFalse(cookies.any { it.contains("Max-Age") || it.contains("Secure") })
    }

    @Test
    fun cookieLookupUrls_includesPathAndOriginVariants() {
        val urls = AuthSession.cookieLookupUrls("https://media.example.com/reel")
        assertTrue(urls.contains("https://media.example.com/reel"))
        assertTrue(urls.contains("https://media.example.com/reel/"))
        assertTrue(urls.contains("https://media.example.com"))
        assertTrue(urls.contains("https://media.example.com/"))
        assertEquals(4, urls.size)
    }
}
