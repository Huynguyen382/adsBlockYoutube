package com.ytpremium.shield

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.widget.FrameLayout
import kotlin.math.abs

/**
 * Custom player container implementing official YouTube Mobile touch gestures:
 * - Portrait Swipe Down -> interactive drag to Miniplayer (Home screen revealed underneath)
 * - Portrait Swipe Up -> enter Fullscreen
 * - Fullscreen Center Swipe Down -> exit Fullscreen
 * - Fullscreen Left-Edge Vertical Drag -> Screen Brightness
 * - Fullscreen Right-Edge Vertical Drag -> Media Volume
 * - Double-Tap Left / Right -> Seek -10s / +10s (accumulates on rapid taps)
 * - Long-Press Hold anywhere -> Instant 2x (or 4x) playback boost until finger release
 */
class PlayerGestureFrameLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : FrameLayout(context, attrs, defStyleAttr) {

    enum class TapZone { LEFT, CENTER, RIGHT }

    private enum class DragMode {
        NONE,
        MINIMIZE_DOWN,
        FULLSCREEN_UP,
        EXIT_FULLSCREEN_DOWN,
        BRIGHTNESS,
        VOLUME
    }

    interface GestureCallbacks {
        fun isFullscreen(): Boolean
        fun isInPip(): Boolean
        fun isScreenLocked(): Boolean
        fun isControllerVisible(): Boolean
        fun onLockedScreenTap()
        fun onDoubleTapSeek(deltaMs: Long, isForward: Boolean)
        fun onHoldSpeedStart()
        fun onHoldSpeedEnd()
        fun onMinimizeDragStart()
        fun onMinimizeDragMove(dyPx: Float, progress: Float)
        fun onMinimizeDragEnd(shouldMinimize: Boolean)
        fun onSwipeUpToFullscreen()
        fun onSwipeDownExitFullscreen()
        fun onBrightnessDrag(deltaFraction: Float)
        fun onVolumeDrag(deltaFraction: Float)
        fun onLevelDragEnd()
    }

    var callbacks: GestureCallbacks? = null

    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
    private val density = resources.displayMetrics.density
    private val topControlExcludePx = 56f * density
    private val bottomBarExcludePx = 58f * density

    private val handler = Handler(Looper.getMainLooper())
    private var velocityTracker: VelocityTracker? = null

    private var downX = 0f
    private var downY = 0f
    private var lastY = 0f
    private var downTime = 0L
    private var excludedTouch = false
    private var dragMode = DragMode.NONE
    private var holdBoostActive = false

    // Double-tap tracking
    private var lastTapTime = 0L
    private var lastTapZone: TapZone? = null
    private var pendingHoldRunnable: Runnable? = null

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        val cb = callbacks ?: return false
        if (cb.isInPip()) return false

        if (cb.isScreenLocked()) {
            // Let unlock overlay buttons work, but block all player gestures
            if (ev.actionMasked == MotionEvent.ACTION_UP) {
                cb.onLockedScreenTap()
            }
            return false
        }

        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                resetGestureState()
                downX = ev.x
                downY = ev.y
                lastY = ev.y
                downTime = ev.eventTime
                velocityTracker = VelocityTracker.obtain().apply { addMovement(ev) }

