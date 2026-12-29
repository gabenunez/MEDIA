package com.media.app

import android.content.Context
import android.webkit.CookieManager
import java.net.URI

object AuthSession {
    private const val TV_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60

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
    internal fun mediaCookieHeader(token: String?, profileId: Int): String? {
        val cookies = buildList {
            if (!token.isNullOrBlank()) add("media_session=$token")
            if (profileId > 0) add("media_profile=$profileId")
        }
        return cookies.takeIf { it.isNotEmpty() }?.joinToString("; ")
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
