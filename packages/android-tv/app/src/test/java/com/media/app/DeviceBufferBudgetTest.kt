package com.media.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceBufferBudgetTest {
    @Test
    fun durationMsForBytesMatchesBitrateMath() {
        // 100 Mbps = 12_500_000 B/s → 125_000_000 bytes lasts exactly 10s
        assertEquals(
            10_000,
            DeviceBufferBudget.durationMsForBytes(125_000_000L, 100.0),
        )
    }

    @Test
    fun generousMemoryYieldsLargerUhdBudget() {
        // The existing large-device budget remains available.
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 768L * 1024L * 1024L,
                usedHeapBytes = 64L * 1024L * 1024L,
                availSystemBytes = 2L * 1024L * 1024L * 1024L,
                lowMemory = false,
                hls = false,
                uhd = true,
            )
        assertTrue(profile.targetBufferBytes >= 300 * 1024 * 1024)
        assertTrue(profile.minBufferMs < profile.maxBufferMs)
        assertEquals(32L * 1024L * 1024L, profile.progressiveChunkBytes)
        val capacity =
            DeviceBufferBudget.durationMsForBytes(profile.targetBufferBytes.toLong(), 100.0)
        assertTrue(
            "min=${profile.minBufferMs} capacityAt100Mbps=$capacity",
            profile.minBufferMs < capacity,
        )
        assertTrue(profile.transferStallAheadMs < profile.minBufferMs)
    }

    @Test
    fun generousMemoryYieldsDeepHdBand() {
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 768L * 1024L * 1024L,
                usedHeapBytes = 64L * 1024L * 1024L,
                availSystemBytes = 2L * 1024L * 1024L * 1024L,
                lowMemory = false,
                hls = false,
                uhd = false,
            )
        assertTrue(profile.targetBufferBytes >= 300 * 1024 * 1024)
        // HD should keep a deep runway when memory allows (old fixed band was ~108s).
        assertTrue(profile.minBufferMs >= 60_000)
        val capacity =
            DeviceBufferBudget.durationMsForBytes(profile.targetBufferBytes.toLong(), 25.0)
        assertTrue(
            "min=${profile.minBufferMs} capacityAt25Mbps=$capacity",
            profile.minBufferMs < capacity,
        )
        assertTrue(profile.progressiveChunkBytes >= 4L * 1024L * 1024L)
        assertTrue(profile.transferStallAheadMs < profile.minBufferMs)
    }

    @Test
    fun lowMemoryCapsTheBudget() {
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 512L * 1024L * 1024L,
                usedHeapBytes = 64L * 1024L * 1024L,
                availSystemBytes = 2L * 1024L * 1024L * 1024L,
                lowMemory = true,
                hls = false,
                uhd = false,
            )
        assertEquals(DeviceBufferBudget.LOW_MEMORY_TARGET_BYTES.toInt(), profile.targetBufferBytes)
    }

    @Test
    fun lowRamDeviceUsesTheTightAllocatorCeilingAndKeepsPlaybackInvariants() {
        for (uhd in listOf(false, true)) {
            val profile =
                DeviceBufferBudget.resolve(
                    maxHeapBytes = 768L * 1024L * 1024L,
                    usedHeapBytes = 64L * 1024L * 1024L,
                    availSystemBytes = 2L * 1024L * 1024L * 1024L,
                    lowMemory = false,
                    hls = false,
                    uhd = uhd,
                    lowRamDevice = true,
                )
            assertEquals(DeviceBufferBudget.LOW_RAM_TARGET_BYTES.toInt(), profile.targetBufferBytes)
            assertExoPlayerLoadControlInvariants(profile)
            val bitrate = if (uhd) 100.0 else 25.0
            val capacity = DeviceBufferBudget.durationMsForBytes(profile.targetBufferBytes.toLong(), bitrate)
            assertTrue(
                "min=${profile.minBufferMs} capacity=$capacity uhd=$uhd",
                profile.minBufferMs < capacity,
            )
        }
    }

    @Test
    fun tightMemoryStillMeetsFloorAndInvariant() {
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 256L * 1024L * 1024L,
                usedHeapBytes = 200L * 1024L * 1024L,
                availSystemBytes = 180L * 1024L * 1024L,
                lowMemory = false,
                hls = true,
                uhd = true,
            )
        assertEquals(DeviceBufferBudget.UHD_MIN_TARGET_BYTES.toInt(), profile.targetBufferBytes)
        val capacity =
            DeviceBufferBudget.durationMsForBytes(profile.targetBufferBytes.toLong(), 100.0)
        assertTrue(profile.minBufferMs < capacity)
        assertEquals(0L, profile.progressiveChunkBytes)
        assertExoPlayerLoadControlInvariants(profile)
    }

    @Test
    fun uhdKeepsRoomForLargeKeyframeAlignedHlsSegments() {
        for (lowMemory in listOf(false, true)) {
            val profile =
                DeviceBufferBudget.resolve(
                    maxHeapBytes = 256L * 1024L * 1024L,
                    usedHeapBytes = 200L * 1024L * 1024L,
                    availSystemBytes = 180L * 1024L * 1024L,
                    lowMemory = lowMemory,
                    hls = true,
                    uhd = true,
                )
            assertTrue(profile.targetBufferBytes >= DeviceBufferBudget.UHD_MIN_TARGET_BYTES.toInt())
            assertTrue(
                "target=${profile.targetBufferBytes} must hold multiple ~50 MB segments",
                profile.targetBufferBytes >= 150 * 1024 * 1024,
            )
            assertTrue("min=${profile.minBufferMs}", profile.minBufferMs >= 8_000)
            assertTrue("max=${profile.maxBufferMs}", profile.maxBufferMs >= 20_000)
            assertExoPlayerLoadControlInvariants(profile)
        }
    }

    @Test
    fun uhdCanUseTheFullAllocatorBudgetForTypicalSourceBitrates() {
        for (hls in listOf(false, true)) {
            val profile =
                DeviceBufferBudget.resolve(
                    maxHeapBytes = 512L * 1024L * 1024L,
                    usedHeapBytes = 95L * 1024L * 1024L,
                    availSystemBytes = 360L * 1024L * 1024L,
                    lowMemory = false,
                    hls = hls,
                    uhd = true,
                )
            assertEquals(DeviceBufferBudget.UHD_MIN_TARGET_BYTES.toInt(), profile.targetBufferBytes)
            assertTrue("UHD max=${profile.maxBufferMs}", profile.maxBufferMs >= 60_000)
            assertExoPlayerLoadControlInvariants(profile)
        }
    }

    @Test
    fun originalUhdBuildsAReserveBeforeStartingOrRecoveringOnHisense() {
        val profile = DeviceBufferBudget.resolve(
            maxHeapBytes = 512L * 1024L * 1024L,
            usedHeapBytes = 7L * 1024L * 1024L,
            availSystemBytes = 752L * 1024L * 1024L,
            lowMemory = false,
            hls = false,
            uhd = true,
        )
        assertEquals(8_000, profile.bufferForPlaybackMs)
        assertTrue(profile.bufferForPlaybackAfterRebufferMs > 8_000)
        assertExoPlayerLoadControlInvariants(profile)
    }

    @Test
    fun hisenseHeadroomExtendsOnlyTheForwardBuffer() {
        val roomy = originalUhdProfile()
        val pressured = originalUhdProfile(lowMemory = true)
        assertEquals(192 * 1024 * 1024, roomy.targetBufferBytes)
        assertEquals(75_000, roomy.maxBufferMs)
        assertEquals(160 * 1024 * 1024, pressured.targetBufferBytes)
        assertEquals(60_000, pressured.maxBufferMs)
        assertEquals(pressured.bufferForPlaybackMs, roomy.bufferForPlaybackMs)
        assertEquals(pressured.bufferForPlaybackAfterRebufferMs, roomy.bufferForPlaybackAfterRebufferMs)
        assertEquals(pressured.backBufferMs, roomy.backBufferMs)
        assertExoPlayerLoadControlInvariants(roomy)
    }

    @Test
    fun bothHeapAndSystemHeadroomMustSupportGrowingTheReserve() {
        val tightHeap = originalUhdProfile(usedHeapMiB = 190, availableSystemMiB = 2_048)
        val tightSystem = originalUhdProfile(availableSystemMiB = 420)
        val moreSystem = originalUhdProfile(availableSystemMiB = 640)
        // Older sizing is retained when either signal cannot support expansion.
        assertEquals(60_000, tightHeap.maxBufferMs)
        assertEquals(160 * 1024 * 1024, tightSystem.targetBufferBytes)
        assertEquals(60_000, tightSystem.maxBufferMs)
        assertEquals(224 * 1024 * 1024, moreSystem.targetBufferBytes)
        assertEquals(90_000, moreSystem.maxBufferMs)
    }

    @Test
    fun addedForwardBudgetRemainsBoundedOnLargeDevices() {
        val profile = originalUhdProfile(maxHeapMiB = 2_048, availableSystemMiB = 4_096)
        assertEquals(DeviceBufferBudget.MAX_TARGET_BYTES.toInt(), profile.targetBufferBytes)
        assertEquals(96_000, profile.maxBufferMs)
        assertExoPlayerLoadControlInvariants(profile)
    }

    private fun originalUhdProfile(
        maxHeapMiB: Long = 512,
        usedHeapMiB: Long = 13,
        availableSystemMiB: Long = 537,
        lowMemory: Boolean = false,
    ) = DeviceBufferBudget.resolve(
        maxHeapBytes = maxHeapMiB * 1024 * 1024,
        usedHeapBytes = usedHeapMiB * 1024 * 1024,
        availSystemBytes = availableSystemMiB * 1024 * 1024,
        lowMemory = lowMemory,
        hls = false,
        uhd = true,
    )

    @Test
    fun veryHighBitrateUhdStillHitsTheAllocatorCeilingBeforeTheTimeLimit() {
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 512L * 1024L * 1024L,
                usedHeapBytes = 95L * 1024L * 1024L,
                availSystemBytes = 360L * 1024L * 1024L,
                lowMemory = false,
                hls = false,
                uhd = true,
            )
        val highBitrateCapacity =
            DeviceBufferBudget.durationMsForBytes(profile.targetBufferBytes.toLong(), 100.0)
        assertTrue("capacity=$highBitrateCapacity max=${profile.maxBufferMs}", highBitrateCapacity < profile.maxBufferMs)
        assertExoPlayerLoadControlInvariants(profile)
    }

    @Test
    fun uhdHlsTightMemoryKeepsMinAtOrAboveAfterRebuffer() {
        // Heap already full of 4K progressive buffers — remux handoff used to crash:
        // minMs=8000 < HLS afterRebuffer=10000.
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 256L * 1024L * 1024L,
                usedHeapBytes = 220L * 1024L * 1024L,
                availSystemBytes = 120L * 1024L * 1024L,
                lowMemory = true,
                hls = true,
                uhd = true,
            )
        assertExoPlayerLoadControlInvariants(profile)
        assertTrue(profile.minBufferMs <= 28_000)
        assertTrue(
            "afterRebuffer=${profile.bufferForPlaybackAfterRebufferMs} should not exceed min",
            profile.bufferForPlaybackAfterRebufferMs <= profile.minBufferMs,
        )
    }

    @Test
    fun generousUhdHlsKeepsDesiredAfterRebuffer() {
        val profile =
            DeviceBufferBudget.resolve(
                maxHeapBytes = 768L * 1024L * 1024L,
                usedHeapBytes = 64L * 1024L * 1024L,
                availSystemBytes = 2L * 1024L * 1024L * 1024L,
                lowMemory = false,
                hls = true,
                uhd = true,
            )
        assertExoPlayerLoadControlInvariants(profile)
        assertEquals(10_000, profile.bufferForPlaybackAfterRebufferMs)
        assertEquals(5_000, profile.bufferForPlaybackMs)
    }

    private fun assertExoPlayerLoadControlInvariants(profile: DeviceBufferProfile) {
        assertTrue(
            "min=${profile.minBufferMs} max=${profile.maxBufferMs}",
            profile.minBufferMs <= profile.maxBufferMs,
        )
        assertTrue(
            "min=${profile.minBufferMs} afterRebuffer=${profile.bufferForPlaybackAfterRebufferMs}",
            profile.minBufferMs >= profile.bufferForPlaybackAfterRebufferMs,
        )
        assertTrue(
            "afterRebuffer=${profile.bufferForPlaybackAfterRebufferMs} playback=${profile.bufferForPlaybackMs}",
            profile.bufferForPlaybackAfterRebufferMs >= profile.bufferForPlaybackMs,
        )
        assertTrue(profile.transferStallAheadMs < profile.minBufferMs)
    }
}
