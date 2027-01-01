package com.media.app

import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import java.io.IOException

/** Injects session and active profile cookies on every HTTP request (manifest + HLS segments). */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class AuthenticatedHttpDataSourceFactory(
    private val sessionToken: String?,
    private val profileId: Int = 0,
    private val transferListener: DiagTransferListener? = null,
    private val readTimeoutMs: Int = 120_000,
    allowCleartext: Boolean = true,
    private val profileCookieValue: String? = null,
) : HttpDataSource.Factory {
    private val upstream = DefaultHttpDataSource.Factory()
        .setAllowCrossProtocolRedirects(allowCleartext)
        .setConnectTimeoutMs(30_000)
        .setReadTimeoutMs(readTimeoutMs)
        .setUserAgent("MediaAndroidTV/1.1 ExoPlayer")
        .apply {
            if (transferListener != null) {
                setTransferListener(transferListener)
            }
        }

    override fun createDataSource(): HttpDataSource {
        val dataSource = upstream.createDataSource()
        AuthSession.mediaCookieHeader(sessionToken, profileId, profileCookieValue)?.let { cookie ->
            dataSource.setRequestProperty("Cookie", cookie)
        }
        return dataSource
    }

    override fun setDefaultRequestProperties(
        defaultRequestProperties: MutableMap<String, String>,
    ): HttpDataSource.Factory {
        upstream.setDefaultRequestProperties(defaultRequestProperties)
        return this
    }
}

/**
 * @param chunkBytes When > 0, clamp progressive Range opens to this size so a
 *   hung socket cannot outlive one chunk. Use 0 for HLS (already segmented).
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
fun authenticatedMediaSourceFactory(
    sessionToken: String?,
    profileId: Int = 0,
    transferListener: DiagTransferListener? = null,
    chunkBytes: Long = 0L,
    readTimeoutMs: Int = if (chunkBytes > 0L) 20_000 else 120_000,
    allowCleartext: Boolean = true,
    progressiveLookAhead: Boolean = false,
    profileCookieValue: String? = null,
): DefaultMediaSourceFactory {
    val authed = AuthenticatedHttpDataSourceFactory(
        sessionToken,
        profileId,
        transferListener,
        readTimeoutMs,
        allowCleartext,
        profileCookieValue,
    )
    val factory: HttpDataSource.Factory =
        if (chunkBytes > 0L) {
            val readAhead = if (progressiveLookAhead) {
                AuthenticatedHttpDataSourceFactory(
                    sessionToken,
                    profileId,
                    null,
                    readTimeoutMs,
                    allowCleartext,
                    profileCookieValue,
                )
            } else null
            ChunkedHttpDataSourceFactory(authed, chunkBytes, readAhead)
        } else {
            authed
        }
    val secured = if (allowCleartext) factory else ResolvingDataSource.Factory(factory) { spec ->
        // Also check each HLS segment, which can name an absolute URL.
        if (!spec.uri.scheme.equals("https", ignoreCase = true)) throw IOException("HTTPS is required for playback")
        spec
    }
    return DefaultMediaSourceFactory(secured)
}
