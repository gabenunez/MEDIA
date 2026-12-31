package com.media.app

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class PairingRelayCryptoTest {
    @Test
    fun base64UrlIsUnpaddedAndStrict() {
        assertEquals("aGVsbG8", PairingBase64Url.encode("hello".toByteArray()))
        assertArrayEquals("hello".toByteArray(), PairingBase64Url.decode("aGVsbG8"))
        assertNull(PairingBase64Url.decode("aGVsbG8="))
        assertNull(PairingBase64Url.decode("AB"))
        assertNull(PairingBase64Url.decode("a"))
    }

    @Test
    fun pairingIdIs128BitBase64Url() {
        repeat(20) {
            val id = PairingRelayCrypto.generatePairingId()
            assertEquals(PairingRelayCrypto.ID_LENGTH, id.length)
            assertEquals(16, PairingBase64Url.decode(id)!!.size)
            assertEquals(true, Regex("^[A-Za-z0-9_-]{22}$").matches(id))
        }
    }

    @Test
    fun pairingCodeIsAlwaysFourUnambiguousCharacters() {
        repeat(50) {
            val code = PairingRelayCrypto.generatePairingCode()
            assertEquals(4, code.length)
            assertEquals(true, Regex("^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$").matches(code))
            assertEquals(true, PairingRelayCrypto.isValidPairingCode(code))
            assertEquals(code, PairingRelayCrypto.formatPairingCode(code))
        }
        assertEquals(false, PairingRelayCrypto.isValidPairingCode("K7M"))
    }

    @Test
    fun phoneCanDecryptTvResultUsingOnlyQrPublicKey() {
        val tv = PairingRelayCrypto.generateKeyMaterial()
        val phone = PairingRelayCrypto.generateKeyMaterial()
        val id = PairingRelayCrypto.generatePairingId()
        val tvOnPhone = PairingRelayCrypto.publicKeyFromCoordinates(
            PairingBase64Url.encode(tv.publicKeyRaw.copyOfRange(1, 33)),
            PairingBase64Url.encode(tv.publicKeyRaw.copyOfRange(33, 65)),
        )!!
        val phoneOnTv = PairingRelayCrypto.publicKeyFromCoordinates(
            PairingBase64Url.encode(phone.publicKeyRaw.copyOfRange(1, 33)),
            PairingBase64Url.encode(phone.publicKeyRaw.copyOfRange(33, 65)),
        )!!

        val requestPlain = "{\"host\":\"https://media.example.com\",\"port\":\"\",\"password\":\"secret\"}".toByteArray()
        val request = PairingRelayCrypto.encrypt(phone.privateKey, tv.publicKey, id, requestPlain)
        assertArrayEquals(
            requestPlain,
            PairingRelayCrypto.decrypt(tv.privateKey, phoneOnTv, id, request),
        )

        val resultPlain = "{\"ok\":true}".toByteArray()
        val result = PairingRelayCrypto.encrypt(tv.privateKey, phoneOnTv, id, resultPlain)
        assertArrayEquals(
            resultPlain,
            PairingRelayCrypto.decrypt(phone.privateKey, tvOnPhone, id, result),
        )
    }

    @Test
    fun wrongPairingIdAndTamperedCiphertextFailAuthentication() {
        val first = PairingRelayCrypto.generateKeyMaterial()
        val second = PairingRelayCrypto.generateKeyMaterial()
        val id = PairingRelayCrypto.generatePairingId()
        val encrypted = PairingRelayCrypto.encrypt(first.privateKey, second.publicKey, id, "secret".toByteArray())

        assertNotNull(PairingRelayCrypto.decrypt(second.privateKey, first.publicKey, id, encrypted))
        assertNull(PairingRelayCrypto.decrypt(second.privateKey, first.publicKey, PairingRelayCrypto.generatePairingId(), encrypted))

        val tamperedBytes = PairingBase64Url.decode(encrypted.ciphertext)!!.also { it[2] = (it[2].toInt() xor 0x40).toByte() }
        val tampered = encrypted.copy(ciphertext = PairingBase64Url.encode(tamperedBytes))
        assertNull(
            PairingRelayCrypto.decrypt(
                second.privateKey,
                first.publicKey,
                id,
                tampered,
            ),
        )
    }

    @Test
    fun relayUrlCarriesInvitationOnlyInFragment() {
        val client = PairingRelayClient { _, _ -> }
        val url = client.pairingUrl
        assertEquals(true, url.startsWith("https://www.projectmedia.app/link/#v=1&id="))
        assertEquals(1, url.split("#").size - 1)
        val fragment = url.substringAfter("#")
        val id = fragment.substringAfter("id=").substringBefore("&")
        val key = fragment.substringAfter("key=").substringBefore("&")
        val code = fragment.substringAfter("code=")
        assertEquals(PairingRelayCrypto.ID_LENGTH, id.length)
        assertEquals(PairingRelayCrypto.RAW_P256_KEY_LENGTH, PairingBase64Url.decode(key)!!.size)
        assertEquals(4, code.length)
        assertEquals(client.pairingCode, code)
    }
}