                // Do not intercept touches on top bar buttons or bottom seekbar when controller is visible
                val ctrlVisible = cb.isControllerVisible()
                excludedTouch = (ctrlVisible && (downY < topControlExcludePx || downY > height - bottomBarExcludePx))
                if (!excludedTouch) {
                    scheduleHoldBoost()
                }
                return false
            }

            MotionEvent.ACTION_MOVE -> {
                if (excludedTouch) return false
                velocityTracker?.addMovement(ev)
                val dx = ev.x - downX
                val dy = ev.y - downY

                if (holdBoostActive) return true

                if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
                    cancelHoldBoost()
                }

                if (abs(dy) > touchSlop && abs(dy) > abs(dx) * 1.2f) {
                    dragMode = resolveDragMode(cb.isFullscreen(), downX, width, dy)
                    if (dragMode != DragMode.NONE) {
                        parent?.requestDisallowInterceptTouchEvent(true)
                        if (dragMode == DragMode.MINIMIZE_DOWN) {
                            cb.onMinimizeDragStart()
                        }
                        lastY = ev.y
                        return true
                    }
                }
                return false
            }

            MotionEvent.ACTION_UP -> {
                cancelHoldBoost()
                if (holdBoostActive) {
                    holdBoostActive = false
                    cb.onHoldSpeedEnd()
                    recycleVelocity()
                    return true
                }

                if (!excludedTouch && dragMode == DragMode.NONE) {
                    val moved = abs(ev.x - downX) > touchSlop || abs(ev.y - downY) > touchSlop
                    val duration = ev.eventTime - downTime
                    if (!moved && duration < 260L) {
                        val zone = classifyTapZone(ev.x, width)
                        val now = ev.eventTime
                        if (zone != TapZone.CENTER && zone == lastTapZone && (now - lastTapTime) <= DOUBLE_TAP_WINDOW_MS) {
                            lastTapTime = now
                            cb.onDoubleTapSeek(
                                deltaMs = if (zone == TapZone.RIGHT) SEEK_STEP_MS else -SEEK_STEP_MS,
                                isForward = zone == TapZone.RIGHT
                            )
                            recycleVelocity()
                            return true
                        } else {
                            lastTapTime = now
                            lastTapZone = zone
                        }
                    }
                }
                recycleVelocity()
                return false
            }

            MotionEvent.ACTION_CANCEL -> {
                cancelHoldBoost()
                if (holdBoostActive) {
                    holdBoostActive = false
                    cb.onHoldSpeedEnd()
                }
                recycleVelocity()
                return false
            }
        }
        return false
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val cb = callbacks ?: return super.onTouchEvent(event)
        if (cb.isInPip()) return false

        velocityTracker?.addMovement(event)

        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> {
                if (holdBoostActive) return true
                val dyTotal = event.y - downY
                val dyStep = event.y - lastY
                lastY = event.y

                when (dragMode) {
                    DragMode.MINIMIZE_DOWN -> {
                        val clampedDy = dyTotal.coerceAtLeast(0f)
                        val progress = computeMinimizeProgress(clampedDy, density)
                        cb.onMinimizeDragMove(clampedDy, progress)
                    }

                    DragMode.BRIGHTNESS -> {
                        val delta = -dyStep / (height.coerceAtLeast(1) * 0.75f)
                        cb.onBrightnessDrag(delta)
                    }

                    DragMode.VOLUME -> {
                        val delta = -dyStep / (height.coerceAtLeast(1) * 0.75f)
                        cb.onVolumeDrag(delta)
                    }

                    DragMode.FULLSCREEN_UP, DragMode.EXIT_FULLSCREEN_DOWN -> {
                        // Handled cleanly on release
                    }

                    DragMode.NONE -> Unit
                }
                return true
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                cancelHoldBoost()
                if (holdBoostActive) {
                    holdBoostActive = false
                    cb.onHoldSpeedEnd()
                    recycleVelocity()
                    return true
                }

                velocityTracker?.computeCurrentVelocity(1000)
                val yVelocity = velocityTracker?.yVelocity ?: 0f
                val dyTotal = event.y - downY
                val isCancel = event.actionMasked == MotionEvent.ACTION_CANCEL

                when (dragMode) {
                    DragMode.MINIMIZE_DOWN -> {
                        val commit = !isCancel && shouldCommitMinimize(dyTotal, yVelocity, density)
                        cb.onMinimizeDragEnd(commit)
                    }

                    DragMode.FULLSCREEN_UP -> {
                        if (!isCancel && shouldEnterFullscreenOnSwipeUp(dyTotal, yVelocity, density)) {
                            cb.onSwipeUpToFullscreen()
                        }
                    }

                    DragMode.EXIT_FULLSCREEN_DOWN -> {
                        if (!isCancel && shouldCommitMinimize(dyTotal, yVelocity, density)) {
                            cb.onSwipeDownExitFullscreen()
                        }
                    }

                    DragMode.BRIGHTNESS, DragMode.VOLUME -> {
                        cb.onLevelDragEnd()
                    }

                    DragMode.NONE -> Unit
                }

                dragMode = DragMode.NONE
                recycleVelocity()
                return true
            }
        }
        return super.onTouchEvent(event)
    }

    private fun scheduleHoldBoost() {
        cancelHoldBoost()
        val r = Runnable {
            if (dragMode == DragMode.NONE && !excludedTouch) {
                holdBoostActive = true
                parent?.requestDisallowInterceptTouchEvent(true)
                callbacks?.onHoldSpeedStart()
            }
        }
        pendingHoldRunnable = r
        handler.postDelayed(r, HOLD_BOOST_DELAY_MS)
    }

    private fun cancelHoldBoost() {
        pendingHoldRunnable?.let { handler.removeCallbacks(it) }
        pendingHoldRunnable = null
    }

    private fun resetGestureState() {
        cancelHoldBoost()
        dragMode = DragMode.NONE
        holdBoostActive = false
        recycleVelocity()
    }

    private fun recycleVelocity() {
        velocityTracker?.recycle()
        velocityTracker = null
    }

    private fun resolveDragMode(isFullscreen: Boolean, startX: Float, viewWidth: Int, dy: Float): DragMode {
        if (!isFullscreen) {
            return if (dy > 0f) DragMode.MINIMIZE_DOWN else DragMode.FULLSCREEN_UP
        }
        val ratio = if (viewWidth > 0) startX / viewWidth.toFloat() else 0.5f
        return when {
            ratio < 0.25f -> DragMode.BRIGHTNESS
            ratio > 0.75f -> DragMode.VOLUME
            dy > 0f -> DragMode.EXIT_FULLSCREEN_DOWN
            else -> DragMode.NONE
        }
    }

    companion object {
        const val SEEK_STEP_MS = 10_000L
        private const val DOUBLE_TAP_WINDOW_MS = 550L
        private const val HOLD_BOOST_DELAY_MS = 380L

        fun classifyTapZone(x: Float, width: Int): TapZone {
            if (width <= 0) return TapZone.CENTER
            val ratio = x / width.toFloat()
            return when {
                ratio < 0.36f -> TapZone.LEFT
                ratio > 0.64f -> TapZone.RIGHT
                else -> TapZone.CENTER
            }
        }

        fun computeMinimizeProgress(dyPx: Float, density: Float): Float {
            val maxDragPx = (240f * density).coerceAtLeast(1f)
            return (dyPx / maxDragPx).coerceIn(0f, 1f)
        }

        fun shouldCommitMinimize(dyPx: Float, velocityYPxPerSec: Float, density: Float): Boolean {
            val distanceThreshold = 95f * density
            val velocityThreshold = 750f * density
            return dyPx >= distanceThreshold || (dyPx > 32f * density && velocityYPxPerSec >= velocityThreshold)
        }

        fun shouldEnterFullscreenOnSwipeUp(dyPx: Float, velocityYPxPerSec: Float, density: Float): Boolean {
            val distanceThreshold = -65f * density
            val velocityThreshold = -700f * density
            return dyPx <= distanceThreshold || (dyPx < -24f * density && velocityYPxPerSec <= velocityThreshold)
        }

        fun computeHoldBoostSpeed(currentSpeed: Float): Float {
            val clean = ShieldPreferences.clampSpeed(currentSpeed)
            return if (clean < 2.0f) 2.0f else ShieldPreferences.clampSpeed((clean * 1.5f).coerceAtMost(4.0f))
        }

        fun applyVerticalLevelDelta(currentFraction: Float, deltaFraction: Float): Float {
            return (currentFraction + deltaFraction).coerceIn(0f, 1f)
        }
    }
}
