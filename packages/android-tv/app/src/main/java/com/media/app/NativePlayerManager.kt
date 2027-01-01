package com.media.app

import android.app.ActivityManager
import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.VideoSize
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.effect.Presentation
import androidx.media3.exoplayer.DecoderCounters
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import org.json.JSONObject
import java.util.concurrent.Executors

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class NativePlayerManager(
    private val playerView: PlayerView,
    private val emitJs: (String) -> Unit,
    private val onPlaybackStopped: () -> Unit = {},
    private val onHdrContentChanged: (Boolean) -> Unit = {},
    private val onScreenAwakeChanged: () -> Unit = {},
    /** Content frame rate in fps (0 = reset to the display's default mode). */
    private val onContentFrameRateChanged: (Float) -> Unit = {},
    private val watchNextManager: WatchNextPublisher? = null,
) {
    /** Last fps we told the Activity about, so we don't re-apply every tick. */
    private var lastReportedFrameRate: Float = 0f
    private val handler = Handler(Looper.getMainLooper())
    private val allowCleartextServer = playerView.resources.getBoolean(R.bool.allow_cleartext_server)
    private var player: ExoPlayer? = null
    private var serverUrl: String = ""
    private var sessionToken: String? = null
    private var profileId: Int = 0
    private var profileCookieValue: String? = null
    private var currentPayload: PlaybackPayload? = null
    private var mediaSessionManager: PlaybackMediaSessionManager? = null
    private var inForeground = false
    private var displayMode: String = "fit"
    private var hdrContentActive = false
    private var subtitleStylesJson: String? = null
    private var watchNextPausePublish: Runnable? = null
    private var watchNextEngagedAtMs: Long? = null
    private var playbackEnded = false
    private var lastPlaybackPositionMs = 0L
    private var lastPlaybackProgressAtMs = 0L
    private val bufferRefillProgress = BufferRefillProgress()
    private var stallRecoveryAttempts = 0
    private var bitmapCueDiagLogged = false
    private var stallRecoveryPending = false
    private var playbackFailureReported = false
    private var hasReachedReady = false
    /** One local seek+prepare before failing through mid-play. */
    private var didAttemptSoftStallRecovery = false
    private var stallRecoveryRunnable: Runnable? = null
    /** Wall clock of the last user scrub/skip — suppresses stall recovery while refilling. */
    private var lastUserSeekAtMs = 0L
    /** Latch so we only enable the GPU upscale graph once per play session. */
    private var sdUpscaleApplied = false
    /** Was ExoPlayer in STATE_BUFFERING on the previous progress tick. */
    private var wasBuffering = false
    /** Timestamps of mid-playback rebuffer starts (after first READY). */
    private val midRebufferAtMs = ArrayDeque<Long>()
    private var activeLoadControl: TimeBandLoadControl? = null
    private var activeTransferStallAheadMs = 60_000L
    private var transferListener: DiagTransferListener? = null
    private var lastBandwidthEstimate: Long = 0L
    private var lastEmittedPlaybackState: Int = Player.STATE_IDLE
    /** Wall clock when ahead started draining with no HTTP byte progress. */
    private var transferStallSinceMs = 0L
    private var overlaySubtitleView: SubtitleView? = null
    private var overlayCues: List<WebVttCue> = emptyList()
    private var lastOverlayTexts: List<String> = emptyList()
    private var subtitleLoadGeneration = 0
    private val subtitleExecutor = Executors.newSingleThreadExecutor()
    private var stagingPlayer: ExoPlayer? = null
    private var stagingPayload: PlaybackPayload? = null
    private var stagingTransfers: DiagTransferListener? = null
    private var videoCounters: DecoderCounters? = null
    private var lastDroppedFrames = 0
    private var stagingLoadControl: TimeBandLoadControl? = null
    private var stagingTransferStallAheadMs = 60_000L
    private var handoffOriginPositionMs = 0L
    private var handoffCheckRunnable: Runnable? = null
    private var playbackEpoch = 0
    /** False until this item's first frame — SurfaceView otherwise shows the previous title. */
    private var videoFrameRevealed = false

    /** When true, JS chrome is hidden — emit progress less often to cut WebView work. */
    private var uiOverlayVisible = true

    private val progressRunnable = object : Runnable {
        override fun run() {
            emitState()
            val interval =
                if (uiOverlayVisible) PROGRESS_INTERVAL_MS else PROGRESS_INTERVAL_HIDDEN_MS
            handler.postDelayed(this, interval)
        }
    }

    private val cueRunnable = object : Runnable {
        override fun run() {
            if (overlayCues.isEmpty()) return
            paintOverlayCues()
            handler.postDelayed(this, CUE_INTERVAL_MS)
        }
    }

    fun setUiOverlayVisible(visible: Boolean) {
        uiOverlayVisible = visible
    }

    fun play(
        serverUrl: String,
        sessionToken: String?,
        payload: PlaybackPayload,
        profileCookieValue: String? = null,
    ) {
        this.serverUrl = serverUrl
        this.sessionToken = sessionToken
        this.profileId = payload.profileId
        this.profileCookieValue = profileCookieValue
        if (!isTrustedPayload(payload, serverUrl)) {
            Log.w(TAG, "Blocked native playback request outside the configured server origin")
            emitJs("window.__mediaNativePlayer?.onError?.()")
            return
        }

        if (
            payload.handoff &&
            player != null &&
            hasReachedReady &&
            !playbackEnded
        ) {
            beginQualityHandoff(payload)
            return
        }

        cancelQualityHandoff()
        playImmediate(serverUrl, sessionToken, payload)
    }

    private fun playImmediate(serverUrl: String, sessionToken: String?, payload: PlaybackPayload) {
        this.serverUrl = serverUrl
        this.sessionToken = sessionToken
        this.profileId = payload.profileId
        currentPayload = payload
        watchNextEngagedAtMs = null
        playbackEnded = false
        lastPlaybackPositionMs = 0L
        lastPlaybackProgressAtMs = System.currentTimeMillis()
        bufferRefillProgress.clear()
        stallRecoveryAttempts = 0
        stallRecoveryPending = false
        playbackFailureReported = false
        hasReachedReady = false
        didAttemptSoftStallRecovery = false
        lastUserSeekAtMs = 0L
        sdUpscaleApplied = false
        wasBuffering = false
        midRebufferAtMs.clear()
        lastBandwidthEstimate = 0L
        lastEmittedPlaybackState = Player.STATE_IDLE
        transferStallSinceMs = 0L
        cancelStallRecovery()

        releasePlayer()
        videoFrameRevealed = false
        // Keep the view on-screen so ExoPlayer can render. Alpha 0 never got a
        // first frame on this TV. Do not lockCanvas the surface: on this
        // Hisense that leaves a CPU connection, and the decoder then fails
        // to attach (ERROR_CODE_DECODER_INIT_FAILED). releasePlayer hides the
        // surface, so the next one is empty. The black shutter covers it
        // until the first frame.
        playerView.alpha = 1f
        playerView.setShutterBackgroundColor(Color.BLACK)
        playerView.visibility = View.VISIBLE
        playerView.videoSurfaceView?.visibility = View.VISIBLE

        val diagTransfers = DiagTransferListener()
        transferListener = diagTransfers
        // Progressive: clamp each Range so a hung socket cannot drain the buffer
        // (see 1.5.14 logs: one len=-1 transfer open for 508s). Chunk size and
        // time bands come from DeviceBufferBudget. HLS is unchunked.
        val setup = createLoadControl(payload)
        val mediaSourceFactory =
            authenticatedMediaSourceFactory(
                sessionToken = sessionToken,
                profileId = profileId,
                transferListener = diagTransfers,
                chunkBytes = setup.progressiveChunkBytes,
                allowCleartext = allowCleartextServer,
                progressiveLookAhead = setup.progressiveLookAhead,
                profileCookieValue = profileCookieValue,
            )
        // Fill until the time or byte limit, then leave room before refilling.
        // For UHD direct play, refill above the emergency low watermark when
        // enough memory has been freed to avoid repeatedly reopening ranges.
        activeLoadControl = setup.loadControl
        activeTransferStallAheadMs = setup.transferStallAheadMs
        val loadControl = setup.loadControl
        val exoPlayer =
            newExoPlayer()
                .setMediaSourceFactory(mediaSourceFactory)
                .setLoadControl(loadControl)
                .build()

        player = exoPlayer
        playerView.setKeepContentOnPlayerReset(false)
        playerView.player = exoPlayer
        playbackEpoch += 1
        bitmapCueDiagLogged = false
        playerView.useController = false
        playerView.subtitleView?.visibility = View.GONE
        ensureOverlaySubtitleView()
        applyStoredSubtitleStyles()
        val embeddedBitmapSelected = !payload.isHls && payload.embeddedSubtitleIndex >= 0
        exoPlayer.trackSelectionParameters =
            exoPlayer.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !embeddedBitmapSelected)
                .build()
        // Engage HDR window color mode before prepare so the first frame is
        // already presented on an HDR surface (late flips often stay SDR).
        if (payload.isHdr || payload.dolbyVision) {
            setHdrContentActive(true)
        }
        refreshMediaSession()

        PlaybackDiag.beginSession(
            fileId = payload.fileId,
            isHls = payload.isHls,
            url = payload.url,
            startSeconds = payload.startSeconds,
            durationMs = payload.durationMs,
            apkVersion = apkVersionName(),
        )

        attachPlaybackListeners(exoPlayer, payload)
        // Buffer at the resume point immediately. Seeking after STATE_READY
        // fills the startup reserve at the beginning and throws it away.
        val startPositionMs = if (payload.isHls) 0L else (payload.startSeconds * 1000).toLong()
        preparePlaybackSource(exoPlayer, payload, startPositionMs.coerceAtLeast(0L))
        exoPlayer.playWhenReady = inForeground

        handler.removeCallbacks(progressRunnable)
        handler.post(progressRunnable)
        if (!payload.subtitleUrl.isNullOrBlank()) {
            updateSubtitles(payload.subtitleUrl)
        }
        onScreenAwakeChanged()
    }

    private fun attachPlaybackListeners(exoPlayer: ExoPlayer, payload: PlaybackPayload) {
        exoPlayer.addAnalyticsListener(
            object : AnalyticsListener {
                override fun onVideoInputFormatChanged(
                    eventTime: AnalyticsListener.EventTime,
                    format: Format,
                    decoderReuseEvaluation: DecoderReuseEvaluation?,
                ) {
                    if (player !== exoPlayer) return
                    updateContentFrameRate(exoPlayer, format)
                }

                override fun onAudioUnderrun(
                    eventTime: AnalyticsListener.EventTime,
                    bufferSize: Int,
                    bufferSizeMs: Long,
                    elapsedSinceLastFeedMs: Long,
                ) {
                    if (player !== exoPlayer) return
                    PlaybackDiag.event(
                        "AUDIO_UNDERRUN",
                        "posMs" to eventTime.currentPlaybackPositionMs,
                        "aheadMs" to bufferAheadMs(exoPlayer),
                        "bufferMs" to bufferSizeMs,
                        "lastFeedMs" to elapsedSinceLastFeedMs,
                    )
                }

                override fun onBandwidthEstimate(
                    eventTime: AnalyticsListener.EventTime,
                    totalLoadTimeMs: Int,
                    totalBytesLoaded: Long,
                    bitrateEstimate: Long,
                ) {
                    if (player !== exoPlayer) return
                    lastBandwidthEstimate = bitrateEstimate
                }

                override fun onLoadError(
                    eventTime: AnalyticsListener.EventTime,
                    loadEventInfo: androidx.media3.exoplayer.source.LoadEventInfo,
                    mediaLoadData: androidx.media3.exoplayer.source.MediaLoadData,
                    error: java.io.IOException,
                    wasCanceled: Boolean,
                ) {
                    if (player !== exoPlayer) return
                    PlaybackDiag.onTransferError(
                        "${error.javaClass.simpleName}:${error.message ?: "-"} canceled=$wasCanceled",
                        loadEventInfo.bytesLoaded,
                        loadEventInfo.loadDurationMs,
                    )
                }
            },
        )

        exoPlayer.addListener(
            object : Player.Listener {
                override fun onRenderedFirstFrame() {
                    if (player !== exoPlayer) return
                    revealPresentedVideoFrame()
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (player !== exoPlayer) return
                    when (playbackState) {
                        Player.STATE_READY -> {
                            hasReachedReady = true
                            updateContentFrameRate(exoPlayer)
                            updateHdrOutput(exoPlayer)
                            applySdUpscaleEffect(exoPlayer)
                            applyDisplayMode()
                            applyStoredSubtitleStyles()
                            val activePayload = currentPayload ?: payload
                            applyRequestedAudioTrack(exoPlayer, activePayload)
                            val embeddedVisible = applyRequestedEmbeddedSubtitle(exoPlayer, activePayload)
                            playerView.subtitleView?.visibility = if (embeddedVisible) View.VISIBLE else View.GONE
                            emitState()
                        }

                        Player.STATE_ENDED -> {
                            playbackEnded = true
                            saveProgress(exoPlayer.duration, ended = true)
                            val endedPayload = JSONObject().put("playbackEpoch", playbackEpoch)
                            emitJs("window.__mediaNativePlayer?.onEnded?.($endedPayload)")
                            stop()
                        }

                        else -> emitState()
                    }
                }

                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    if (player !== exoPlayer) return
                    emitState()
                }

                override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                    if (player !== exoPlayer) return
                    cancelWatchNextPausePublish()
                    if (playWhenReady) {
                        watchNextEngagedAtMs = null
                    } else if (hasReachedReady && !playbackEnded) {
                        watchNextEngagedAtMs = System.currentTimeMillis()
                        if (inForeground) {
                            val publish = Runnable { publishWatchNext() }
                            watchNextPausePublish = publish
                            handler.postDelayed(publish, WATCH_NEXT_PAUSE_DELAY_MS)
                        }
                    }
                }

                override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
                    if (player !== exoPlayer) return
                    val activePayload = currentPayload ?: payload
                    applyRequestedAudioTrack(exoPlayer, activePayload)
                    val embeddedVisible = applyRequestedEmbeddedSubtitle(exoPlayer, activePayload)
                    playerView.subtitleView?.visibility = if (embeddedVisible) View.VISIBLE else View.GONE
                    applyStoredSubtitleStyles()
                    paintOverlayCues()
                    emitState()
                }

                override fun onCues(cueGroup: CueGroup) {
                    if (player !== exoPlayer || bitmapCueDiagLogged) return
                    val activePayload = currentPayload ?: payload
                    if (activePayload.embeddedSubtitleIndex < 0) return
                    val bitmapCues = cueGroup.cues.count { it.bitmap != null }
                    if (bitmapCues <= 0) return
                    bitmapCueDiagLogged = true
                    val subtitleView = playerView.subtitleView
                    PlaybackDiag.event(
                        "BITMAP_CUES",
                        "total" to cueGroup.cues.size,
                        "bitmap" to bitmapCues,
                        "view" to (subtitleView != null),
                        "visible" to (subtitleView?.visibility == View.VISIBLE),
                        "w" to (subtitleView?.width ?: 0),
                        "h" to (subtitleView?.height ?: 0),
                    )
                }

                override fun onVideoSizeChanged(videoSize: VideoSize) {
                    if (player !== exoPlayer) return
                    updateHdrOutput(exoPlayer)
                    updateContentFrameRate(exoPlayer)
                    applySdUpscaleEffect(exoPlayer)
                    applyDisplayMode()
                }

                override fun onPlayerError(error: PlaybackException) {
                    if (player !== exoPlayer) return
                    Log.e(
                        TAG,
                        "ExoPlayer error code=${error.errorCode} (${error.errorCodeName}) url=${payload.url}",
                        error,
                    )
                    PlaybackDiag.onPlayerError(
                        error.errorCode,
                        error.errorCodeName,
                        error.message,
                        bufferAheadMs(exoPlayer),
                    )
                    // Permanent failures (HTTP 4xx, unsupported container, decoder
                    // init) should hand off to the web remux/HLS ladder immediately
                    // instead of burning local seek+prepare retries.
                    if (!isTransientPlaybackError(error) ||
                        !schedulePlaybackRecovery(exoPlayer, "error", maxAttempts = 1)
                    ) {
                        reportPlaybackFailure("player-error:${error.errorCodeName}")
                    }
                    emitState()
                }
            },
        )
    }

    private fun beginQualityHandoff(payload: PlaybackPayload) {
        val outgoing = player ?: run {
            playImmediate(serverUrl, sessionToken, payload)
            return
        }
        cancelQualityHandoff()
        stagingPayload = payload
        handoffOriginPositionMs = outgoing.currentPosition.coerceAtLeast(0L)

        val diagTransfers = DiagTransferListener()
        val setup = createLoadControl(payload)
        val mediaSourceFactory =
            authenticatedMediaSourceFactory(
                sessionToken = sessionToken,
                profileId = profileId,
                transferListener = diagTransfers,
                chunkBytes = setup.progressiveChunkBytes,
                allowCleartext = allowCleartextServer,
                progressiveLookAhead = setup.progressiveLookAhead,
                profileCookieValue = profileCookieValue,
            )
        val loadControl = setup.loadControl
        val exoPlayer =
            newExoPlayer()
                .setMediaSourceFactory(mediaSourceFactory)
                .setLoadControl(loadControl)
                .build()
        stagingPlayer = exoPlayer
        stagingTransfers = diagTransfers
        stagingLoadControl = loadControl
        stagingTransferStallAheadMs = setup.transferStallAheadMs
        exoPlayer.volume = 0f
        exoPlayer.playWhenReady = inForeground
        val embeddedBitmapSelected = !payload.isHls && payload.embeddedSubtitleIndex >= 0
        exoPlayer.trackSelectionParameters =
            exoPlayer.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !embeddedBitmapSelected)
                .build()
        preparePlaybackSource(exoPlayer, payload)
        exoPlayer.addListener(
            object : Player.Listener {
                override fun onPlaybackStateChanged(playbackState: Int) {
                    if (exoPlayer !== stagingPlayer) return
                    if (playbackState == Player.STATE_READY) {
                        scheduleQualityHandoffCheck()
                    }
                }

                override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
                    if (exoPlayer !== stagingPlayer) return
                    applyRequestedAudioTrack(exoPlayer, payload)
                    applyRequestedEmbeddedSubtitle(exoPlayer, payload)
                }

                override fun onPlayerError(error: PlaybackException) {
                    if (exoPlayer !== stagingPlayer) return
                    Log.w(TAG, "Quality handoff failed — keeping outgoing stream", error)
                    cancelQualityHandoff()
                }
            },
        )
        scheduleQualityHandoffCheck()
    }

    private fun scheduleQualityHandoffCheck() {
        handoffCheckRunnable?.let { handler.removeCallbacks(it) }
        val runnable =
            object : Runnable {
                override fun run() {
                    if (tryCompleteQualityHandoff()) return
                    if (stagingPlayer != null) {
                        handler.postDelayed(this, 200L)
                    }
                }
            }
        handoffCheckRunnable = runnable
        handler.post(runnable)
    }

    private fun tryCompleteQualityHandoff(): Boolean {
        val incoming = stagingPlayer ?: return true
        val outgoing = player ?: return true
        val payload = stagingPayload ?: return true
        if (incoming.playbackState != Player.STATE_READY) return false

        val targetMs =
            QualityHandoff.incomingSeekMs(
                outgoingPositionMs = outgoing.currentPosition,
                originPositionMs = handoffOriginPositionMs,
                incomingIsHls = payload.isHls,
                incomingStartSeconds = payload.startSeconds,
            )
        if (
            !QualityHandoff.canSwap(
                incomingReady = true,
                incomingBufferedPositionMs = incoming.bufferedPosition.coerceAtLeast(0L),
                targetMs = targetMs,
            )
        ) {
            return false
        }

        if (kotlin.math.abs(incoming.currentPosition - targetMs) > 400L) {
            incoming.seekTo(targetMs)
            return false
        }

        completeQualityHandoff(incoming, payload)
        return true
    }

    private fun completeQualityHandoff(incoming: ExoPlayer, payload: PlaybackPayload) {
        cancelQualityHandoffCallbacks()
        val outgoing = player
        stagingPlayer = null
        stagingPayload = null

        currentPayload = payload
        playbackEnded = false
        lastPlaybackPositionMs = incoming.currentPosition
        lastPlaybackProgressAtMs = System.currentTimeMillis()
        bufferRefillProgress.clear()
        stallRecoveryAttempts = 0
        stallRecoveryPending = false
        playbackFailureReported = false
        hasReachedReady = true
        didAttemptSoftStallRecovery = false
        sdUpscaleApplied = false
        wasBuffering = false
        midRebufferAtMs.clear()
        transferListener = stagingTransfers
        stagingTransfers = null
        lastBandwidthEstimate = 0L
        activeLoadControl = stagingLoadControl
        activeTransferStallAheadMs = stagingTransferStallAheadMs
        stagingLoadControl = null
        stagingTransferStallAheadMs = 60_000L
        lastEmittedPlaybackState = incoming.playbackState
        transferStallSinceMs = 0L

        incoming.volume = 1f
        incoming.playWhenReady = inForeground && outgoing?.playWhenReady != false
        // Same title — keep the current picture. A new episode stays hidden
        // until its own first frame (playImmediate).
        revealPresentedVideoFrame()
        playerView.setKeepContentOnPlayerReset(true)
        playerView.player = incoming
        player = incoming
        playbackEpoch += 1
        playerView.setKeepContentOnPlayerReset(false)
        val embeddedVisible = applyRequestedEmbeddedSubtitle(incoming, payload)
        playerView.subtitleView?.visibility = if (embeddedVisible) View.VISIBLE else View.GONE
        applyStoredSubtitleStyles()
        if (payload.isHdr || payload.dolbyVision) {
            setHdrContentActive(true)
        }
        refreshMediaSession()
        attachPlaybackListeners(incoming, payload)
        applyRequestedAudioTrack(incoming, payload)
        // The incoming track and size events may have fired during staging.
        updateContentFrameRate(incoming)
        updateHdrOutput(incoming)
        applySdUpscaleEffect(incoming)
        applyDisplayMode()
        PlaybackDiag.onHandoff(payload.isHls, incoming.videoFormat?.sampleMimeType)
        if (!payload.subtitleUrl.isNullOrBlank()) {
            updateSubtitles(payload.subtitleUrl)
        } else {
            subtitleLoadGeneration++
            overlayCues = emptyList()
            lastOverlayTexts = emptyList()
            overlaySubtitleView?.setCues(emptyList())
        }
        releaseExoPlayerOnly(outgoing)
        emitState()
    }

    private fun cancelQualityHandoff() {
        cancelQualityHandoffCallbacks()
        stagingTransfers = null
        val staging = stagingPlayer
        stagingPlayer = null
        stagingPayload = null
        stagingLoadControl = null
        stagingTransferStallAheadMs = 60_000L
        releaseExoPlayerOnly(staging)
    }

    private fun cancelQualityHandoffCallbacks() {
        handoffCheckRunnable?.let { handler.removeCallbacks(it) }
        handoffCheckRunnable = null
    }

    private data class LoadControlSetup(
        val loadControl: TimeBandLoadControl,
        val transferStallAheadMs: Long,
        val progressiveChunkBytes: Long,
        val progressiveLookAhead: Boolean,
    )

    private fun resolveDeviceBufferProfile(hls: Boolean, uhd: Boolean): DeviceBufferProfile {
        val runtime = Runtime.getRuntime()
        val maxHeap = runtime.maxMemory()
        val usedHeap = (runtime.totalMemory() - runtime.freeMemory()).coerceAtLeast(0L)
        var availSystem = 0L
        var lowMemory = false
        var lowRamDevice = false
        try {
            val am =
                playerView.context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            if (am != null) {
                val info = ActivityManager.MemoryInfo()
                am.getMemoryInfo(info)
                availSystem = info.availMem
                lowMemory = info.lowMemory
                lowRamDevice = am.isLowRamDevice
            }
        } catch (_: Exception) {
            // Fall through — budget still uses heap headroom.
        }
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = maxHeap,
                usedHeapBytes = usedHeap,
                availSystemBytes = availSystem,
                lowMemory = lowMemory,
                hls = hls,
                uhd = uhd,
                lowRamDevice = lowRamDevice,
            )
        Log.i(
            TAG,
            "Buffer profile uhd=$uhd hls=$hls targetMb=${profile.targetBufferBytes / (1024 * 1024)} " +
                "minMs=${profile.minBufferMs} maxMs=${profile.maxBufferMs} " +
                "heapMaxMb=${maxHeap / (1024 * 1024)} heapUsedMb=${usedHeap / (1024 * 1024)} " +
                "sysAvailMb=${availSystem / (1024 * 1024)} lowMemory=$lowMemory " +
                "lowRamDevice=$lowRamDevice",
        )
        return profile
    }

    private fun createLoadControl(payload: PlaybackPayload): LoadControlSetup {
        val profile =
            resolveDeviceBufferProfile(
                hls = payload.isHls,
                uhd = payload.isUhd,
            )
        val lookAhead = payload.isUhd && !payload.isHls &&
            profile.targetBufferBytes >= DeviceBufferBudget.UHD_MIN_TARGET_BYTES
        val readAheadReserve =
            if (lookAhead) OrderedRangeReadAhead.reservedBytes(profile.progressiveChunkBytes) else 0L
        val allocatorBytes = (profile.targetBufferBytes - readAheadReserve).coerceAtLeast(0L).toInt()
        val loadControl =
            TimeBandLoadControl.create(
                profile.minBufferMs,
                profile.maxBufferMs,
                profile.bufferForPlaybackMs,
                profile.bufferForPlaybackAfterRebufferMs,
                allocatorBytes,
                profile.backBufferMs,
                allocatorBytes,
                adaptiveUhdBuffering = payload.isUhd && !payload.isHls,
            )
        return LoadControlSetup(
            loadControl = loadControl,
            transferStallAheadMs = profile.transferStallAheadMs,
            progressiveChunkBytes = profile.progressiveChunkBytes,
            progressiveLookAhead = lookAhead,
        )
    }

    private fun releaseExoPlayerOnly(exoPlayer: ExoPlayer?) {
        if (exoPlayer == null) return
        exoPlayer.playWhenReady = false
        exoPlayer.stop()
        exoPlayer.clearVideoSurface()
        exoPlayer.clearMediaItems()
        exoPlayer.release()
    }

    fun setForeground(foreground: Boolean) {
        if (inForeground == foreground) return
        inForeground = foreground
        if (!foreground) {
            stagingPlayer?.pause()
            cancelWatchNextPausePublish()
            publishWatchNext()
        }
        refreshMediaSession()
    }

    private fun refreshMediaSession() {
        mediaSessionManager?.release()
        mediaSessionManager = if (inForeground) player?.let {
            PlaybackMediaSessionManager(playerView.context, it)
        } else null
    }

    fun pause() {
        cancelStallRecovery()
        player?.pause()
        lastPlaybackProgressAtMs = System.currentTimeMillis()
        emitState()
    }

    fun isPlaying(): Boolean = player?.isPlaying == true

    /**
     * True for the whole user-initiated session, including buffer and seek.
     * [isPlaying] flickers off in those gaps and must not drive the wake flag.
     */
    fun shouldKeepScreenOn(): Boolean {
        val exoPlayer = player ?: return false
        return PlaybackScreenAwake.shouldKeepScreenOn(
            playerPresent = true,
            playWhenReady = exoPlayer.playWhenReady,
            playbackState = exoPlayer.playbackState,
        )
    }

    fun isActive(): Boolean = playerView.visibility == View.VISIBLE && player != null

    fun togglePlayPause() {
        val exoPlayer = player ?: return
        if (exoPlayer.isPlaying) {
            exoPlayer.pause()
        } else {
            exoPlayer.play()
        }
        emitState()
    }

    fun currentPositionMs(): Long = player?.currentPosition ?: 0L

    fun resume() {
        val exoPlayer = player ?: return
        lastPlaybackProgressAtMs = System.currentTimeMillis()
        // After a permanent error ExoPlayer sits in IDLE; play() alone is a no-op
        // until prepare() rebuilds the pipeline — that felt like a stuck "pause".
        if (exoPlayer.playerError != null || exoPlayer.playbackState == Player.STATE_IDLE) {
            exoPlayer.prepare()
        }
        exoPlayer.play()
        emitState()
    }

    fun syncPlaybackState() {
        emitState()
    }

    fun seekTo(positionMs: Long) {
        // The watch UI groups repeated taps. Dispatch the first seek as soon
        // as it reaches the player, without adding another delay here.
        val exoPlayer = player ?: return
        val targetMs = positionMs.coerceAtLeast(0L)
        // Cancel any in-flight soft recovery — a delayed seek+prepare after a
        // user scrub destroys the new buffer window and leaves playback choppy.
        cancelStallRecovery()
        didAttemptSoftStallRecovery = false
        lastUserSeekAtMs = System.currentTimeMillis()
        bufferRefillProgress.clear()
        PlaybackDiag.onSeek(
            targetMs = targetMs,
            fromMs = exoPlayer.currentPosition,
            aheadMs = bufferAheadMs(exoPlayer),
        )
        markPlaybackProgress(targetMs)
        exoPlayer.seekTo(targetMs)
        exoPlayer.playWhenReady = inForeground
        emitState()
    }

    /** Switch alternate audio inside a direct-play container without restarting. */
    fun selectAudioTrack(index: Int): Boolean {
        val exoPlayer = player ?: return false
        if (!selectAudioTrackOnPlayer(exoPlayer, index)) return false
        currentPayload = currentPayload?.copy(audioTrackIndex = index)
        return true
    }

    /** Select an embedded PGS/VobSub track directly, without server burn-in. */
    fun selectEmbeddedSubtitle(index: Int): Boolean {
        val exoPlayer = player ?: return false
        val payload = currentPayload ?: return false
        val normalized = if (index >= 0) index else -1
        val updated = payload.copy(
            subtitleUrl = null,
            embeddedSubtitleIndex = normalized,
        )
        currentPayload = updated
        subtitleLoadGeneration += 1
        overlayCues = emptyList()
        lastOverlayTexts = emptyList()
        overlaySubtitleView?.setCues(emptyList())
        val visible = applyRequestedEmbeddedSubtitle(exoPlayer, updated)
        playerView.subtitleView?.visibility = if (visible) View.VISIBLE else View.GONE
        PlaybackDiag.event(
            "EMBEDDED_SUBTITLE_RESULT",
            "index" to normalized,
            "visible" to visible,
            "tracks" to embeddedSubtitleTracksSummary(exoPlayer),
        )
        return visible
    }

    fun updateSubtitles(subtitleUrl: String?): Boolean {
        val exoPlayer = player ?: return false
        val payload = currentPayload ?: return false

        val normalizedUrl = subtitleUrl?.takeIf { it.isNotBlank() }
        if (normalizedUrl != null &&
            !ServerOrigin.matches(normalizedUrl, serverUrl, allowCleartextServer)
        ) {
            Log.w(TAG, "Blocked subtitle request outside the configured server origin")
            return false
        }
        currentPayload = payload.copy(
            subtitleUrl = normalizedUrl,
            embeddedSubtitleIndex = -1,
        )
        exoPlayer.trackSelectionParameters =
            exoPlayer.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
        playerView.subtitleView?.visibility = View.GONE

        if (normalizedUrl == null) {
            subtitleLoadGeneration += 1
            overlayCues = emptyList()
            lastOverlayTexts = emptyList()
            overlaySubtitleView?.setCues(emptyList())
            return true
        }

        val generation = ++subtitleLoadGeneration
        subtitleExecutor.execute {
            val text = fetchSubtitleText(normalizedUrl)?.takeIf { it.isNotBlank() } ?: return@execute
            val parsed = WebVttCueParser.parse(text)
            handler.post {
                if (generation != subtitleLoadGeneration) return@post
                setOverlayCues(parsed)
            }
        }
        return true
    }

    fun setSubtitleVtt(vtt: String): Boolean {
        player ?: return false
        currentPayload ?: return false
        ensureOverlaySubtitleView()
        val parsed = WebVttCueParser.parse(vtt)
        if (vtt.isNotBlank() && parsed.isEmpty()) {
            return false
        }
        subtitleLoadGeneration += 1
        setOverlayCues(parsed)
        return true
    }

    private fun setOverlayCues(cues: List<WebVttCue>) {
        overlayCues = cues
        handler.removeCallbacks(cueRunnable)
        paintOverlayCues()
        if (cues.isNotEmpty()) handler.postDelayed(cueRunnable, CUE_INTERVAL_MS)
    }

    fun applySubtitleStyles(json: String): Boolean {
        subtitleStylesJson = json
        applyStoredSubtitleStyles()
        return true
    }

    private fun applyStoredSubtitleStyles(): Boolean {
        val json = subtitleStylesJson ?: return false
        return SubtitleStyleMapper.apply(overlaySubtitleView ?: playerView.subtitleView, json)
    }

    fun stop() {
        handler.removeCallbacks(progressRunnable)
        handler.removeCallbacks(cueRunnable)
        cancelStallRecovery()
        cancelQualityHandoff()
        if (!playbackEnded) {
            saveProgress(player?.currentPosition ?: 0L, ended = false)
        }
        if (currentPayload != null) {
            PlaybackDiag.endSession(if (playbackEnded) "ended" else "stop")
        }
        setHdrContentActive(false)
        releasePlayer()
        activeLoadControl = null
        transferListener = null
        playerView.visibility = View.GONE
        playerView.scaleX = 1f
        playerView.scaleY = 1f
        currentPayload = null
        playbackEnded = false
        stallRecoveryPending = false
        playbackFailureReported = false
        hasReachedReady = false
        sdUpscaleApplied = false
        onPlaybackStopped()
        onScreenAwakeChanged()
    }

    fun setDisplayMode(mode: String) {
        displayMode =
            when (mode) {
                "fill", "stretch" -> mode
                else -> "fit"
            }
        applyDisplayMode()
    }

    private fun applySdUpscaleEffect(exoPlayer: ExoPlayer) {
        // Media3's setVideoEffects() switches rendering onto the GPU video-graph
        // path, which tone-maps HDR/DV to SDR on most Android TV SoCs. Never
        // touch effects for HDR content — and never call setVideoEffects with
        // an empty list as a "no-op", since that still enables the graph.
        if (sdUpscaleApplied || isHdrPayload() || hdrContentActive) {
            return
        }

        val sourceH = exoPlayer.videoSize.height
        if (sourceH <= 0) return

        val metrics = playerView.context.resources.displayMetrics
        val screenMax = maxOf(metrics.widthPixels, metrics.heightPixels)
        if (screenMax < 2160 || sourceH > 576) {
            return
        }

        // Upscale SD to 720p in the GPU pipeline before the display scaler — softer on 4K TVs.
        val targetH = 720
        if (sourceH >= targetH) {
            return
        }

        exoPlayer.setVideoEffects(listOf(Presentation.createForHeight(targetH)))
        sdUpscaleApplied = true
    }

    private fun applyDisplayMode() {
        playerView.scaleX = 1f
        playerView.scaleY = 1f
        playerView.pivotX = playerView.width / 2f
        playerView.pivotY = playerView.height / 2f

        when (displayMode) {
            "fill" -> playerView.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            "stretch" -> {
                playerView.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                playerView.post { applyStretchScale() }
            }
            else -> playerView.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
    }

    private fun applyStretchScale() {
        val exoPlayer = player ?: return
        val videoSize = exoPlayer.videoSize
        if (videoSize.width <= 0 || videoSize.height <= 0) return

        val containerW = playerView.width.toFloat()
        val containerH = playerView.height.toFloat()
        if (containerW <= 0f || containerH <= 0f) return

        val videoAspect =
            videoSize.width.toFloat() * videoSize.pixelWidthHeightRatio / videoSize.height.toFloat()
        val containerAspect = containerW / containerH

        val fittedW: Float
        val fittedH: Float
        if (videoAspect > containerAspect) {
            fittedW = containerW
            fittedH = containerW / videoAspect
        } else {
            fittedH = containerH
            fittedW = containerH * videoAspect
        }

        playerView.scaleX = containerW / fittedW
        playerView.scaleY = containerH / fittedH
    }

    fun release() {
        handler.removeCallbacks(progressRunnable)
        handler.removeCallbacks(cueRunnable)
        subtitleExecutor.shutdownNow()
        releasePlayer()
        playerView.visibility = View.GONE
    }

    private fun revealPresentedVideoFrame() {
        if (videoFrameRevealed) return
        videoFrameRevealed = true
        playerView.alpha = 1f
        playerView.setShutterBackgroundColor(Color.TRANSPARENT)
    }

    private fun newExoPlayer(): ExoPlayer.Builder {
        val context = playerView.context
        val renderersFactory =
            TvRenderersFactory(context).setEnableDecoderFallback(true)
        return ExoPlayer.Builder(context).setRenderersFactory(renderersFactory)
    }

    private fun releasePlayer() {
        cancelWatchNextPausePublish()
        cancelQualityHandoff()
        subtitleLoadGeneration++
        resetContentFrameRate()
        videoCounters = null
        lastDroppedFrames = 0
        mediaSessionManager?.release()
        mediaSessionManager = null
        val exoPlayer = player
        player = null
        // Drop the current title before releasing so PlayerView/SurfaceView cannot
        // keep showing the last frame after the user leaves watch.
        playerView.setKeepContentOnPlayerReset(false)
        playerView.setShutterBackgroundColor(Color.BLACK)
        playerView.player = null
        if (exoPlayer != null) {
            exoPlayer.playWhenReady = false
            exoPlayer.stop()
            exoPlayer.clearVideoSurface()
            exoPlayer.clearMediaItems()
            exoPlayer.release()
        }
        videoFrameRevealed = false
        playerView.alpha = 1f
        playerView.videoSurfaceView?.visibility = View.GONE
        playerView.visibility = View.GONE
        overlayCues = emptyList()
        lastOverlayTexts = emptyList()
        overlaySubtitleView?.setCues(emptyList())
    }

    private fun isHdrPayload(): Boolean {
        val payload = currentPayload ?: return false
        return payload.isHdr || payload.dolbyVision
    }

    private fun isHdrFormat(exoPlayer: ExoPlayer): Boolean {
        // Server probe is authoritative. ExoPlayer ColorInfo is often missing
        // or incomplete for MKV HDR10 (transfer stays UNSPECIFIED), and a
        // false "SDR" reading would flip the window out of COLOR_MODE_HDR.
        if (isHdrPayload()) return true

        val format = exoPlayer.videoFormat ?: return hdrContentActive

        // Dolby Vision sample MIME (dvhe/dvh1) — engage HDR output.
        if (format.sampleMimeType == MimeTypes.VIDEO_DOLBY_VISION) return true

        val colorInfo = format.colorInfo ?: return hdrContentActive
        return when (colorInfo.colorTransfer) {
            C.COLOR_TRANSFER_ST2084, C.COLOR_TRANSFER_HLG -> true
            else -> false
        }
    }

    private fun updateHdrOutput(exoPlayer: ExoPlayer) {
        if (exoPlayer.playbackState != Player.STATE_READY) return
        // Only ever promote to HDR from the decoder; never demote a payload
        // that already declared HDR/DV (incomplete ColorInfo must not win).
        if (isHdrFormat(exoPlayer)) {
            setHdrContentActive(true)
        }
    }

    private fun setHdrContentActive(active: Boolean) {
        if (hdrContentActive == active) return
        hdrContentActive = active
        onHdrContentChanged(active)
    }

    /** Report the active video's frame rate so the Activity can match the
     * display refresh rate (prevents 23.976/24fps judder on a 60Hz panel). */
    private fun updateContentFrameRate(exoPlayer: ExoPlayer, format: Format? = exoPlayer.videoFormat) {
        val fps = currentPayload?.contentFrameRate(format?.frameRate) ?: return
        if (fps <= 0f) return
        if (kotlin.math.abs(fps - lastReportedFrameRate) < 0.01f) return
        lastReportedFrameRate = fps
        onContentFrameRateChanged(fps)
    }

    private fun resetContentFrameRate() {
        if (lastReportedFrameRate == 0f) return
        lastReportedFrameRate = 0f
        onContentFrameRateChanged(0f)
    }

    private fun ensureOverlaySubtitleView(): SubtitleView {
        overlaySubtitleView?.let { return it }
        val view = SubtitleView(playerView.context)
        val parent: ViewGroup = playerView.overlayFrameLayout ?: playerView
        parent.addView(
            view,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        overlaySubtitleView = view
        applyStoredSubtitleStyles()
        return view
    }

    private fun paintOverlayCues() {
        val view = overlaySubtitleView ?: return
        val timeSeconds = (player?.currentPosition ?: 0L) / 1000.0
        val texts = WebVttCueParser.activeTexts(overlayCues, timeSeconds)
        if (texts == lastOverlayTexts) return
        lastOverlayTexts = texts
        view.setCues(texts.map { Cue.Builder().setText(it).build() })
    }

    private fun isTrustedPayload(payload: PlaybackPayload, serverUrl: String): Boolean {
        if (!ServerOrigin.matches(payload.url, serverUrl, allowCleartextServer)) return false
        val subtitle = payload.subtitleUrl
        return subtitle.isNullOrBlank() ||
            ServerOrigin.matches(subtitle, serverUrl, allowCleartextServer)
    }

    private fun fetchSubtitleText(url: String): String? {
        if (!ServerOrigin.matches(url, serverUrl, allowCleartextServer)) return null
        return try {
            val connection = java.net.URL(url).openConnection() as java.net.HttpURLConnection
            connection.connectTimeout = 20_000
            connection.readTimeout = 20_000
            connection.instanceFollowRedirects = false
            AuthSession.mediaCookieHeader(sessionToken, profileId, profileCookieValue)?.let { cookie ->
                connection.setRequestProperty("Cookie", cookie)
            }
            connection.inputStream.bufferedReader().use { it.readText() }
        } catch (err: Exception) {
            Log.w(TAG, "subtitle fetch failed: ${err.message}")
            null
        }
    }

    private fun preparePlaybackSource(exoPlayer: ExoPlayer, payload: PlaybackPayload, startPositionMs: Long = 0L) {
        // For HLS use zero: a growing playlist looks live and already has its
        // resume offset in the URL. The default live position skips segments.
        exoPlayer.setMediaItem(buildMediaItem(payload), startPositionMs)
        exoPlayer.prepare()
    }

    private fun applyRequestedAudioTrack(exoPlayer: ExoPlayer, payload: PlaybackPayload) {
        if (payload.isHls || payload.audioTrackIndex < 0) return
        if (selectedAudioTrackIndex(exoPlayer) == payload.audioTrackIndex) return
        selectAudioTrackOnPlayer(exoPlayer, payload.audioTrackIndex)
    }

    private fun applyRequestedEmbeddedSubtitle(
        exoPlayer: ExoPlayer,
        payload: PlaybackPayload,
    ): Boolean {
        if (payload.isHls || payload.embeddedSubtitleIndex < 0) {
            exoPlayer.trackSelectionParameters =
                exoPlayer.trackSelectionParameters
                    .buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                    .build()
            return false
        }
        val choice = NativeEmbeddedSubtitleSelection.find(
            exoPlayer.currentTracks.groups,
            payload.embeddedSubtitleIndex,
        )
        if (choice == null) {
            exoPlayer.trackSelectionParameters =
                exoPlayer.trackSelectionParameters
                    .buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                    .build()
            PlaybackDiag.event(
                "EMBEDDED_SUBTITLE_MISSING",
                "index" to payload.embeddedSubtitleIndex,
                "tracks" to embeddedSubtitleTracksSummary(exoPlayer),
            )
            return false
        }
        if (choice.group.isTrackSelected(choice.trackIndex)) {
            PlaybackDiag.event(
                "EMBEDDED_SUBTITLE_READY",
                "index" to payload.embeddedSubtitleIndex,
                "trackIndex" to choice.trackIndex,
                "mime" to choice.group.getTrackFormat(choice.trackIndex).sampleMimeType,
            )
            return true
        }
        exoPlayer.trackSelectionParameters =
            exoPlayer.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .setOverrideForType(
                    TrackSelectionOverride(choice.group.mediaTrackGroup, choice.trackIndex),
                )
                .build()
        PlaybackDiag.event(
            "EMBEDDED_SUBTITLE_OVERRIDE",
            "index" to payload.embeddedSubtitleIndex,
            "trackIndex" to choice.trackIndex,
            "mime" to choice.group.getTrackFormat(choice.trackIndex).sampleMimeType,
        )
        return true
    }

    private fun embeddedSubtitleTracksSummary(exoPlayer: ExoPlayer): String {
        var textGroups = 0
        var bitmapTracks = 0
        var supportedBitmapTracks = 0
        var selectedTextTracks = 0
        val formats = StringBuilder()
        for (group in exoPlayer.currentTracks.groups) {
            if (group.type != C.TRACK_TYPE_TEXT) continue
            textGroups += 1
            for (trackIndex in 0 until group.length) {
                val format = group.getTrackFormat(trackIndex)
                if (formats.isNotEmpty()) formats.append(",")
                formats.append(format.sampleMimeType ?: "null")
                formats.append(":")
                formats.append(format.codecs ?: "null")
                if (NativeEmbeddedSubtitleSelection.isBitmapFormat(format)) {
                    bitmapTracks += 1
                    if (group.isTrackSupported(trackIndex)) supportedBitmapTracks += 1
                }
                if (group.isTrackSelected(trackIndex)) selectedTextTracks += 1
            }
        }
        return "textGroups=$textGroups bitmapTracks=$bitmapTracks supportedBitmapTracks=$supportedBitmapTracks selectedTextTracks=$selectedTextTracks formats=$formats"
    }

    private fun selectedAudioTrackIndex(exoPlayer: ExoPlayer): Int {
        var ordinal = 0
        for (group in exoPlayer.currentTracks.groups) {
            if (group.type != C.TRACK_TYPE_AUDIO) continue
            for (trackIndex in 0 until group.length) {
                if (group.isTrackSelected(trackIndex)) return ordinal
                ordinal += 1
            }
        }
        return -1
    }

    private fun selectAudioTrackOnPlayer(exoPlayer: ExoPlayer, index: Int): Boolean {
        val choice = NativeAudioTrackSelection.findSupported(exoPlayer.currentTracks.groups, index)
        if (choice == null) {
            if (index >= 0) {
                PlaybackDiag.event("AUDIO_TRACK_REJECTED", "index" to index, "reason" to "unsupported")
            }
            return false
        }
        val parameters = exoPlayer.trackSelectionParameters
            .buildUpon()
            .setOverrideForType(
                TrackSelectionOverride(choice.group.mediaTrackGroup, choice.trackIndex),
            )
            .build()
        exoPlayer.trackSelectionParameters = parameters
        return true
    }

    private fun buildMediaItem(request: PlaybackPayload): MediaItem {
        val builder = MediaItem.Builder()
            .setUri(request.url)
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(request.title)
                    .build(),
            )

        mimeTypeForUrl(request.url)?.let { builder.setMimeType(it) }

        return builder.build()
    }

    private fun mimeTypeForUrl(url: String): String? {
        val path = url.substringBefore('?').substringBefore('#').lowercase()
        return when {
            path.endsWith(".mkv") -> MimeTypes.VIDEO_MATROSKA
            path.endsWith(".webm") -> MimeTypes.VIDEO_WEBM
            path.endsWith(".mp4") || path.endsWith(".m4v") -> MimeTypes.VIDEO_MP4
            path.endsWith(".mov") -> MimeTypes.VIDEO_MP4
            path.endsWith(".ts") || path.endsWith(".m2ts") || path.endsWith(".mts") ->
                MimeTypes.VIDEO_MP2T
            path.contains(".m3u8") -> MimeTypes.APPLICATION_M3U8
            else -> null
        }
    }

    // Media3 batches dropped-frame callbacks. Read the counters on the existing
    // progress tick so even an isolated hitch is visible without a per-frame listener.
    private fun reportFrameDrops(exoPlayer: ExoPlayer, aheadMs: Long) {
        val counters = exoPlayer.videoDecoderCounters ?: return
        counters.ensureUpdated()
        if (counters !== videoCounters) {
            videoCounters = counters
            lastDroppedFrames = 0
        }
        val total = counters.droppedBufferCount
        if (total <= lastDroppedFrames) return
        PlaybackDiag.event(
            "VIDEO_DROPS",
            "count" to total - lastDroppedFrames,
            "total" to total,
            "maxConsecutive" to counters.maxConsecutiveDroppedBufferCount,
            "posMs" to exoPlayer.currentPosition,
            "aheadMs" to aheadMs,
            "mime" to exoPlayer.videoFormat?.sampleMimeType,
            "fps" to lastReportedFrameRate,
            "displayHz" to playerView.display?.refreshRate,
        )
        lastDroppedFrames = total
    }

    private fun emitState() {
        val exoPlayer = player ?: return
        val now = System.currentTimeMillis()
        val currentPositionMs = exoPlayer.currentPosition
        val playbackState = exoPlayer.playbackState
        val buffering = playbackState == Player.STATE_BUFFERING
        val aheadMs = bufferAheadMs(exoPlayer)
        val allocBytes = activeLoadControl?.allocatedBytes() ?: 0L
        val progressiveUhd = currentPayload?.let { it.isUhd && !it.isHls } == true
        val bufferingProgressing = bufferRefillProgress.update(
            refilling = progressiveUhd && buffering && exoPlayer.playWhenReady,
            bufferedEndMs = currentPositionMs + aheadMs,
            nowMs = now,
        )
        // A source that is supplying more playable 4K samples is bandwidth
        // limited, not stuck. Restart only after that progress stops.
        val stalledClockMs = now - maxOf(lastPlaybackProgressAtMs, bufferRefillProgress.lastAdvanceAtMs ?: 0L)

        // Viewer wants play but the pipeline went IDLE (error cleared poorly,
        // or a subtitle swap left us unprepared) — rebuild instead of spinning.
        if (
            !playbackFailureReported &&
            exoPlayer.playWhenReady &&
            playbackState == Player.STATE_IDLE &&
            exoPlayer.playerError == null
        ) {
            Log.w(TAG, "playWhenReady with IDLE — re-preparing")
            PlaybackDiag.event("IDLE_REPREPARE", "posMs" to currentPositionMs, "aheadMs" to aheadMs)
            exoPlayer.prepare()
            exoPlayer.playWhenReady = true
        }

        if (currentPositionMs > lastPlaybackPositionMs + 200L) {
            markPlaybackProgress(currentPositionMs)
            stallRecoveryAttempts = 0
            didAttemptSoftStallRecovery = false
        } else if (!playbackFailureReported && exoPlayer.playWhenReady) {
            handlePlaybackStall(exoPlayer, buffering, playbackState, stalledClockMs)
        }

        if (playbackState != lastEmittedPlaybackState) {
            PlaybackDiag.onStateChanged(
                playbackStateName(playbackState),
                currentPositionMs,
                aheadMs,
                exoPlayer.isPlaying,
            )
            lastEmittedPlaybackState = playbackState
        }

        // Brief underruns that recover never trip the hard stall timer. Count
        // mid-play rebuffer starts and fail through after a cluster of them.
        if (
            !playbackFailureReported &&
            hasReachedReady &&
            exoPlayer.playWhenReady &&
            buffering &&
            // Media3 briefly buffers even on a fully cached seek. Three
            // remote skips must not trigger an automatic stream restart.
            (lastUserSeekAtMs == 0L || now - lastUserSeekAtMs >= SEEK_STALL_SUPPRESS_MS) &&
            !wasBuffering
        ) {
            val seekAgeMs =
                if (lastUserSeekAtMs > 0L) now - lastUserSeekAtMs else -1L
            PlaybackDiag.onBufferingStart(
                posMs = currentPositionMs,
                aheadMs = aheadMs,
                bufferedMs = exoPlayer.bufferedPosition,
                totalBufferedMs = exoPlayer.totalBufferedDuration.coerceAtLeast(0L),
                playWhenReady = exoPlayer.playWhenReady,
                isPlaying = exoPlayer.isPlaying,
                seekAgeMs = seekAgeMs,
                allocatedBytes = allocBytes,
                videoH = exoPlayer.videoSize.height,
                bitrateEstimate = lastBandwidthEstimate,
            )
            Log.w(
                TAG,
                "Mid-playback BUFFERING aheadMs=$aheadMs posMs=$currentPositionMs " +
                    "bufferedMs=${exoPlayer.bufferedPosition} state=$playbackState",
            )
            // Remux sends the same 4K video, and running it beside a filling
            // progressive stream takes bandwidth away from both requests.
            if (!progressiveUhd) noteMidPlaybackRebuffer(now)
        } else if (wasBuffering && !buffering) {
            PlaybackDiag.onBufferingEnd(currentPositionMs, aheadMs)
        }
        wasBuffering = buffering

        if (hasReachedReady) {
            reportFrameDrops(exoPlayer, aheadMs)
            if (bufferingProgressing) {
                transferStallSinceMs = 0L
            } else {
                maybeRecoverStalledTransfer(exoPlayer, now, aheadMs, buffering)
            }
            PlaybackDiag.maybeHealth(
                nowMs = now,
                posMs = currentPositionMs,
                aheadMs = aheadMs,
                isPlaying = exoPlayer.isPlaying,
                buffering = buffering,
                allocatedBytes = allocBytes,
                bitrateEstimate = lastBandwidthEstimate,
            )
        }

        val durationMs = when {
            exoPlayer.duration > 0 -> exoPlayer.duration
            (currentPayload?.durationMs ?: 0L) > 0 -> currentPayload!!.durationMs
            else -> 0L
        }

        val payload = JSONObject()
            .put("currentTime", exoPlayer.currentPosition / 1000.0)
            .put("duration", durationMs / 1000.0)
            .put("buffered", exoPlayer.bufferedPosition / 1000.0)
            .put("bufferedRanges", buildBufferedRanges(exoPlayer))
            .put("isPlaying", exoPlayer.isPlaying)
            .put("isBuffering", buffering)
            .put("isBufferingProgressing", bufferingProgressing)
            // Sticky: web treats ready&&buffering as "mid-playback rebuffer".
            // ExoPlayer STATE_READY and STATE_BUFFERING are mutually exclusive,
            // so a momentary ready flag made mid-buffer UI impossible.
            .put("ready", hasReachedReady)
            .put("playbackEpoch", playbackEpoch)

        emitJs("window.__mediaNativePlayer?.onState?.($payload)")
        onScreenAwakeChanged()
    }

    /**
     * Mid-play hangs used to sit in BUFFERING for 45s (or forever if the stall
     * clock was reset / state was READY-but-frozen). Recover locally once, then
     * fail through quickly so remux/HLS can take over.
     *
     * Never soft-recover in the post-seek refill window — that cancels the new
     * progressive Range / HLS fetch and leaves playback laggy after skip/scrub.
     * Keep in sync with resolveSeekStallWatchdogAction() in playback-utils.ts.
     */
    private fun handlePlaybackStall(
        exoPlayer: ExoPlayer,
        buffering: Boolean,
        playbackState: Int,
        stalledClockMs: Long,
    ) {
        val frozenReady =
            hasReachedReady &&
                playbackState == Player.STATE_READY &&
                !exoPlayer.isPlaying &&
                !buffering
        val stuckBuffering = buffering
        if (!frozenReady && !stuckBuffering) return

        val now = System.currentTimeMillis()
        if (lastUserSeekAtMs > 0L && now - lastUserSeekAtMs < SEEK_STALL_SUPPRESS_MS) {
            return
        }

        val softAfter = if (hasReachedReady) MID_PLAY_SOFT_RECOVERY_MS else Long.MAX_VALUE
        val failAfter = stallTimeoutMs()

        if (stalledClockMs >= softAfter && !didAttemptSoftStallRecovery && !stallRecoveryPending) {
            didAttemptSoftStallRecovery = true
            Log.w(
                TAG,
                "Soft stall recovery after ${stalledClockMs}ms buffering=$buffering state=$playbackState",
            )
            PlaybackDiag.onStall(
                "soft-recover",
                stalledClockMs,
                buffering,
                playbackStateName(playbackState),
                bufferAheadMs(exoPlayer),
            )
            if (schedulePlaybackRecovery(exoPlayer, "stall-soft", maxAttempts = 1)) {
                return
            }
        }

        if (stalledClockMs < failAfter) return

        Log.w(
            TAG,
            "Playback stall after ${stalledClockMs}ms (limit=${failAfter}ms) buffering=$buffering state=$playbackState — failing through",
        )
        PlaybackDiag.onStall(
            "fail-through",
            stalledClockMs,
            buffering,
            playbackStateName(playbackState),
            bufferAheadMs(exoPlayer),
        )
        reportPlaybackFailure("stall-timeout")
    }

    private fun stallTimeoutMs(): Long {
        if (hasReachedReady) return MID_PLAY_STALL_TIMEOUT_MS
        // Mid-title remux/HLS restarts already have a playhead — don't wait 90s.
        val midPlayRestart = (currentPayload?.startSeconds ?: 0.0) > 1.0
        return if (midPlayRestart) MID_PLAY_START_GRACE_MS else INITIAL_BUFFER_GRACE_MS
    }

    private fun markPlaybackProgress(positionMs: Long) {
        lastPlaybackPositionMs = positionMs.coerceAtLeast(0L)
        lastPlaybackProgressAtMs = System.currentTimeMillis()
    }

    private fun noteMidPlaybackRebuffer(nowMs: Long) {
        midRebufferAtMs.addLast(nowMs)
        while (
            midRebufferAtMs.isNotEmpty() &&
            nowMs - midRebufferAtMs.first() > REBUFFER_ESCALATION_WINDOW_MS
        ) {
            midRebufferAtMs.removeFirst()
        }
        if (midRebufferAtMs.size < REBUFFER_ESCALATION_COUNT) return

        Log.w(
            TAG,
            "Repeated mid-playback rebuffers (${midRebufferAtMs.size} in ${REBUFFER_ESCALATION_WINDOW_MS}ms) — failing through to remux/HLS",
        )
        reportPlaybackFailure("rebuffer-cluster")
    }

    private fun cancelStallRecovery() {
        stallRecoveryRunnable?.let { handler.removeCallbacks(it) }
        stallRecoveryRunnable = null
        stallRecoveryPending = false
    }

    /**
     * Local seek+prepare can clear brief network/glitch stalls. Permanent source
     * errors should fail through to the web remux/HLS fallback immediately.
     */
    private fun isTransientPlaybackError(error: PlaybackException): Boolean {
        return when (error.errorCode) {
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
            PlaybackException.ERROR_CODE_IO_UNSPECIFIED,
            PlaybackException.ERROR_CODE_TIMEOUT,
            PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW,
            PlaybackException.ERROR_CODE_REMOTE_ERROR,
            -> true
            else -> false
        }
    }

    private fun schedulePlaybackRecovery(
        exoPlayer: ExoPlayer,
        reason: String,
        maxAttempts: Int = MAX_STALL_RECOVERY_ATTEMPTS,
    ): Boolean {
        if (stallRecoveryPending || exoPlayer !== player) return true
        if (stallRecoveryAttempts >= maxAttempts) return false

        stallRecoveryAttempts++
        stallRecoveryPending = true
        val positionMs = exoPlayer.currentPosition
        val aheadMs = bufferAheadMs(exoPlayer)
        Log.w(
            TAG,
            "Recovering playback attempt=$stallRecoveryAttempts/$maxAttempts reason=$reason positionMs=$positionMs",
        )
        PlaybackDiag.onRecovery(reason, stallRecoveryAttempts, positionMs, aheadMs)
        val runnable = Runnable {
            stallRecoveryRunnable = null
            if (exoPlayer !== player || playbackEnded || !exoPlayer.playWhenReady) {
                stallRecoveryPending = false
                return@Runnable
            }
            stallRecoveryPending = false
            markPlaybackProgress(positionMs)
            exoPlayer.seekTo(positionMs.coerceAtLeast(0L))
            exoPlayer.prepare()
            exoPlayer.playWhenReady = true
        }
        stallRecoveryRunnable = runnable
        handler.postDelayed(runnable, RECOVERY_DELAY_MS)
        return true
    }

    private fun reportPlaybackFailure(reason: String = "unknown") {
        if (playbackFailureReported) return
        playbackFailureReported = true
        cancelStallRecovery()
        PlaybackDiag.onFailThrough(reason, player?.let { bufferAheadMs(it) } ?: -1L)
        emitJs("window.__mediaNativePlayer?.onError?.()")
    }

    private fun bufferAheadMs(exoPlayer: ExoPlayer): Long {
        val fromPosition =
            (exoPlayer.bufferedPosition - exoPlayer.currentPosition).coerceAtLeast(0L)
        // totalBufferedDuration is measured from the playhead forward; take the
        // stronger signal when bufferedPosition briefly lags after a Range reopen.
        val fromTotal = exoPlayer.totalBufferedDuration.coerceAtLeast(0L)
        return maxOf(fromPosition, fromTotal)
    }

    private fun buildBufferedRanges(exoPlayer: ExoPlayer): org.json.JSONArray {
        val ranges = org.json.JSONArray()
        val aheadMs = bufferAheadMs(exoPlayer)
        if (aheadMs <= 0L && exoPlayer.bufferedPosition <= 0L) return ranges
        val bufferedEndMs =
            maxOf(exoPlayer.bufferedPosition, exoPlayer.currentPosition + aheadMs)
        if (bufferedEndMs <= 0L) return ranges
        ranges.put(
            org.json.JSONObject()
                .put("start", 0.0)
                .put("end", bufferedEndMs / 1000.0),
        )
        return ranges
    }

    private fun playbackStateName(state: Int): String {
        return when (state) {
            Player.STATE_IDLE -> "IDLE"
            Player.STATE_BUFFERING -> "BUFFERING"
            Player.STATE_READY -> "READY"
            Player.STATE_ENDED -> "ENDED"
            else -> "UNKNOWN($state)"
        }
    }

    private fun apkVersionName(): String {
        return try {
            val info = playerView.context.packageManager.getPackageInfo(playerView.context.packageName, 0)
            info.versionName ?: "unknown"
        } catch (_: Exception) {
            "unknown"
        }
    }

    /**
     * If the buffer is draining while a transfer claims to be active but no
     * bytes arrive for [TRANSFER_STALL_RECOVERY_MS], force a local seek+prepare
     * to reopen the Range (chunked loads + shorter read timeout are the primary
     * fix; this is the safety net).
     */
    private fun maybeRecoverStalledTransfer(
        exoPlayer: ExoPlayer,
        nowMs: Long,
        aheadMs: Long,
        buffering: Boolean,
    ) {
        if (playbackFailureReported || stallRecoveryPending || didAttemptSoftStallRecovery) {
            transferStallSinceMs = 0L
            return
        }
        if (lastUserSeekAtMs > 0L && nowMs - lastUserSeekAtMs < SEEK_STALL_SUPPRESS_MS) {
            transferStallSinceMs = 0L
            return
        }

        val transfers = transferListener
        val lastByteAt = transfers?.lastByteAtMs ?: 0L
        val openTransfers = transfers?.openTransferCount ?: 0
        val noByteProgress =
            lastByteAt > 0L && nowMs - lastByteAt >= TRANSFER_STALL_RECOVERY_MS
        val stallAheadMs = activeTransferStallAheadMs
        val draining =
            (exoPlayer.isPlaying || buffering) &&
                aheadMs < stallAheadMs &&
                (openTransfers > 0 || buffering)

        if (!draining || !noByteProgress) {
            transferStallSinceMs = 0L
            return
        }

        if (transferStallSinceMs == 0L) {
            transferStallSinceMs = nowMs
            return
        }
        if (nowMs - transferStallSinceMs < TRANSFER_STALL_RECOVERY_MS) return

        transferStallSinceMs = 0L
        PlaybackDiag.onStall(
            "transfer-stall",
            nowMs - lastByteAt,
            buffering,
            playbackStateName(exoPlayer.playbackState),
            aheadMs,
        )
        schedulePlaybackRecovery(exoPlayer, "transfer-stall", maxAttempts = 1)
    }

    private fun saveProgress(positionMs: Long, ended: Boolean) {
        val payload = currentPayload ?: return
        val durationMs = if (payload.durationMs > 0) {
            payload.durationMs
        } else {
            player?.duration?.takeIf { it > 0 } ?: return
        }

        publishWatchNext(ended)

        ServerConnector.saveProgress(
            serverUrl = serverUrl,
            sessionToken = sessionToken,
            itemType = payload.itemType,
            itemId = payload.fileId,
            positionMs = if (ended) durationMs else positionMs,
            durationMs = durationMs,
            profileCookieValue = profileCookieValue,
        )
    }

    private fun cancelWatchNextPausePublish() {
        watchNextPausePublish?.let { handler.removeCallbacks(it) }
        watchNextPausePublish = null
    }

    private fun publishWatchNext(ended: Boolean = false) {
        val exoPlayer = player ?: return
        val payload = currentPayload ?: return
        if (!hasReachedReady && !ended) return
        val durationMs = payload.durationMs.takeIf { it > 0 } ?: exoPlayer.duration
        watchNextManager?.update(
            payload, exoPlayer.currentPosition, durationMs, ended,
            watchNextEngagedAtMs ?: System.currentTimeMillis(),
        )
    }

    companion object {
        private const val TAG = "MediaNativePlayer"
        private const val PROGRESS_INTERVAL_MS = 500L
        /** Paint captions independently of chrome so swaps stay on the video clock. */
        private const val CUE_INTERVAL_MS = 80L
        /** While watch chrome is hidden, keep progress warm without thrashing React. */
        private const val PROGRESS_INTERVAL_HIDDEN_MS = 1500L
        private const val WATCH_NEXT_PAUSE_DELAY_MS = 5 * 60_000L
        /** After first READY: soft recover, then fail through — never sit for 45s. */
        private const val MID_PLAY_SOFT_RECOVERY_MS = 8_000L
        private const val MID_PLAY_STALL_TIMEOUT_MS = 16_000L
        /** Cold open (esp. 4K/HLS) may buffer before the first frame. */
        private const val INITIAL_BUFFER_GRACE_MS = 90_000L
        /** Remux/HLS restart mid-title — shorter than cold open. */
        private const val MID_PLAY_START_GRACE_MS = 35_000L
        private const val RECOVERY_DELAY_MS = 500L
        /** Match NATIVE_SEEK_STALL_SUPPRESS_MS in playback-utils.ts. */
        private const val SEEK_STALL_SUPPRESS_MS = 12_000L
        /** Transient network errors only — buffering watchdog fails through instead. */
        private const val MAX_STALL_RECOVERY_ATTEMPTS = 1
        /** Mid-play underruns that recover: escalate after this many in the window. */
        private const val REBUFFER_ESCALATION_COUNT = 3
        private const val REBUFFER_ESCALATION_WINDOW_MS = 180_000L

        // Progressive / HLS buffer sizes come from [DeviceBufferBudget] at play
        // start (heap headroom + system availMem), not fixed worst-case constants.

        /** Reopen when ahead is low and no HTTP bytes for this long. */
        private const val TRANSFER_STALL_RECOVERY_MS = 12_000L
    }
}
