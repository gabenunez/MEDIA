package com.media.app

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Derive ExoPlayer buffer limits from the TV's actual memory headroom instead of
 * fixed worst-case constants.
 *
 * ExoPlayer's allocator lives on the Java heap, so we blend:
 * - free heap under [maxHeapBytes]
 * - system [availSystemBytes] (so we don't starve SurfaceFlinger / WebView)
 *
 * Time bands are then derived from the byte budget so **min stays under** what
 * that budget holds at the tier's design bitrate (otherwise Range thrash returns).
 */
data class DeviceBufferProfile(
    val minBufferMs: Int,
    val maxBufferMs: Int,
    val bufferForPlaybackMs: Int,
    val bufferForPlaybackAfterRebufferMs: Int,
    val backBufferMs: Int,
    val targetBufferBytes: Int,
    val progressiveChunkBytes: Long,
    /** Ahead threshold for the transfer-stall watchdog (must sit below the min band). */
    val transferStallAheadMs: Long,
)

object DeviceBufferBudget {
    /** Floor for normal devices while still leaving a usable hysteresis band. */
    const val MIN_TARGET_BYTES = 64L * 1024L * 1024L
    /**
     * UHD keyframe-aligned HLS segments can be ~50 MB. Keep enough allocator
     * headroom for the active segment plus at least two more before stopping
     * loads, even when the device reports transient memory pressure.
     */
    const val UHD_MIN_TARGET_BYTES = 160L * 1024L * 1024L
    /** Cap — avoid recreating the old unbounded ~512MB path. */
    const val MAX_TARGET_BYTES = 384L * 1024L * 1024L
    /** When ActivityManager reports active memory pressure, keep the ceiling tight. */
    const val LOW_MEMORY_TARGET_BYTES = 64L * 1024L * 1024L
    /** Low-RAM TV policy keeps ExoPlayer's allocator near the 15–25 MB target. */
    const val LOW_RAM_TARGET_BYTES = 24L * 1024L * 1024L

    private const val HEAP_HEADROOM_FRACTION = 0.45
    private const val SYSTEM_AVAIL_FRACTION = 0.18
    private const val UHD_MIN_FORWARD_BUFFER_MS = 60_000
    private const val UHD_MAX_FORWARD_BUFFER_MS = 96_000
    private const val UHD_GROWTH_STEP_BYTES = 16L * 1024L * 1024L
    private const val UHD_SYSTEM_RESERVE_BYTES = 256L * 1024L * 1024L

    fun resolve(
        maxHeapBytes: Long,
        usedHeapBytes: Long,
        availSystemBytes: Long,
        lowMemory: Boolean,
        hls: Boolean,
        uhd: Boolean,
        lowRamDevice: Boolean = false,
    ): DeviceBufferProfile {
        val heapHeadroom = (maxHeapBytes - usedHeapBytes).coerceAtLeast(0L)
        val fromHeap = (heapHeadroom.toDouble() * HEAP_HEADROOM_FRACTION).toLong()
        val fromSystem = (availSystemBytes.toDouble() * SYSTEM_AVAIL_FRACTION).toLong()

        var target =
            when {
                fromHeap <= 0L && fromSystem <= 0L -> MIN_TARGET_BYTES
                fromHeap <= 0L -> fromSystem
                fromSystem <= 0L -> fromHeap
                // Blend both signals — min() was so conservative that healthy
                // TVs still got a tiny forward band and an invisible scrubber.
                else -> (fromHeap + fromSystem) / 2L
            }
        target = target.coerceIn(MIN_TARGET_BYTES, MAX_TARGET_BYTES)
        if (lowRamDevice) {
            target = min(target, LOW_RAM_TARGET_BYTES)
        } else {
            if (uhd) target = max(target, UHD_MIN_TARGET_BYTES)
            if (lowMemory) {
                target = min(
                    target,
                    if (uhd) UHD_MIN_TARGET_BYTES else LOW_MEMORY_TARGET_BYTES,
                )
            }
        }

        return if (uhd) {
            val directHeadroom =
                if (!hls && !lowMemory && !lowRamDevice) {
                    directUhdHeadroom(fromHeap, availSystemBytes)
                } else {
                    0L
                }
            resolveUhd(target, hls, directHeadroom)
        } else {
            resolveHd(target, hls)
        }
    }

    /**
     * The base policy blends heap and system memory. For direct UHD, use a
     * larger forward buffer only when both measurements can support it.
     * Leave at least 62.5% of available system memory, and at least 256 MiB,
     * outside this larger playback budget for the rest of the TV.
     */
    private fun directUhdHeadroom(heapBudget: Long, availableSystem: Long): Long {
        if (heapBudget <= 0 || availableSystem <= UHD_SYSTEM_RESERVE_BYTES) return 0L
        val headroom = minOf(
            heapBudget,
            availableSystem / 8L * 3L,
            availableSystem - UHD_SYSTEM_RESERVE_BYTES,
            MAX_TARGET_BYTES,
        )
        return headroom / UHD_GROWTH_STEP_BYTES * UHD_GROWTH_STEP_BYTES
    }

    /** Milliseconds of media [bytes] holds at [megabitsPerSecond]. */
    fun durationMsForBytes(bytes: Long, megabitsPerSecond: Double): Int {
        if (bytes <= 0L || megabitsPerSecond <= 0.0) return 0
        val bytesPerSecond = megabitsPerSecond * 1_000_000.0 / 8.0
        return ((bytes.toDouble() / bytesPerSecond) * 1000.0).roundToInt().coerceAtLeast(0)
    }

    private fun resolveUhd(base: Long, hls: Boolean, directHeadroom: Long): DeviceBufferProfile {
        val target = maxOf(base, directHeadroom)
        // The extra memory is for forward loading. Keep the same startup,
        // recovery, and retained back buffer as the base profile.
        val capacityAt100Ms = durationMsForBytes(base, 100.0)
        val minFloorMs = if (base >= UHD_MIN_TARGET_BYTES) 8_000 else 1_000
        val minMs =
            (capacityAt100Ms * 0.55)
                .roundToInt()
                .coerceIn(minFloorMs, 28_000)
                .coerceAtMost(max(minFloorMs, capacityAt100Ms - 4_000))
        val maxFromBudget = durationMsForBytes(target, 55.0)
        // Another 32 MiB of proven headroom leaves room for up to 15
        // more seconds at common bitrates. High bitrates hit the byte cap first.
        val extraHeadroom = (directHeadroom - UHD_MIN_TARGET_BYTES).coerceAtLeast(0L)
        val forwardTimeMs = UHD_MIN_FORWARD_BUFFER_MS +
            (extraHeadroom * 15_000L / (2 * UHD_GROWTH_STEP_BYTES)).toInt()
        val maxMs =
            // The 55 Mbps estimate is a time guard for high-bitrate sources.
            // Do not let it stop low-bitrate UHD before the real byte ceiling
            // is reached; TimeBandLoadControl still stops at targetBufferBytes.
            maxOf(minMs + 12_000, maxFromBudget, forwardTimeMs)
                .coerceIn(minMs + 8_000, UHD_MAX_FORWARD_BUFFER_MS)
        val backMs =
            (minMs * 0.45)
                .roundToInt()
                .coerceIn(1_000, min(16_000, minMs))
        val chunk =
            when {
                // Larger ranges reduce connection/reopen gaps without increasing the
                // allocator ceiling. UHD has enough runway for these larger reads.
                target >= 320L * 1024L * 1024L -> 32L * 1024L * 1024L
                target >= 240L * 1024L * 1024L -> 24L * 1024L * 1024L
                else -> 16L * 1024L * 1024L
            }
        val stallAhead =
            min(8_000L, (minMs * 0.55).roundToInt().toLong())
                .coerceIn(500L, max(500L, (minMs - 500).toLong()))
        val gates = playbackGates(minMs, hls, uhd = true)

        return if (hls) {
            DeviceBufferProfile(
                minBufferMs = minMs,
                maxBufferMs = maxMs,
                bufferForPlaybackMs = gates.playbackMs,
                bufferForPlaybackAfterRebufferMs = gates.afterRebufferMs,
                backBufferMs = max(backMs, min(10_000, minMs)),
                targetBufferBytes = target.toInt(),
                progressiveChunkBytes = 0L,
                transferStallAheadMs = stallAhead,
            )
        } else {
            DeviceBufferProfile(
                minBufferMs = minMs,
                maxBufferMs = maxMs,
                bufferForPlaybackMs = gates.playbackMs,
                bufferForPlaybackAfterRebufferMs = gates.afterRebufferMs,
                backBufferMs = backMs,
                targetBufferBytes = target.toInt(),
                progressiveChunkBytes = chunk,
                transferStallAheadMs = stallAhead,
            )
        }
    }

    private fun resolveHd(target: Long, hls: Boolean): DeviceBufferProfile {
        // High 1080p design bitrate — keeps the old deep ~minute band when memory allows.
        val capacityAt25Ms = durationMsForBytes(target, 25.0)
        val minMs =
            (capacityAt25Ms * 0.72)
                .roundToInt()
                .coerceIn(1_000, 120_000)
                .coerceAtMost(max(1_000, capacityAt25Ms - 1_500))
        val maxFromBudget = durationMsForBytes(target, 10.0)
        val maxMs =
            max(minMs + 8_000, maxFromBudget)
                .coerceIn(minMs + 6_000, 180_000)
        val backMs =
            if (hls) {
                (minMs * 0.55)
                    .roundToInt()
                    .coerceIn(1_000, min(90_000, minMs))
            } else {
                (minMs * 0.30)
                    .roundToInt()
                    .coerceIn(1_000, min(45_000, minMs))
            }
        val chunk =
            when {
                target >= 320L * 1024L * 1024L -> 8L * 1024L * 1024L
                target >= 240L * 1024L * 1024L -> 6L * 1024L * 1024L
                else -> 4L * 1024L * 1024L
            }
        // Was 60s against ~110s min — keep ~55% of min so healthy HD isn't "always draining".
        val stallAhead =
            min(60_000L, (minMs * 0.55).roundToInt().toLong())
                .coerceIn(500L, max(500L, (minMs - 500).toLong()))
        val gates = playbackGates(minMs, hls)

        return if (hls) {
            DeviceBufferProfile(
                minBufferMs = minMs,
                maxBufferMs = maxMs,
                bufferForPlaybackMs = gates.playbackMs,
                bufferForPlaybackAfterRebufferMs = gates.afterRebufferMs,
                backBufferMs = backMs,
                targetBufferBytes = target.toInt(),
                progressiveChunkBytes = 0L,
                transferStallAheadMs = stallAhead,
            )
        } else {
            DeviceBufferProfile(
                minBufferMs = minMs,
                maxBufferMs = maxMs,
                bufferForPlaybackMs = gates.playbackMs,
                bufferForPlaybackAfterRebufferMs = gates.afterRebufferMs,
                backBufferMs = backMs,
                targetBufferBytes = target.toInt(),
                progressiveChunkBytes = chunk,
                transferStallAheadMs = stallAhead,
            )
        }
    }

    /**
     * DefaultLoadControl requires minBufferMs >= bufferForPlaybackAfterRebufferMs
     * >= bufferForPlaybackMs. Tight UHD budgets can put min at 8s while HLS
     * after-rebuffer was hardcoded to 10s — that crashed mid-play on remux handoff.
     * Lower the start gates rather than raising min (min must stay under the
     * byte ceiling at 4K bitrate).
     */
    internal fun playbackGates(minBufferMs: Int, hls: Boolean, uhd: Boolean = false): PlaybackGates {
        val desiredAfter = if (hls || uhd) 10_000 else 5_000
        val desiredStart = when {
            hls -> 5_000
            // Original-quality UHD can briefly consume samples faster than
            // the connection delivers them. Build a reserve before playing.
            uhd -> 8_000
            else -> 2_500
        }
        val afterRebuffer = desiredAfter.coerceIn(1_000, minBufferMs)
        val playback = desiredStart.coerceIn(500, afterRebuffer)
        return PlaybackGates(playbackMs = playback, afterRebufferMs = afterRebuffer)
    }

    data class PlaybackGates(
        val playbackMs: Int,
        val afterRebufferMs: Int,
    )
}
