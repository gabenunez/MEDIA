package com.media.app

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.PublicKey
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Strict, dependency-free base64url for pairing payloads (unpadded, URL-safe alphabet). */
internal object PairingBase64Url {
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    private val lookup = IntArray(128) { -1 }.also { table ->
        ALPHABET.forEachIndexed { index, char -> table[char.code] = index }
    }

    fun encode(bytes: ByteArray): String {
        val out = StringBuilder((bytes.size * 4 + 2) / 3)
        var index = 0
        while (index < bytes.size) {
            val b0 = bytes[index].toInt() and 0xff
            val b1 = if (index + 1 < bytes.size) bytes[index + 1].toInt() and 0xff else 0
            val b2 = if (index + 2 < bytes.size) bytes[index + 2].toInt() and 0xff else 0
            out.append(ALPHABET[b0 ushr 2])
            out.append(ALPHABET[((b0 and 0x03) shl 4) or (b1 ushr 4)])
            if (index + 1 < bytes.size) out.append(ALPHABET[((b1 and 0x0f) shl 2) or (b2 ushr 6)])
            if (index + 2 < bytes.size) out.append(ALPHABET[b2 and 0x3f])
            index += 3
        }
        return out.toString()
    }

    /** Returns null for padding, invalid characters, or non-zero unused trailing bits. */
    fun decode(value: String): ByteArray? {
        if (value.isEmpty() || value.length > 8192 || value.length % 4 == 1) return null
        val out = ByteArray((value.length * 3) / 4)
        var outIndex = 0
        var index = 0
        while (index < value.length) {
            val c0 = digit(value[index])
            val c1 = digit(value[index + 1])
            val has2 = index + 2 < value.length
            val has3 = index + 3 < value.length
            val c2 = if (has2) digit(value[index + 2]) else -1
            val c3 = if (has3) digit(value[index + 3]) else -1
            if (c0 < 0 || c1 < 0 || (has2 && c2 < 0) || (has3 && c3 < 0)) return null
            out[outIndex++] = ((c0 shl 2) or (c1 ushr 4)).toByte()
            if (has2) out[outIndex++] = (((c1 and 0x0f) shl 4) or (c2 ushr 2)).toByte()
            if (has3) out[outIndex++] = (((c2 and 0x03) shl 6) or c3).toByte()
            index += 4
        }
        return if (encode(out) == value) out else null
    }

    fun decodeExact(value: String?, length: Int): ByteArray? {
        if (value == null) return null
        val decoded = decode(value) ?: return null
        return if (decoded.size == length) decoded else null
    }

    private fun digit(char: Char): Int = if (char.code < 128) lookup[char.code] else -1
}

internal data class RelayEncryptedPayload(
    val iv: String,
    val ciphertext: String,
)

internal object PairingRelayCrypto {
    const val ID_LENGTH = 22
    const val RAW_P256_KEY_LENGTH = 65
    const val IV_LENGTH = 12
    const val MAX_CIPHERTEXT_CHARS = 6144
    private const val GCM_TAG_BITS = 128
    private val random = SecureRandom()

    class KeyMaterial(
        val privateKey: PrivateKey,
        val publicKey: PublicKey,
        val publicKeyRaw: ByteArray,
    )

    fun generateKeyMaterial(): KeyMaterial {
        val generator = KeyPairGenerator.getInstance("EC").apply {
            initialize(ECGenParameterSpec("secp256r1"), random)
        }
        val pair = generator.generateKeyPair()
        val publicKey = pair.public as ECPublicKey
        val raw = ByteArray(RAW_P256_KEY_LENGTH)
        raw[0] = 0x04
        copyUnsignedFixed(publicKey.w.affineX, raw, 1)
        copyUnsignedFixed(publicKey.w.affineY, raw, 33)
        return KeyMaterial(pair.private, pair.public, raw)
    }

    fun generatePairingId(): String {
        val bytes = ByteArray(16)
        random.nextBytes(bytes)
        return PairingBase64Url.encode(bytes)
    }

