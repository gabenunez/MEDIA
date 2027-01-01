package com.media.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthSessionTest {
    @Test
    fun rememberedTokenRestoresPersistentCookie() {
        val cookies = AuthSession.webViewCookies("https://media.example.com/media-app", "tv_token")
        val attributes = "Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000; Secure"
        assertEquals(listOf("media_session=tv_token; $attributes"), cookies)
    }

    @Test
    fun legacyTokenStillRestoresOverLanWithoutExtendingItsLifetime() {
        val cookies = AuthSession.webViewCookies("http://media.local:8096", "legacy.token")
        assertTrue(cookies.all { it.contains("Path=/") })
        assertFalse(cookies.any { it.contains("Max-Age") || it.contains("Secure") })
    }


    @Test
    fun mediaCookieHeaderCarriesSessionAndActiveProfile() {
        assertEquals(
            "media_session=tv_token; media_profile=3",
            AuthSession.mediaCookieHeader("tv_token", 3),
        )
        assertEquals("media_profile=3", AuthSession.mediaCookieHeader(null, 3))
        assertEquals("media_session=tv_token", AuthSession.mediaCookieHeader("tv_token", 0))
        assertEquals(null, AuthSession.mediaCookieHeader(null, 0))
    }

    @Test
    fun mediaCookieHeaderPreservesSignedProfileCookie() {
        val signedProfile = "1.${"a".repeat(43)}"
        assertEquals(
            "media_session=tv_token; media_profile=$signedProfile",
            AuthSession.mediaCookieHeader("tv_token", 1, signedProfile),
        )
        assertEquals(
            "media_profile=$signedProfile",
            AuthSession.mediaCookieHeader(null, 1, signedProfile),
        )
    }

    @Test
    fun profileCookiePrefersSignedValueForTheMatchingProfile() {
        val signedProfile = "1.${"b".repeat(43)}"
        assertEquals(
            signedProfile,
            AuthSession.profileCookieValueFromHeaders(
                listOf(
                    "media_session=tv_token; media_profile=1",
                    "media_profile=$signedProfile",
                ),
                1,
            ),
        )
    }

    @Test
    fun profileCookieRejectsMismatchedOrMalformedValues() {
        val signedProfile = "1.${"c".repeat(43)}"
        assertEquals(
            null,
            AuthSession.profileCookieValueFromHeaders(
                listOf("media_session=tv_token; media_profile=$signedProfile"),
                3,
            ),
        )
        assertEquals(
            null,
            AuthSession.profileCookieValueFromHeaders(
                listOf("media_profile=1.not-a-valid-signature"),
                1,
            ),
        )
        assertEquals(
            "3",
            AuthSession.profileCookieValueFromHeaders(
                listOf("media_profile=3"),
                3,
            ),
        )
    }

    @Test
    fun cookieLookupUrls_includesPathAndOriginVariants() {
        val urls = AuthSession.cookieLookupUrls("https://media.example.com/media-app")
        assertTrue(urls.contains("https://media.example.com/media-app"))
        assertTrue(urls.contains("https://media.example.com/media-app/"))
        assertTrue(urls.contains("https://media.example.com"))
        assertTrue(urls.contains("https://media.example.com/"))
        assertEquals(4, urls.size)
    }
}
