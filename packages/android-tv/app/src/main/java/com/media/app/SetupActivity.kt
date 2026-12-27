package com.media.app

import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import fi.iki.elonen.NanoHTTPD
import java.util.concurrent.Executors
import kotlin.math.roundToInt

class SetupActivity : AppCompatActivity() {
    private val executor = Executors.newSingleThreadExecutor()
    private lateinit var hostInput: EditText
    private lateinit var portInput: EditText
    private lateinit var portField: View
    private lateinit var passwordField: View
    private lateinit var passwordInput: EditText
    private lateinit var statusText: TextView
    private lateinit var connectButton: Button
    private lateinit var qrCodeImage: ImageView
    private lateinit var pairingUrlText: TextView
    private lateinit var pairingCodeText: TextView
    private lateinit var pairingStatusText: TextView

    private var pairingServer: PairingServer? = null
    private var pairingRelayClient: PairingRelayClient? = null
    private var confirmationDialog: AlertDialog? = null
    private var pairingToken: String = ""
    private val allowCleartextServer by lazy { resources.getBoolean(R.bool.allow_cleartext_server) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN)

        if (ServerPreferences.getServerUrl(this) != null) {
            startMainActivity()
            return
        }

        setContentView(R.layout.activity_setup)

        hostInput = findViewById(R.id.hostInput)
        portInput = findViewById(R.id.portInput)
        portField = findViewById(R.id.portField)
        passwordField = findViewById(R.id.passwordField)
        passwordInput = findViewById(R.id.passwordInput)
        statusText = findViewById(R.id.statusText)
        connectButton = findViewById(R.id.connectButton)
        qrCodeImage = findViewById(R.id.qrCodeImage)
        pairingUrlText = findViewById(R.id.pairingUrlText)
        pairingCodeText = findViewById(R.id.pairingCodeText)
        pairingStatusText = findViewById(R.id.pairingStatusText)

        connectButton.setOnClickListener { attemptManualConnect() }
        hostInput.setOnEditorActionListener { _, _, _ ->
            if (passwordField.visibility == View.VISIBLE) {
                passwordInput.requestFocus()
            } else {
                attemptManualConnect()
            }
            true
        }
        portInput.setOnEditorActionListener { _, _, _ ->
            if (passwordField.visibility == View.VISIBLE) {
                passwordInput.requestFocus()
            } else {
                attemptManualConnect()
            }
            true
        }
        passwordInput.setOnEditorActionListener { _, _, _ ->
            attemptManualConnect()
            true
        }

