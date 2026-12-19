package com.media.app

import android.app.Activity
import android.os.Build
import android.view.Display
import androidx.annotation.RequiresApi
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Switches the TV's display refresh rate to match the content frame rate so
 * 23.976/24/25 fps video isn't force-fit onto a 60 Hz panel.
 *
 * Stay at the current resolution. Prefer integer multiples of the actual
 * rate (23.976 → 23.976/47.952/119.88), then the nearest NTSC equivalent.
 */
class DisplayFrameRateMatcher(private val activity: Activity) {
    private var originalPreference: Int? = null

    fun applyForContentFrameRate(frameRate: Float) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        if (!frameRate.isFinite() || frameRate <= 0f) {
            reset()
            return
        }

        val display = resolveDisplay() ?: return
        val current = display.mode ?: return
        val modes = display.supportedModes ?: return

        val best =
            pickBestMode(
                contentFps = frameRate,
                currentWidth = current.physicalWidth,
                currentHeight = current.physicalHeight,
                currentRefresh = current.refreshRate,
                modes =
                    modes.map {
                        ModeInfo(it.modeId, it.physicalWidth, it.physicalHeight, it.refreshRate)
                    },
            )

        PlaybackDiag.event(
            "DISPLAY_RATE",
            "fps" to frameRate,
            "currentHz" to current.refreshRate,
            "requestedHz" to best?.refreshRate,
        )
        if (best == null && cadence(frameRate, current.refreshRate) == NO_MATCH) {
            // A new format may not be compatible with the previous request.
            reset()
            return
        }
        val target = best?.modeId ?: current.modeId
        if (target == current.modeId && originalPreference == null) return
        // Restore the window's preference (often 0 = automatic), not a
        // permanent pin to whichever mode happened to be active on entry.
        if (originalPreference == null) originalPreference = activity.window.attributes.preferredDisplayModeId
        setPreferredModeId(target)
    }

    fun reset() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val restore = originalPreference ?: return
        originalPreference = null
        setPreferredModeId(restore)
    }

    @Suppress("DEPRECATION")
    private fun resolveDisplay(): Display? {
        // activity.display is API 30+; fall back to the WindowManager default
        // display on API 23–29 (preferredDisplayModeId is supported from 23).
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.display
        } else {
            activity.windowManager.defaultDisplay
        }
    }

    @RequiresApi(Build.VERSION_CODES.M)
    private fun setPreferredModeId(modeId: Int) {
        activity.runOnUiThread {
            val params = activity.window.attributes
            if (params.preferredDisplayModeId == modeId) return@runOnUiThread
            params.preferredDisplayModeId = modeId
            activity.window.attributes = params
        }
    }

    data class ModeInfo(
        val modeId: Int,
        val width: Int,
        val height: Int,
        val refreshRate: Float,
    )

    companion object {
        private const val NO_MATCH = 0
        private const val NEAR = 1
        private const val EXACT = 2

        // Compare relative errors so 24 vs 23.976 and 120 vs 119.88 get
        // the same rank. Allow small metadata rounding, but distinguish
        // 1000/1001 rates from integer rates even at 1x.
        private fun cadence(fps: Float, hz: Float): Int {
            if (!fps.isFinite() || fps <= 0f || !hz.isFinite() || hz <= 0f) return NO_MATCH
            val multiple = (hz / fps).roundToInt()
            if (multiple < 1) return NO_MATCH
            val error = abs(hz - fps * multiple) / hz
            return when {
                error <= 0.0001f -> EXACT
                error <= 0.0012f -> NEAR
                else -> NO_MATCH
            }
        }

        /** Only switch for a better cadence. Keep equivalent modes to avoid blackouts. */
        fun pickBestMode(
            contentFps: Float,
            currentWidth: Int,
            currentHeight: Int,
            currentRefresh: Float,
            modes: List<ModeInfo>,
        ): ModeInfo? {
            val current = cadence(contentFps, currentRefresh)
            if (current == EXACT) return null
            return modes
                .filter { it.width == currentWidth && it.height == currentHeight }
                .filter { cadence(contentFps, it.refreshRate) > current }
                .minWithOrNull(
                    compareByDescending<ModeInfo> { cadence(contentFps, it.refreshRate) }
                        .thenBy { it.refreshRate },
                )
        }
    }
}
