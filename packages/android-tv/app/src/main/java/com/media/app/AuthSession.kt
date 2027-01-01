package com.media.app

import android.content.Context
import android.webkit.CookieManager
import java.net.URI

object AuthSession {
    private const val TV_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60
    private const val PROFILE_COOKIE = "media_profile"
    private val PROFILE_COOKIE_VALUE = Regex("^([1-9]\\d{0,9})(\\.[A-Za-z0-9_-]{43})?$")

    /** Resolve auth token from WebView cookies first, then persisted prefs. */
    fun resolveSessionToken(context: Context, serverUrl: String): String? {
        val cookieManager = CookieManager.getInstance()
        for (candidate in cookieLookupUrls(serverUrl)) {
            val fromCookie = parseSessionFromCookie(cookieManager.getCookie(candidate))
            if (!fromCookie.isNullOrBlank()) {
                SessionPreferences.saveSessionToken(context, fromCookie)
                return fromCookie
            }
        }

        return SessionPreferences.getSessionToken(context)
    }

    fun requestHeaders(token: String?): Map<String, String> {
        if (token.isNullOrBlank()) return emptyMap()
        return mapOf("Cookie" to "media_session=$token")
    }

    /** Session and active media profile cookies for native media requests. */
    internal fun mediaCookieHeader(
        token: String?,
        profileId: Int,
        profileCookieValue: String? = null,
    ): String? {
        val cookies = buildList {
            if (!token.isNullOrBlank()) add("media_session=$token")
            val profileValue = profileCookieValue?.trim()?.takeIf { it.isNotEmpty() }
            if (profileValue != null) {
                add("$PROFILE_COOKIE=$profileValue")
            } else if (profileId > 0) {
                add("$PROFILE_COOKIE=$profileId")
            }
        }
        return cookies.takeIf { it.isNotEmpty() }?.joinToString("; ")
    }

    /**
     * Preserve the signed WebView profile cookie for native ExoPlayer requests.
     * Rebuilding an unsigned profile ID drops the PIN verification attached to
     * the WebView's signed cookie and makes the server fall back to the least
     * privileged configured profile.
     */
    internal fun resolveProfileCookie(serverUrl: String, profileId: Int): String? {
        val cookieManager = CookieManager.getInstance()
        val headers = cookieLookupUrls(serverUrl).map(cookieManager::getCookie)
        return profileCookieValueFromHeaders(headers, profileId)
    }

    internal fun profileCookieValueFromHeaders(
        cookieHeaders: List<String?>,
        profileId: Int,
    ): String? {
        var unsignedMatch: String? = null
        for (header in cookieHeaders) {
            if (header.isNullOrBlank()) continue
            for (part in header.split(";")) {
                val pair = part.trim()
                val separator = pair.indexOf('=')
                if (separator <= 0 || pair.substring(0, separator).trim() != PROFILE_COOKIE) continue
                val value = pair.substring(separator + 1).trim()
                if (value.isEmpty() || value == "deleted") continue
                val match = PROFILE_COOKIE_VALUE.matchEntire(value) ?: continue
                val cookieProfileId = match.groupValues[1].toIntOrNull() ?: continue
                if (profileId > 0 && cookieProfileId != profileId) continue
                if (match.groupValues[2].isNotEmpty()) return value
                if (unsignedMatch == null) unsignedMatch = value
            }
        }
        return unsignedMatch
    }

    fun webViewCookies(serverUrl: String, token: String): List<String> {
        val lifetime = if (token.startsWith("tv_")) "; Max-Age=$TV_COOKIE_MAX_AGE_SECONDS" else ""
        val secure = if (serverUrl.startsWith("https://", ignoreCase = true)) "; Secure" else ""
        val attrs = "Path=/; HttpOnly; SameSite=Lax$lifetime$secure"
        return listOf("media_session=$token; $attrs")
    }

    /** Try path variants — CookieManager can miss cookies when the saved URL omits `/`. */
    internal fun cookieLookupUrls(serverUrl: String): List<String> {
        val trimmed = serverUrl.trim().trimEnd('/')
        if (trimmed.isEmpty()) return emptyList()

        val urls = linkedSetOf(
            trimmed,
            "$trimmed/",
        )

        try {
            val uri = URI(trimmed)
            if (!uri.scheme.isNullOrBlank() && !uri.host.isNullOrBlank()) {
                val port = if (uri.port > 0) ":${uri.port}" else ""
                val origin = "${uri.scheme}://${uri.host}$port"
                urls.add(origin)
                urls.add("$origin/")
            }
        } catch (_: Exception) {
            // Keep the trimmed variants only.
        }

        return urls.toList()
    }

    private fun parseSessionFromCookie(cookieHeader: String?): String? {
        if (cookieHeader.isNullOrBlank()) return null

        for (part in cookieHeader.split(";")) {
            val trimmed = part.trim()
            val prefix = "media_session="
            if (trimmed.startsWith(prefix)) {
                val value = trimmed.removePrefix(prefix).trim()
                if (value.isNotEmpty() && value != "deleted") {
                    return value
                }
            }
        }

        return null
    }
}
