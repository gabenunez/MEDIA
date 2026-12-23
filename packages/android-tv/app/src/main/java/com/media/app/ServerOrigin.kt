package com.media.app

import java.net.URI

/** Restricts cookie-bearing native requests to the configured MEDIA! server origin. */
object ServerOrigin {
    fun matches(candidateUrl: String, serverUrl: String, allowCleartext: Boolean): Boolean {
        val base = runCatching { URI(serverUrl.trim()) }.getOrNull() ?: return false
        val candidate = runCatching { URI(candidateUrl.trim()) }.getOrNull() ?: return false
        val target = if (candidate.isAbsolute) candidate else base.resolve(candidate)
        val targetScheme = target.scheme?.lowercase() ?: return false
        val baseScheme = base.scheme?.lowercase() ?: return false
        if (targetScheme != baseScheme) return false
        if (targetScheme != "https" && !(allowCleartext && targetScheme == "http")) return false
        if (target.rawUserInfo != null) return false
        if (!target.host.equals(base.host, ignoreCase = true)) return false
        return effectivePort(target) == effectivePort(base)
    }

    private fun effectivePort(uri: URI): Int {
        if (uri.port > 0) return uri.port
        return when (uri.scheme?.lowercase()) {
            "https" -> 443
            "http" -> 80
            else -> -1
        }
    }
}
