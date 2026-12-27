package com.media.app

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/**
 * HTTPS QR pairing for Play releases.
 *
 * The TV publishes only its ephemeral public key in the QR fragment. It polls
 * projectmedia.app for an encrypted request, decrypts the server details in
 * memory, connects directly to the configured MEDIA! server, and posts an
 * encrypted result for the phone. The relay never receives plaintext.
 */
class PairingRelayClient(
    private val relayBaseUrl: String = OFFICIAL_RELAY_BASE,
    private val onCodeAnnounced: (String) -> Unit = {},
    private val onConfirmationRequested: (String) -> Unit = {},
    private val onPairingIdle: () -> Unit = {},
    private val onPaired: (ConnectResult, String) -> Unit,
) {
    private val baseUrl = relayBaseUrl.trimEnd('/')
    private val keyMaterial = PairingRelayCrypto.generateKeyMaterial()
    private val pairingId = PairingRelayCrypto.generatePairingId()
    @Volatile private var stopped = false
    private var pollingThread: Thread? = null
    private val confirmationLock = Object()
    private var awaitingConfirmation = false
    private var confirmationDecision: Boolean? = null
    private var announcedCode: String? = null

    val pairingUrl: String
        get() = "$baseUrl/pair/#v=1&id=$pairingId&key=${PairingBase64Url.encode(keyMaterial.publicKeyRaw)}"

    fun start() {
        check(URL(baseUrl).protocol.equals("https", ignoreCase = true)) { "Pairing relay must use HTTPS" }
        if (pollingThread != null) return
        pollingThread = Thread({ pollLoop() }, "media-pairing-relay").apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        stopped = true
        synchronized(confirmationLock) {
            confirmationLock.notifyAll()
        }
        pollingThread?.interrupt()
        pollingThread = null
    }

    /** Called only after the person has compared the TV code with the code on their phone. */
    fun confirmPendingRequest(): Boolean {
        return synchronized(confirmationLock) {
            if (stopped || !awaitingConfirmation) return@synchronized false
            confirmationDecision = true
            confirmationLock.notifyAll()
            true
        }
    }

    fun declinePendingRequest(): Boolean {
        return synchronized(confirmationLock) {
            if (!awaitingConfirmation) return@synchronized false
            confirmationDecision = false
            confirmationLock.notifyAll()
            true
        }
    }

    private fun pollLoop() {
        try {
            while (!stopped && !Thread.currentThread().isInterrupted) {
                val body = fetchRequest()
                if (body != null) {
                    val connected = handleRequest(body)
                    if (connected) return
                    continue
                }
                Thread.sleep(POLL_INTERVAL_MS)
            }
        } catch (_: InterruptedException) {
            // The setup screen was closed or pairing completed.
        }
    }

    private fun fetchRequest(): String? {
        return try {
            val connection = open("GET", "$baseUrl/api/pair/$pairingId/")
            try {
                val code = connection.responseCode
                if (code == HttpURLConnection.HTTP_OK) {
                    readLimited(connection.inputStream, MAX_RELAY_BODY_BYTES)
                } else {
                    // 404 means the phone has not submitted its encrypted request yet.
                    connection.errorStream?.close()
                    null
                }
            } finally {
                connection.disconnect()
            }
        } catch (_: Exception) {
            null
        }
    }

    /** Returns true when pairing succeeded and the polling loop should end. */
    private fun handleRequest(body: String): Boolean {
        val phonePublicKey: java.security.PublicKey
        val plaintext: ByteArray
        try {
            val envelope = JSONObject(body)
            if (envelope.optInt("v") != 1) return false
            val phoneObject = envelope.optJSONObject("phonePublicKey") ?: return false
            phonePublicKey = PairingRelayCrypto.publicKeyFromCoordinates(
                phoneObject.optString("x"),
                phoneObject.optString("y"),
            ) ?: return false
            val encrypted = RelayEncryptedPayload(
                iv = envelope.optString("iv", ""),
                ciphertext = envelope.optString("ciphertext", ""),
            )
            plaintext = PairingRelayCrypto.decrypt(
                keyMaterial.privateKey,
                phonePublicKey,
                pairingId,
                encrypted,
            ) ?: return false
        } catch (_: Exception) {
            return false
        }

        if (plaintext.size > MAX_RELAY_BODY_BYTES) return false
        val request = try {
            JSONObject(String(plaintext, Charsets.UTF_8))
        } catch (_: Exception) {
            return false
        } finally {
            plaintext.fill(0)
        }

        val confirmationCode = request.optString("confirmationCode", "")
        if (!CONFIRMATION_CODE_PATTERN.matches(confirmationCode)) return false

        when (request.optString("kind", "")) {
            "hello" -> {
                // The phone announces its encrypted comparison code as soon as its page loads.
                // No server address or password is present in this first message.
                announcedCode = confirmationCode
                if (!stopped) onCodeAnnounced(confirmationCode)
                return false
            }
            "pair" -> {
                if (announcedCode != confirmationCode) {
                    if (!stopped) {
                        postResult(
                            phonePublicKey,
                            PairOutcome(error = "The confirmation code changed. Check both screens, then try again."),
                        )
                        if (!stopped) onPairingIdle()
                    }
                    return false
                }
            }
            else -> return false
        }

        val host = request.optString("host", "")
        val port = request.optString("port", "")
        val password = if (request.has("password") && !request.isNull("password")) {
            request.optString("password", "")
        } else {
            ""
        }

        val approved = awaitConfirmation(confirmationCode)
        if (approved != true) {
            if (!stopped) {
                val message = if (approved == false) {
                    "Pairing was declined on the TV. Check the code shown on your TV and try again."
                } else {
                    "The confirmation timed out on the TV. Check the code shown on your TV and try again."
                }
                postResult(phonePublicKey, PairOutcome(error = message))
                if (!stopped) onPairingIdle()
            }
            return false
        }

        val serverUrl = ServerPreferences.normalizeServerUrl(host, port)
        val outcome: PairOutcome = when {
            serverUrl == null -> PairOutcome(error = "Enter a valid MEDIA! server address.")
            !ServerPreferences.isAllowedServerUrl(serverUrl, allowCleartext = false) ->
                PairOutcome(error = "MEDIA! for Android TV requires an HTTPS server address.")
            else -> {
                val result = ServerConnector.connect(serverUrl, password.ifEmpty { null })
                if (result.success) {
                    PairOutcome(result = result, serverUrl = result.serverUrl ?: serverUrl)
                } else {
                    PairOutcome(error = result.error?.takeIf { it.isNotBlank() } ?: "The TV could not connect to that server.")
                }
            }
        }

        postResult(phonePublicKey, outcome)
        if (outcome.result != null) {
            stopped = true
            onPaired(outcome.result, outcome.serverUrl!!)
            return true
        }
        if (!stopped) onPairingIdle()
        return false
    }

    /** Blocks the polling thread without blocking the TV UI while the person compares both codes. */
    private fun awaitConfirmation(code: String): Boolean? {
        synchronized(confirmationLock) {
            if (stopped) return null
            confirmationDecision = null
            awaitingConfirmation = true
            onConfirmationRequested(code)
            val deadlineNanos = System.nanoTime() + CONFIRM_TIMEOUT_MS * 1_000_000L
            try {
                while (confirmationDecision == null && !stopped) {
                    val remainingNanos = deadlineNanos - System.nanoTime()
                    if (remainingNanos <= 0L) break
                    val waitMillis = (remainingNanos / 1_000_000L).coerceAtLeast(1L)
                    confirmationLock.wait(waitMillis)
                }
                return confirmationDecision
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return null
            } finally {
                awaitingConfirmation = false
                confirmationDecision = null
            }
        }
    }

    private fun postResult(phonePublicKey: java.security.PublicKey, outcome: PairOutcome) {
        val resultJson = JSONObject().apply {
            put("ok", outcome.result != null)
            if (outcome.result == null) put("error", (outcome.error ?: "Connection failed").take(300))
        }
        val plaintext = resultJson.toString().toByteArray(Charsets.UTF_8)
        val envelope = try {
            PairingRelayCrypto.encrypt(keyMaterial.privateKey, phonePublicKey, pairingId, plaintext)
        } finally {
            plaintext.fill(0)
        }
        val body = JSONObject().apply {
            put("v", 1)
            put("iv", envelope.iv)
            put("ciphertext", envelope.ciphertext)
        }.toString().toByteArray(Charsets.UTF_8)

        try {
            var delayMs = 350L
            repeat(RESULT_POST_ATTEMPTS) { attempt ->
                if (stopped) return
                if (postResultOnce(body)) return
                if (attempt < RESULT_POST_ATTEMPTS - 1) {
                    try {
                        Thread.sleep(delayMs)
                        delayMs *= 2
                    } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        return
                    }
                }
            }
        } finally {
            body.fill(0)
        }
    }

    private fun postResultOnce(body: ByteArray): Boolean {
        return try {
            val connection = open("POST", "$baseUrl/api/pair/$pairingId/result/")
            try {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
                val code = connection.responseCode
                if (code in 200..299) {
                    connection.inputStream?.close()
                    true
                } else {
                    connection.errorStream?.close()
                    false
                }
            } finally {
                connection.disconnect()
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun open(method: String, url: String): HttpsURLConnection {
        val connection = URL(url).openConnection() as? HttpsURLConnection
            ?: throw IllegalStateException("Pairing relay must use HTTPS")
        if (!connection.url.protocol.equals("https", ignoreCase = true)) {
            throw IllegalStateException("Pairing relay must use HTTPS")
        }
        return connection.apply {
            requestMethod = method
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            useCaches = false
            instanceFollowRedirects = false
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-store")
            setRequestProperty("User-Agent", "MEDIA-TV-Android")
        }
    }

    private fun readLimited(stream: InputStream?, maxBytes: Int): String? {
        if (stream == null) return null
        stream.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(2048)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                if (output.size() + read > maxBytes) return null
                output.write(buffer, 0, read)
            }
            return output.toString(Charsets.UTF_8.name())
        }
    }

    private data class PairOutcome(
        val result: ConnectResult? = null,
        val serverUrl: String? = null,
        val error: String? = null,
    )

    companion object {
        const val OFFICIAL_RELAY_BASE = "https://www.projectmedia.app"
        private const val POLL_INTERVAL_MS = 1500L
        private const val CONNECT_TIMEOUT_MS = 8000
        private const val READ_TIMEOUT_MS = 10000
        private const val MAX_RELAY_BODY_BYTES = 8192
        private const val RESULT_POST_ATTEMPTS = 3
        private const val CONFIRM_TIMEOUT_MS = 90_000L
        private val CONFIRMATION_CODE_PATTERN = Regex("\\d{6}")
    }
}
