package com.media.app

import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.content.Context
import android.util.AttributeSet
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.core.view.doOnLayout

/** Official MEDIA! wordmark, signal rings, and a subtly animated exclamation mark. */
class SplashHeroView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : FrameLayout(context, attrs) {
    private var bangAnimator: AnimatorSet? = null
    private val ringAnimators = mutableListOf<AnimatorSet>()

    init {
        clipChildren = false
        clipToPadding = false
        inflate(context, R.layout.splash_hero_content, this)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        startAnimations()
    }

    override fun onDetachedFromWindow() {
        stopAnimations()
        super.onDetachedFromWindow()
    }

    private fun startAnimations() {
        stopAnimations()

        val bang = findViewById<ImageView>(R.id.splashTitleBang)
        val ring1 = findViewById<View>(R.id.splashRing1)
        val ring2 = findViewById<View>(R.id.splashRing2)
        val ring3 = findViewById<View>(R.id.splashRing3)

        // The canonical wordmark's exclamation mark is centered at (777.52, 177.21)
        // in the 860 × 232 viewBox. Rotate around that point so MEDIA stays fixed.
        bang.doOnLayout {
            bang.pivotX = bang.width * (777.52f / 860f)
            bang.pivotY = bang.height * (177.21f / 232f)
        }

        val translateY =
            ObjectAnimator.ofFloat(bang, TRANSLATION_Y, 0f, -dp(6f), 0f).apply {
                duration = 4000L
                repeatCount = ObjectAnimator.INFINITE
                repeatMode = ObjectAnimator.REVERSE
                interpolator = AccelerateDecelerateInterpolator()
            }
        val rotate =
            ObjectAnimator.ofFloat(bang, ROTATION, 0f, -6f, 0f).apply {
                duration = 4000L
                repeatCount = ObjectAnimator.INFINITE
                repeatMode = ObjectAnimator.REVERSE
                interpolator = AccelerateDecelerateInterpolator()
            }
        bangAnimator =
            AnimatorSet().apply {
                playTogether(translateY, rotate)
                start()
            }

        startRingPulse(ring1, 0L)
        startRingPulse(ring2, 1800L)
        startRingPulse(ring3, 3600L)
    }

    private fun startRingPulse(view: View, startDelay: Long) {
        val scaleX = ObjectAnimator.ofFloat(view, SCALE_X, 0.55f, 1.35f).apply {
            repeatCount = ObjectAnimator.INFINITE
        }
        val scaleY = ObjectAnimator.ofFloat(view, SCALE_Y, 0.55f, 1.35f).apply {
            repeatCount = ObjectAnimator.INFINITE
        }
        val alpha = ObjectAnimator.ofFloat(view, ALPHA, 0.65f, 0f).apply {
            repeatCount = ObjectAnimator.INFINITE
        }
        val animator = AnimatorSet().apply {
            playTogether(scaleX, scaleY, alpha)
            duration = 5500L
            this.startDelay = startDelay
            interpolator = LinearInterpolator()
        }
        animator.start()
        ringAnimators += animator
    }

    private fun stopAnimations() {
        bangAnimator?.cancel()
        bangAnimator = null
        ringAnimators.forEach { it.cancel() }
        ringAnimators.clear()
    }

    private fun dp(value: Float): Float = value * resources.displayMetrics.density
}
