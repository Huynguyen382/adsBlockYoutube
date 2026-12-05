package com.ytpremium.shield

import android.content.Context
import android.content.SharedPreferences
import kotlin.math.roundToInt

class ShieldPreferences(context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    var adblockEnabled: Boolean
        get() = prefs.getBoolean(KEY_ADBLOCK, true)
        set(value) = prefs.edit().putBoolean(KEY_ADBLOCK, value).apply()

    var bgPlayEnabled: Boolean
        get() = prefs.getBoolean(KEY_BG_PLAY, true)
        set(value) = prefs.edit().putBoolean(KEY_BG_PLAY, value).apply()

    var playbackSpeed: Float
        get() = clampSpeed(prefs.getFloat(KEY_SPEED, 1.0f))
        set(value) = prefs.edit().putFloat(KEY_SPEED, clampSpeed(value)).apply()

    var logoEnabled: Boolean
        get() = prefs.getBoolean(KEY_LOGO_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_LOGO_ENABLED, value).apply()

    var logoText: String
        get() = sanitizeLogoText(prefs.getString(KEY_LOGO_TEXT, DEFAULT_LOGO_TEXT))
        set(value) = prefs.edit().putString(KEY_LOGO_TEXT, sanitizeLogoText(value)).apply()

    var blockedCount: Long
        get() = prefs.getLong(KEY_BLOCKED_COUNT, 0L)
        set(value) = prefs.edit().putLong(KEY_BLOCKED_COUNT, value.coerceAtLeast(0L)).apply()

    fun incrementBlocked(delta: Int): Long {
        val next = blockedCount + delta.coerceAtLeast(1)
        blockedCount = next
        return next
    }

    companion object {
        private const val PREFS_NAME = "yt_premium_shield_prefs"
        private const val KEY_ADBLOCK = "adblock_enabled"
        private const val KEY_BG_PLAY = "bg_play_enabled"
        private const val KEY_SPEED = "playback_speed"
        private const val KEY_LOGO_ENABLED = "logo_enabled"
        private const val KEY_LOGO_TEXT = "logo_text"
        private const val KEY_BLOCKED_COUNT = "blocked_count"

        const val MIN_SPEED = 0.25f
        const val MAX_SPEED = 4.0f
        const val SPEED_STEP = 0.25f
        const val DEFAULT_LOGO_TEXT = "Premium"
        private const val MAX_LOGO_LENGTH = 24

        fun clampSpeed(value: Float): Float {
            if (!value.isFinite()) return 1.0f
            val clamped = value.coerceIn(MIN_SPEED, MAX_SPEED)
            return (clamped * 100f).roundToInt() / 100f
        }

        fun formatSpeed(value: Float): String {
            val clean = clampSpeed(value)
            return if (clean == clean.toInt().toFloat()) {
                "${clean.toInt()}x"
            } else {
                val formatted = String.format(java.util.Locale.US, "%.2f", clean)
                    .trimEnd('0')
                    .trimEnd('.')
                "${formatted}x"
            }
        }

        fun sanitizeLogoText(raw: String?): String {
            val trimmed = raw?.trim().orEmpty()
            return if (trimmed.isEmpty()) DEFAULT_LOGO_TEXT else trimmed.take(MAX_LOGO_LENGTH)
        }
    }
}