        hostInput.showSoftInputOnFocus = false
        portInput.showSoftInputOnFocus = false
        passwordInput.showSoftInputOnFocus = false
        prepareManualInput(hostInput)
        prepareManualInput(portInput)
        prepareManualInput(passwordInput)
        hostInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                syncPortFieldVisibility()
            }
        })
        syncPortFieldVisibility()

        if (allowCleartextServer) {
            startPairingServer()
        } else {
            findViewById<TextView>(R.id.setupSubheading).setText(R.string.setup_https_subheading)
            hostInput.setHint(R.string.host_https_hint)
            findViewById<View>(R.id.privacyButton).apply {
                visibility = View.VISIBLE
                setOnClickListener { showPrivacyNotice(this@SetupActivity) }
            }
            startRelayPairing()
        }
        connectButton.post { connectButton.requestFocus() }
    }

    private fun hostLooksLikeAbsoluteUrl(value: String): Boolean {
        val trimmed = value.trim()
        return trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
    }

    private fun syncPortFieldVisibility() {
        val hidePort = !allowCleartextServer || hostLooksLikeAbsoluteUrl(hostInput.text.toString())
        portField.visibility = if (hidePort) View.GONE else View.VISIBLE
        if (hidePort) {
            portInput.text = null
        }
    }

    override fun onDestroy() {
        stopPairingServer()
        stopPairingRelay()
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun prepareManualInput(field: EditText) {
        val openKeyboard = {
            field.requestFocus()
            field.post {
                val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
                imm.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT)
            }
        }
        field.setOnClickListener { openKeyboard() }
        field.setOnKeyListener { _, keyCode, event ->
            if (ViewCompat.getRootWindowInsets(field)?.isVisible(WindowInsetsCompat.Type.ime()) == true) {
                return@setOnKeyListener false
            }
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                    // Let the opening press finish before the keyboard can receive it.
                    if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) openKeyboard()
                    true
                }
                KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                    if (event.action == KeyEvent.ACTION_DOWN) {
                        val direction = when (keyCode) {
                            KeyEvent.KEYCODE_DPAD_UP -> View.FOCUS_UP
                            KeyEvent.KEYCODE_DPAD_DOWN -> View.FOCUS_DOWN
                            KeyEvent.KEYCODE_DPAD_LEFT -> View.FOCUS_LEFT
                            else -> View.FOCUS_RIGHT
                        }
                        field.focusSearch(direction)?.requestFocus(direction)
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun startPairingServer() {
        pairingToken = PairingServer.createToken()
        val localIp = NetworkUtils.getLocalIpAddress()

        if (localIp == null) {
            pairingStatusText.setText(R.string.pairing_unavailable)
            qrCodeImage.setImageDrawable(null)
            return
        }

        val pairingUrl = "http://$localIp:${PairingServer.PORT}/?token=$pairingToken"
        pairingUrlText.text = getString(R.string.pairing_address, localIp, PairingServer.PORT)
        QrCodeGenerator.create(pairingUrl, 512)?.let { qrCodeImage.setImageBitmap(it) }

        pairingServer = PairingServer(
            port = PairingServer.PORT,
            context = applicationContext,
            pairingToken = pairingToken,
            onPaired = { result, serverUrl ->
                runOnUiThread {
                    completeConnection(serverUrl, result.sessionToken, fromPairing = true)
                }
            },
        )

        try {
            pairingServer?.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
            pairingStatusText.setText(R.string.pairing_waiting)
        } catch (_: Exception) {
            pairingStatusText.setText(R.string.pairing_unavailable)
        }
    }

    private fun stopPairingServer() {
        pairingServer?.stop()
        pairingServer = null
    }

    private fun startRelayPairing() {
        val client = PairingRelayClient(
            onCodeAnnounced = { code ->
                runOnUiThread { showAnnouncedCode(code) }
            },
            onConfirmationRequested = { code ->
                runOnUiThread { showPairingConfirmation(code) }
            },
            onPairingIdle = {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        dismissPairingConfirmation()
                        val status = if (pairingCodeText.visibility == View.VISIBLE) {
                            R.string.pairing_code_ready
                        } else {
                            R.string.pairing_waiting
                        }
                        pairingStatusText.setText(status)
                    }
                }
            },
            onPaired = { result, serverUrl ->
                runOnUiThread {
                    completeConnection(serverUrl, result.sessionToken, fromPairing = true)
                }
            },
        )
        pairingRelayClient = client
        pairingUrlText.setText(R.string.pairing_relay_address)
        pairingCodeText.text = null
        pairingCodeText.visibility = View.GONE
        QrCodeGenerator.create(client.pairingUrl, 512)?.let { qrCodeImage.setImageBitmap(it) }
        pairingStatusText.setText(R.string.pairing_waiting)

        try {
            client.start()
        } catch (_: Exception) {
            pairingStatusText.setText(R.string.pairing_unavailable)
        }
    }

    private fun showAnnouncedCode(code: String) {
        if (isFinishing || isDestroyed) return
        pairingCodeText.text = formatConfirmationCode(code)
        pairingCodeText.visibility = View.VISIBLE
        pairingStatusText.setText(R.string.pairing_code_ready)
    }

    private fun formatConfirmationCode(code: String): String = "${code.take(3)} ${code.drop(3)}"

    private fun showPairingConfirmation(code: String) {
        if (isFinishing || isDestroyed) {
            pairingRelayClient?.declinePendingRequest()
            return
        }
        dismissPairingConfirmation()
        pairingStatusText.setText(R.string.pairing_checking_code)

        val density = resources.displayMetrics.density
        fun px(value: Int): Int = (value * density).roundToInt()
        val formattedCode = formatConfirmationCode(code)
        val prompt = TextView(this).apply {
            text = getString(R.string.pairing_confirm_prompt)
            setTextColor(ContextCompat.getColor(this@SetupActivity, R.color.media_text))
            textSize = 16f
            gravity = android.view.Gravity.CENTER
        }
        val codeView = TextView(this).apply {
            text = formattedCode
            setTextColor(ContextCompat.getColor(this@SetupActivity, R.color.media_primary))
            textSize = 34f
            typeface = Typeface.MONOSPACE
            letterSpacing = 0.12f
            gravity = android.view.Gravity.CENTER
            setPadding(0, px(16), 0, px(16))
        }
        val warning = TextView(this).apply {
            text = getString(R.string.pairing_confirm_warning)
            setTextColor(ContextCompat.getColor(this@SetupActivity, R.color.media_text_muted))
            textSize = 15f
            gravity = android.view.Gravity.CENTER
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = android.view.Gravity.CENTER_HORIZONTAL
            setPadding(px(24), px(6), px(24), px(4))
            addView(prompt)
            addView(codeView)
            addView(warning)
        }

        confirmationDialog = AlertDialog.Builder(this, R.style.Theme_MediaTV_Dialog)
            .setTitle(R.string.pairing_confirm_title)
            .setView(content)
            .setPositiveButton(R.string.pairing_confirm_action) { _, _ ->
                confirmationDialog = null
                pairingStatusText.setText(R.string.connecting)
                pairingRelayClient?.confirmPendingRequest()
            }
            .setNegativeButton(R.string.pairing_decline_action) { _, _ ->
                confirmationDialog = null
                pairingStatusText.setText(R.string.pairing_waiting)
                pairingRelayClient?.declinePendingRequest()
            }
            .setOnCancelListener {
                confirmationDialog = null
                pairingStatusText.setText(R.string.pairing_waiting)
                pairingRelayClient?.declinePendingRequest()
            }
            .show()
    }

    private fun dismissPairingConfirmation() {
        confirmationDialog?.dismiss()
        confirmationDialog = null
    }

    private fun stopPairingRelay() {
        dismissPairingConfirmation()
        pairingRelayClient?.stop()
        pairingRelayClient = null
    }

    private fun attemptManualConnect() {
        val serverUrl = ServerPreferences.normalizeServerUrl(
            hostInput.text.toString(),
            portInput.text.toString(),
        )

        if (serverUrl == null) {
            statusText.setTextColor(ContextCompat.getColor(this, R.color.media_error))
            statusText.setText(R.string.invalid_host)
            hostInput.requestFocus()
            return
        }
        if (!ServerPreferences.isAllowedServerUrl(serverUrl, allowCleartextServer)) {
            statusText.setTextColor(ContextCompat.getColor(this, R.color.media_error))
            statusText.setText(R.string.https_address_required)
            hostInput.requestFocus()
            return
        }

        setManualConnecting(true)
        statusText.setTextColor(ContextCompat.getColor(this, R.color.media_text_muted))
        statusText.text = getString(R.string.connecting)

        val password = passwordInput.text?.toString().orEmpty().ifEmpty { null }

        executor.execute {
            val result = ServerConnector.connect(serverUrl, password)
            runOnUiThread {
                setManualConnecting(false)
                if (result.success) {
                    completeConnection(
                        result.serverUrl ?: serverUrl,
                        result.sessionToken,
                        fromPairing = false,
                    )
                } else if (result.passwordRequired) {
                    showPasswordField(focus = true)
                    statusText.setTextColor(ContextCompat.getColor(this, R.color.media_error))
                    statusText.text = if (password.isNullOrBlank()) {
                        getString(R.string.password_required)
                    } else {
                        result.error?.takeIf { it.isNotBlank() }
                            ?: getString(R.string.auth_failed)
                    }
                } else {
                    statusText.setTextColor(ContextCompat.getColor(this, R.color.media_error))
                    statusText.text = getString(R.string.connection_failed)
                }
            }
        }
    }

    private fun showPasswordField(focus: Boolean) {
        passwordField.visibility = View.VISIBLE
        connectButton.nextFocusUpId = passwordInput.id
        if (focus) {
            passwordInput.post { passwordInput.requestFocus() }
        }
    }

    private fun completeConnection(
        serverUrl: String,
        sessionToken: String?,
        fromPairing: Boolean,
    ) {
        if (isFinishing || isDestroyed) return
        ServerPreferences.saveServerUrl(this, serverUrl)
        SessionPreferences.saveSessionToken(this, sessionToken)

        if (fromPairing) {
            pairingStatusText.setTextColor(ContextCompat.getColor(this, R.color.media_primary))
            pairingStatusText.setText(R.string.connected)
        } else {
            statusText.setTextColor(ContextCompat.getColor(this, R.color.media_primary))
            statusText.setText(R.string.connected)
        }

        stopPairingServer()
        stopPairingRelay()
        startMainActivity()
    }

    private fun setManualConnecting(connecting: Boolean) {
        connectButton.isEnabled = !connecting
        hostInput.isEnabled = !connecting
        portInput.isEnabled = !connecting
        passwordInput.isEnabled = !connecting
        connectButton.text = if (connecting) {
            getString(R.string.connecting)
        } else {
            getString(R.string.connect)
        }
    }

    private fun startMainActivity() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            finishAffinity()
            return true
        }
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            return true
        }
        return super.onKeyDown(keyCode, event)
    }
}