    const val PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    const val PAIRING_CODE_LENGTH = 4
    private val PAIRING_CODE_PATTERN = Regex("^[$PAIRING_CODE_ALPHABET]{$PAIRING_CODE_LENGTH}$")

    /** One fixed four-character alphanumeric code for the lifetime of a TV setup screen. */
    fun generatePairingCode(): String = buildString(PAIRING_CODE_LENGTH) {
        repeat(PAIRING_CODE_LENGTH) { append(PAIRING_CODE_ALPHABET[random.nextInt(PAIRING_CODE_ALPHABET.length)]) }
    }

    fun isValidPairingCode(code: String): Boolean = PAIRING_CODE_PATTERN.matches(code)

    fun formatPairingCode(code: String): String = if (isValidPairingCode(code)) code else ""

    fun publicKeyFromCoordinates(x: String?, y: String?): PublicKey? {
        val xBytes = PairingBase64Url.decodeExact(x, 32) ?: return null
        val yBytes = PairingBase64Url.decodeExact(y, 32) ?: return null
        return try {
            val point = ECPoint(BigInteger(1, xBytes), BigInteger(1, yBytes))
            val params = AlgorithmParameters.getInstance("EC").apply {
                init(ECGenParameterSpec("secp256r1"))
            }.getParameterSpec(ECParameterSpec::class.java)
            KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point, params))
        } catch (_: Exception) {
            null
        }
    }

    fun encrypt(
        privateKey: PrivateKey,
        peerPublicKey: PublicKey,
        pairingId: String,
        plaintext: ByteArray,
    ): RelayEncryptedPayload {
        val iv = ByteArray(IV_LENGTH).also(random::nextBytes)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, deriveAesKey(privateKey, peerPublicKey), GCMParameterSpec(GCM_TAG_BITS, iv))
        cipher.updateAAD(pairingId.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(plaintext)
        return RelayEncryptedPayload(PairingBase64Url.encode(iv), PairingBase64Url.encode(encrypted))
    }

    /** Returns null when authentication fails; caller must treat that as an unusable message. */
    fun decrypt(
        privateKey: PrivateKey,
        peerPublicKey: PublicKey,
        pairingId: String,
        payload: RelayEncryptedPayload,
    ): ByteArray? {
        val iv = PairingBase64Url.decodeExact(payload.iv, IV_LENGTH) ?: return null
        if (payload.ciphertext.length > MAX_CIPHERTEXT_CHARS) return null
        val ciphertext = PairingBase64Url.decode(payload.ciphertext) ?: return null
        if (ciphertext.size < GCM_TAG_BITS / 8) return null
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, deriveAesKey(privateKey, peerPublicKey), GCMParameterSpec(GCM_TAG_BITS, iv))
            cipher.updateAAD(pairingId.toByteArray(Charsets.UTF_8))
            cipher.doFinal(ciphertext)
        } catch (_: Exception) {
            null
        }
    }

    private fun deriveAesKey(privateKey: PrivateKey, peerPublicKey: PublicKey): SecretKey {
        val agreement = KeyAgreement.getInstance("ECDH")
        agreement.init(privateKey)
        agreement.doPhase(peerPublicKey, true)
        val shared = agreement.generateSecret()
        try {
            if (shared.size != 32) throw IllegalStateException("Unexpected P-256 shared secret size")
            return SecretKeySpec(shared, "AES")
        } finally {
            shared.fill(0)
        }
    }

    private fun copyUnsignedFixed(value: BigInteger, destination: ByteArray, offset: Int) {
        val bytes = value.toByteArray()
        val sourceStart = if (bytes.size > 32) bytes.size - 32 else 0
        val sourceLength = bytes.size - sourceStart
        val destinationStart = offset + 32 - sourceLength.coerceAtMost(32)
        System.arraycopy(bytes, sourceStart, destination, destinationStart, sourceLength.coerceAtMost(32))
    }
}
