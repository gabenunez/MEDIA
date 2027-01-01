package com.media.app

import android.annotation.SuppressLint
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.DisplayCompat
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private val executor = Executors.newSingleThreadExecutor()
    private lateinit var webView: TvWebView
    private lateinit var nativePlayerView: PlayerView
    private lateinit var splashOverlay: View
    private lateinit var nativePlayer: NativePlayerManager
    private val frameRateMatcher by lazy { DisplayFrameRateMatcher(this) }
    private val allowCleartextServer by lazy { resources.getBoolean(R.bool.allow_cleartext_server) }
    private var serverUrl: String = ""
    private var playbackInForeground = false
    private var webVideoPlaying = false
    private var tvCastPoller: TvCastPoller? = null
    private var splashDismissed = false
    private var connectionDialog: AlertDialog? = null
    private val splashHandler = Handler(Looper.getMainLooper())
    private var splashPollRunnable: Runnable? = null
    private val pendingSearchConfirmKeys = mutableSetOf<Int>()
    private val pendingHorizontalKeys = mutableMapOf<Int, String>()

    // System speech recognizer (Google) runs in its own process, so the app needs no
    // RECORD_AUDIO permission — unlike an in-process SpeechRecognizer.
    private val voiceSearchLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode != RESULT_OK) return@registerForActivityResult
            val spoken =
                result.data
                    ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                    ?.firstOrNull()
                    ?.trim()
            if (!spoken.isNullOrBlank()) {
                navigateToSearch(spoken)
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        // This activity accepts system search and watch intents. Only the
        // server saved during setup should receive the remembered credentials.
        serverUrl = ServerPreferences.getServerUrl(this)
            ?: run {
                startActivity(Intent(this, SetupActivity::class.java))
                finish()
                return
            }

        webView = findViewById(R.id.webView)
        nativePlayerView = findViewById(R.id.nativePlayerView)
        splashOverlay = findViewById(R.id.splashOverlay)
        nativePlayerView.apply {
            isFocusable = false
            isFocusableInTouchMode = false
            isClickable = false
        }
        nativePlayer = NativePlayerManager(
            nativePlayerView,
            emitJs = { script ->
                webView.post { webView.evaluateJavascript(script, null) }
            },
            onPlaybackStopped = {
                runOnUiThread { setNativeVideoOverlayActive(false) }
            },
            onHdrContentChanged = { active ->
                runOnUiThread { setHdrPlaybackActive(active) }
            },
            onContentFrameRateChanged = { fps ->
                runOnUiThread { frameRateMatcher.applyForContentFrameRate(fps) }
            },
            onScreenAwakeChanged = {
                runOnUiThread { updateKeepScreenOn() }
            },
            watchNextManager = if (resources.getBoolean(R.bool.publish_launcher_watch_next)) {
                createWatchNextPublisher(this)
            } else null,
        )

        configureWebView()
        configureBackNavigation()
        applySessionCookie()
        val deepLink = handleWatchNextIntent(intent) ?: searchIntentUrl(intent)
        webView.loadUrl(deepLink ?: buildLaunchUrl(serverUrl))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (::webView.isInitialized) {
            (handleWatchNextIntent(intent) ?: searchIntentUrl(intent))?.let(::navigateWebView)
        }
    }

    private fun handleWatchNextIntent(intent: Intent): String? {
        if (intent.action != Intent.ACTION_VIEW) return null
        val data = intent.data ?: return null
        if (data.scheme != "media" || data.host != "watch") return null

        val type = data.getQueryParameter("type")
        val fileId = data.getQueryParameter("fileId")?.toIntOrNull()
        if (type != "movie" && type != "episode") return null
        if (fileId == null || fileId <= 0) return null

        return "${serverUrl.trimEnd('/')}/watch/$type/$fileId/?tv=1"
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(Color.BLACK)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.HONEYCOMB) {
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = buildUserAgent(userAgentString)
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = 100
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }

        val bridge = MediaAndroidBridge(hasUhdDisplay())
        webView.addJavascriptInterface(bridge, "MediaAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                webVideoPlaying = false
                updateKeepScreenOn()
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                scheduleSplashDismissWatch()
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?,
            ): Boolean {
                val target = request?.url ?: return false
                if (!request.isForMainFrame) return false

                return shouldBlockNavigation(target)
            }

            @Deprecated("Compatibility with API 21–23 WebViews")
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean =
                url == null || shouldBlockNavigation(Uri.parse(url))

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?,
            ) {
                if (request?.isForMainFrame == true) showConnectionFailure(view)
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?,
            ) {
                if (
                    request?.isForMainFrame == true &&
                    ConnectionFailurePolicy.isServerUnavailable(errorResponse?.statusCode ?: 0)
                ) {
                    showConnectionFailure(view)
                }
            }
        }
    }

    private fun showConnectionFailure(view: WebView?) {
        dismissSplash()
        if (isFinishing || isDestroyed || connectionDialog?.isShowing == true) return
        connectionDialog = AlertDialog.Builder(this@MainActivity, R.style.Theme_MediaTV_Dialog)
            .setTitle(R.string.connection_unavailable_title)
            .setMessage(R.string.connection_unavailable_message)
            .setCancelable(false)
            .setPositiveButton(R.string.retry) { _, _ -> view?.reload() }
            .setNeutralButton(R.string.change_server) { _, _ -> changeServer() }
            .setOnDismissListener { connectionDialog = null }
            .show()
    }

    private fun configureBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    webView.evaluateJavascript(
                        """
                        (function() {
                          if (typeof window.__mediaHandleBack === 'function') {
                            return window.__mediaHandleBack();
                          }
                          if (typeof window.__mediaWatchHandleBack === 'function') {
                            return window.__mediaWatchHandleBack();
                          }
                          return false;
                        })();
                        """.trimIndent(),
                    ) { result ->
                        runOnUiThread {
                            val consumed = result?.trim()?.equals("true", ignoreCase = true) == true
                            if (!consumed) {
                                performDefaultBackNavigation()
                            }
                        }
                    }
                }
            },
        )
    }

    private fun performDefaultBackNavigation() {
        val currentPath = webView.url?.let { Uri.parse(it).encodedPath }?.trimEnd('/')
        val homePath = Uri.parse(serverUrl).encodedPath.orEmpty().trimEnd('/')
        when {
            !nativePlayer.isActive() && currentPath == homePath -> finishAffinity()
            nativePlayer.isActive() && webView.canGoBack() -> {
                stopNativeVideoPlayback()
                webView.goBack()
            }
            nativePlayer.isActive() -> stopNativeVideoPlayback()
            webView.canGoBack() -> webView.goBack()
            else -> finishAffinity()
        }
    }

    private fun setNativeVideoOverlayActive(active: Boolean) {
        if (active) {
            webView.setBackgroundColor(Color.TRANSPARENT)
            webView.background = null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.HONEYCOMB) {
                // Hardware layers stay opaque on many Android TV WebViews and hide ExoPlayer below.
                webView.setLayerType(View.LAYER_TYPE_NONE, null)
            }
        } else {
            webView.setBackgroundColor(Color.BLACK)
            webView.alpha = 1f
            lastWebOverlayAlpha = 1f
            webOverlayInFront = true
            nativePlayer.setUiOverlayVisible(true)
            webView.bringToFront()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.HONEYCOMB) {
                webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
            }
        }
        webView.invalidate()
    }

    private fun stopNativeVideoPlayback() {
        nativePlayer.stop()
        setNativeVideoOverlayActive(false)
        setHdrPlaybackActive(false)
        updateKeepScreenOn()
    }

    private fun setHdrPlaybackActive(active: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            window.colorMode =
                if (active) {
                    ActivityInfo.COLOR_MODE_HDR
                } else {
                    ActivityInfo.COLOR_MODE_DEFAULT
                }
        }
    }

    private var lastWebOverlayAlpha: Float = 1f
    private var webOverlayInFront: Boolean = true

    private fun applyNativeWebOverlayAlpha(alpha: Float) {
        val clamped = alpha.coerceIn(0f, 1f)
        val wantWebInFront = NativeWebOverlay.shouldBringWebViewToFront(clamped)
        if (clamped != lastWebOverlayAlpha) {
            lastWebOverlayAlpha = clamped
            webView.alpha = clamped
            nativePlayer.setUiOverlayVisible(wantWebInFront)
        }
        // Re-assert z-order even when alpha is unchanged. After title A hid
        // chrome, PlayerView is in front; title B's alpha=1 must not no-op.
        if (wantWebInFront) {
            webOverlayInFront = true
            webView.bringToFront()
        } else if (webOverlayInFront) {
            webOverlayInFront = false
            nativePlayerView.bringToFront()
        }
    }

    private fun applySessionCookie() {
        CookieManager.getInstance().setAcceptCookie(true)
        val token = AuthSession.resolveSessionToken(this, serverUrl) ?: return
        val cookieManager = CookieManager.getInstance()
        AuthSession.webViewCookies(serverUrl, token).forEach { cookieManager.setCookie(serverUrl, it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookieManager.flush()
        }
    }

    private fun clearSessionCookie() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        for (name in listOf("media_session")) {
            cookieManager.setCookie(serverUrl, "$name=; Max-Age=0")
            cookieManager.setCookie(serverUrl, "$name=; Path=/; Max-Age=0")
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookieManager.flush()
        }
    }

    fun performLogout() {
        pauseAllPlayback()
        val sessionToken = AuthSession.resolveSessionToken(this, serverUrl)
        val url = serverUrl
        executor.execute {
            ServerConnector.logout(url, sessionToken)
            runOnUiThread {
                if (!isFinishing && !isDestroyed) changeServer()
            }
        }
    }

    private fun changeServer() {
        clearSessionCookie()
        openSetup(resetServer = true)
    }

    private fun showAccountMenu() {
        val items = mutableListOf(getString(R.string.change_server), getString(R.string.log_out))
        if (!allowCleartextServer) items += getString(R.string.privacy_policy)
        AlertDialog.Builder(this, R.style.Theme_MediaTV_Dialog)
            .setTitle(R.string.account_menu_title)
            .setItems(items.toTypedArray()) { _, choice ->
                when (choice) {
                    0 -> changeServer()
                    1 -> performLogout()
                    2 -> showPrivacyNotice(this)
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun scheduleSplashDismissWatch() {
        if (splashDismissed) return
        cancelSplashWatch()

        val poll =
            object : Runnable {
                override fun run() {
                    if (splashDismissed) return
                    webView.evaluateJavascript(
                        """
                        (function(){
                          var html=document.documentElement;
                          if(!html.classList.contains('tv-boot-ready'))return false;
                          if(document.querySelector('[data-tv-watch-player]'))return true;
                          var shell=document.querySelector('.tv-ui');
                          var main=document.querySelector('.tv-ui main');
                          return !!(shell&&main&&main.hasAttribute('data-tv-content-ready'));
                        })();
                        """.trimIndent(),
                    ) { result ->
                        if (splashDismissed) return@evaluateJavascript
                        if (result?.trim()?.equals("true", ignoreCase = true) == true) {
                            dismissSplash()
                        } else {
                            splashPollRunnable = this
                            splashHandler.postDelayed(this, SPLASH_POLL_MS)
                        }
                    }
                }
            }
        splashPollRunnable = poll

        splashHandler.post(poll)
        // Keep the branded splash visible while the page is still loading;
        // revealing an empty background and painting cards afterward feels
        // like a broken app. Individual TV views mark real content ready.
    }

    private fun dismissSplash() {
        if (splashDismissed) return
        splashDismissed = true
        cancelSplashWatch()
        splashOverlay
            .animate()
            .alpha(0f)
            .setDuration(SPLASH_FADE_MS)
            .withEndAction {
                splashOverlay.visibility = View.GONE
                splashOverlay.alpha = 1f
            }.start()
    }

    private fun cancelSplashWatch() {
        splashPollRunnable?.let { splashHandler.removeCallbacks(it) }
        splashPollRunnable = null
    }

    private fun buildLaunchUrl(baseUrl: String): String {
        val trimmed = baseUrl.trimEnd('/')
        return "$trimmed/?tv=1"
    }

    private fun buildUserAgent(defaultAgent: String): String {
        return if (defaultAgent.contains(USER_AGENT_TOKEN)) {
            defaultAgent
        } else {
            "$defaultAgent $USER_AGENT_TOKEN/1.0"
        }
    }

    @Suppress("DEPRECATION")
    private fun hasUhdDisplay(): Boolean {
        val activeDisplay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display
        } else {
            windowManager.defaultDisplay
        } ?: return false
        val mode = DisplayCompat.getMode(this, activeDisplay)
        // Android TV can use a 1080p app surface while outputting UHD.
        return mode.physicalWidth >= 3840 && mode.physicalHeight >= 2160
    }

    private fun shouldBlockNavigation(target: Uri): Boolean =
        !ServerPreferences.isAllowedServerUrl(target.toString(), allowCleartextServer) ||
            !ServerOrigin.matches(target.toString(), serverUrl, allowCleartextServer)

    private fun pauseAllPlayback() {
        if (nativePlayer.isActive()) {
            nativePlayer.pause()
        }
        pauseWebPlayback()
        webVideoPlaying = false
        updateKeepScreenOn()
    }

    private fun pauseWebPlayback() {
        webView.evaluateJavascript(PAUSE_WEB_PLAYBACK_JS, null)
    }

    private fun dispatchMediaKeyToWeb(keyCode: Int) {
        val key =
            when (keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY -> "MediaPlay"
                KeyEvent.KEYCODE_MEDIA_PAUSE -> "MediaPause"
                else -> "MediaPlayPause"
            }
        dispatchWebKey(key)
    }

    private fun dispatchWebKey(
        key: String,
        phase: WatchRemoteKeys.Phase = WatchRemoteKeys.Phase.DOWN,
        repeat: Boolean = false,
    ) {
        webView.evaluateJavascript(WatchRemoteKeys.dispatchScript(key, phase, repeat), null)
    }

    private fun cancelPendingHorizontalKeys() {
        pendingHorizontalKeys.values.forEach { dispatchWebKey(it, WatchRemoteKeys.Phase.CANCELED) }
        pendingHorizontalKeys.clear()
    }

    private fun updateKeepScreenOn() {
        // Hold the display for the whole play request. isPlaying is false while
        // buffering and in the instant after resume; clearing the flag then lets
        // Android TV ambient mode start mid-title (about ten minutes later).
        val shouldKeepOn = playbackInForeground && (webVideoPlaying || nativePlayer.shouldKeepScreenOn())
        nativePlayerView.keepScreenOn = shouldKeepOn
        if (shouldKeepOn) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    override fun onResume() {
        super.onResume()
        if (!::webView.isInitialized) return
        playbackInForeground = true
        webView.onResume()
        nativePlayer.setForeground(true)
        startTvCastPoller()
        if (nativePlayer.isActive()) {
            nativePlayer.syncPlaybackState()
        }
    }

    override fun onPause() {
        playbackInForeground = false
        tvCastPoller?.shutdown()
        tvCastPoller = null
        if (::webView.isInitialized) {
            // Capture a cookie upgraded by the web page before the app goes idle.
            AuthSession.resolveSessionToken(this, serverUrl)
            pendingSearchConfirmKeys.clear()
            cancelPendingHorizontalKeys()
            nativePlayer.setForeground(false)
            pauseAllPlayback()
            webView.onPause()
        }
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) cancelPendingHorizontalKeys()
    }

    override fun onDestroy() {
        cancelSplashWatch()
        tvCastPoller?.shutdown()
        executor.shutdownNow()
        if (::nativePlayer.isInitialized) nativePlayer.release()
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (!::webView.isInitialized) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_UP) {
            if (pendingSearchConfirmKeys.remove(event.keyCode)) {
                if (!event.isCanceled) dispatchWebKey("Enter")
                return true
            }
            pendingHorizontalKeys.remove(event.keyCode)?.let { key ->
                val phase = if (event.isCanceled) WatchRemoteKeys.Phase.CANCELED else WatchRemoteKeys.Phase.UP
                dispatchWebKey(key, phase)
                return true
            }
        }
        if (event.action == KeyEvent.ACTION_DOWN) {
            if (event.keyCode in pendingSearchConfirmKeys) return true
            when (event.keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY,
                KeyEvent.KEYCODE_MEDIA_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                    if (event.repeatCount == 0) dispatchMediaKeyToWeb(event.keyCode)
                    return true
                }
                KeyEvent.KEYCODE_SEARCH -> {
                    startVoiceSearch()
                    return true
                }
            }
            // Play/Pause is injected above because WebView never sees those keys.
            // Real TV remotes are the same for D-pad (emulator keyboards are not).
            // Inject onto window and consume the native event so catalog spatial
            // nav and the player both see arrows.
            val watchKey = WatchRemoteKeys.webKeyName(event.keyCode)
            if (watchKey != null && WatchRemoteKeys.shouldInjectDpad()) {
                if (ViewCompat.getRootWindowInsets(webView)?.isVisible(WindowInsetsCompat.Type.ime()) == true) {
                    return super.dispatchKeyEvent(event)
                }
                if (watchKey == "Enter" && webView.url?.let { Uri.parse(it).lastPathSegment } == "search") {
                    // Open the editor after OK is released, so repeats or key-up
                    // from the opening press can't reach a newly shown keyboard.
                    if (event.repeatCount == 0) pendingSearchConfirmKeys.add(event.keyCode)
                    return true
                }
                if (WatchRemoteKeys.isHorizontal(watchKey)) {
                    pendingHorizontalKeys[event.keyCode] = watchKey
                }
                dispatchWebKey(watchKey, repeat = event.repeatCount > 0)
                return true
            }
        }

        return super.dispatchKeyEvent(event)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU && ::webView.isInitialized) {
            if (event?.repeatCount == 0) showAccountMenu()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun openSetup(resetServer: Boolean) {
        stopNativeVideoPlayback()
        if (resetServer) {
            ServerPreferences.clearServerUrl(this)
        }
        startActivity(Intent(this, SetupActivity::class.java))
        finish()
    }

    private fun searchIntentUrl(intent: Intent?): String? {
        val query = intent?.getStringExtra(SearchManager.QUERY)?.trim()
        return query?.takeIf { it.isNotEmpty() }?.let(::buildSearchUrl)
    }

    private fun navigateToSearch(query: String) {
        navigateWebView(buildSearchUrl(query))
    }

    private fun navigateWebView(url: String) {
        // Keep the current document and its history alive for Back. Older
        // servers and cold startup still need the normal WebView load.
        webView.evaluateJavascript(
            "window.__mediaNavigate?.(${JSONObject.quote(url)}) === true",
        ) { handled ->
            if (handled != "true" && !isFinishing && !isDestroyed) webView.loadUrl(url)
        }
    }

    private fun buildSearchUrl(query: String): String {
        val encoded = URLEncoder.encode(query.trim(), Charsets.UTF_8.name())
        val base = serverUrl.trimEnd('/')
        return "$base/search/?tv=1&q=$encoded"
    }

    private fun startVoiceSearch() {
        val intent =
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                )
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
        try {
            voiceSearchLauncher.launch(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.voice_search_failed, Toast.LENGTH_SHORT).show()
        }
    }

    private fun startTvCastPoller() {
        tvCastPoller?.shutdown()
        tvCastPoller =
            TvCastPoller(
                serverUrl = serverUrl.trimEnd('/'),
                sessionTokenProvider = {
                    AuthSession.resolveSessionToken(this, serverUrl)
                },
                onCast = { pending ->
                    runOnUiThread { handleTvCast(pending) }
                },
            )
        tvCastPoller?.start()
    }

    private fun handleTvCast(pending: JSONObject) {
        if (!playbackInForeground || isFinishing) return
        val type = pending.optString("type")
        val fileId = pending.optInt("fileId", 0)
        if (fileId <= 0 || (type != "movie" && type != "episode")) return

        val mediaId = pending.optInt("mediaId", 0)
        val startMs = pending.optLong("startTimeMs", 0L)
        val params =
            buildString {
                append("tv=1")
                if (mediaId > 0) append("&media=$mediaId")
                if (startMs > 0) append("&start=${startMs / 1000}")
            }

        stopNativeVideoPlayback()
        navigateWebView("${serverUrl.trimEnd('/')}/watch/$type/$fileId/?$params")
    }

    private inner class MediaAndroidBridge(private val uhdDisplay: Boolean) {
        @JavascriptInterface
        fun hasUhdDisplay(): Boolean = uhdDisplay

        @JavascriptInterface
        fun openAccountMenu() {
            runOnUiThread { if (playbackInForeground && !isFinishing) showAccountMenu() }
        }

        @JavascriptInterface
        fun setWebVideoPlaying(playing: Boolean) {
            runOnUiThread {
                webVideoPlaying = playing && playbackInForeground
                if (playing && !playbackInForeground) pauseWebPlayback()
                updateKeepScreenOn()
            }
        }

        @JavascriptInterface
        fun notifyTvBootReady() {
            runOnUiThread { dismissSplash() }
        }

        @JavascriptInterface
        fun setSearchKeyboardVisible(visible: Boolean) {
            webView.post {
                webView.searchEditing = visible
                val keyboard = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
                    ?: return@post
                if (visible) {
                    if (!webView.hasFocus()) webView.requestFocus()
                    keyboard.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT)
                } else {
                    keyboard.hideSoftInputFromWindow(webView.windowToken, 0)
                }
            }
        }

        /** False on devices whose HEVC decoder delivers frames unevenly, so the
         * web layer routes HEVC through an H.264 transcode instead of direct
         * play. True (reliable) everywhere else. */
        @JavascriptInterface
        fun hevcDirectPlayReliable(): Boolean {
            return !HevcDecoderQuirks.isJudderyHevcDecoder(
                android.os.Build.DEVICE,
                android.os.Build.BOARD,
                android.os.Build.PRODUCT,
            )
        }

        @JavascriptInterface
        fun logout() {
            runOnUiThread {
                performLogout()
            }
        }

        @JavascriptInterface
        fun prepareNativeVideo() {
            runOnUiThread { setNativeVideoOverlayActive(true) }
        }

        @JavascriptInterface
        fun play(payload: String) {
            runOnUiThread {
                val sessionToken = AuthSession.resolveSessionToken(this@MainActivity, serverUrl)
                val parsed = PlaybackPayload.parse(payload)
                if (parsed == null) {
                    webView.evaluateJavascript("window.__mediaNativePlayer?.onError?.()", null)
                    return@runOnUiThread
                }

                setNativeVideoOverlayActive(true)
                val profileCookieValue = AuthSession.resolveProfileCookie(serverUrl, parsed.profileId)
                nativePlayer.play(serverUrl, sessionToken, parsed, profileCookieValue)
                updateKeepScreenOn()
            }
        }

        @JavascriptInterface
        fun pause() {
            runOnUiThread {
                nativePlayer.pause()
                updateKeepScreenOn()
            }
        }

        @JavascriptInterface
        fun resume() {
            runOnUiThread {
                if (playbackInForeground) nativePlayer.resume()
                updateKeepScreenOn()
            }
        }

        @JavascriptInterface
        fun seekTo(positionMs: Double) {
            runOnUiThread { nativePlayer.seekTo(positionMs.toLong()) }
        }

        @JavascriptInterface
        fun setAudioTrack(index: Int): Boolean {
            if (index < 0 || !nativePlayer.isActive()) return false
            val selected = java.util.concurrent.atomic.AtomicBoolean(false)
            val latch = java.util.concurrent.CountDownLatch(1)
            runOnUiThread {
                selected.set(nativePlayer.selectAudioTrack(index))
                latch.countDown()
            }
            return try {
                latch.await(500, java.util.concurrent.TimeUnit.MILLISECONDS) && selected.get()
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                false
            }
        }

        @JavascriptInterface
        fun stop() {
            runOnUiThread { stopNativeVideoPlayback() }
        }

        @JavascriptInterface
        fun setEmbeddedSubtitle(index: Int): Boolean {
            if (!nativePlayer.isActive() || index < -1) return false
            runOnUiThread {
                if (playbackInForeground) nativePlayer.selectEmbeddedSubtitle(index)
            }
            return true
        }

        @JavascriptInterface
        fun setSubtitles(subtitleUrl: String): Boolean {
            if (!nativePlayer.isActive()) return false
            runOnUiThread {
                nativePlayer.updateSubtitles(subtitleUrl.takeIf { it.isNotBlank() })
            }
            return true
        }

        @JavascriptInterface
        fun setSubtitleVtt(vtt: String): Boolean {
            if (!nativePlayer.isActive()) return false
            runOnUiThread {
                nativePlayer.setSubtitleVtt(vtt)
            }
            return true
        }

        @JavascriptInterface
        fun setSubtitleStyles(json: String): Boolean {
            runOnUiThread {
                nativePlayer.applySubtitleStyles(json)
            }
            return true
        }

        @JavascriptInterface
        fun setVideoDisplayMode(mode: String) {
            runOnUiThread { nativePlayer.setDisplayMode(mode) }
        }

        @JavascriptInterface
        fun syncPlaybackState() {
            runOnUiThread { nativePlayer.syncPlaybackState() }
        }

        @JavascriptInterface
        fun setWebOverlayAlpha(alpha: Double) {
            runOnUiThread {
                applyNativeWebOverlayAlpha(alpha.toFloat())
            }
        }

        @JavascriptInterface
        fun raiseWebOverlay() {
            runOnUiThread {
                applyNativeWebOverlayAlpha(1f)
            }
        }
    }

    companion object {
        private const val USER_AGENT_TOKEN = "MediaAndroidTV"
        private const val SPLASH_POLL_MS = 300L
        private const val SPLASH_FADE_MS = 250L
        private const val PAUSE_WEB_PLAYBACK_JS =
            "(function(){document.querySelectorAll('video, audio').forEach(function(media){media.pause();});})();"
    }
}
