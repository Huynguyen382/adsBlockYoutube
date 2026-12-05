package com.ytpremium.shield

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

class ShieldPreferences(context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    var bgPlayEnabled: Boolean
        get() = prefs.getBoolean(KEY_BG_PLAY, true)
        set(value) = prefs.edit().putBoolean(KEY_BG_PLAY, value).apply()

    var autoplayEnabled: Boolean
        get() = prefs.getBoolean(KEY_AUTOPLAY, true)
        set(value) = prefs.edit().putBoolean(KEY_AUTOPLAY, value).apply()

    var playbackSpeed: Float
        get() = clampSpeed(prefs.getFloat(KEY_SPEED, 1.0f))
        set(value) = prefs.edit().putFloat(KEY_SPEED, clampSpeed(value)).apply()

    var logoText: String
        get() = sanitizeLogoText(prefs.getString(KEY_LOGO_TEXT, DEFAULT_LOGO_TEXT))
        set(value) = prefs.edit().putString(KEY_LOGO_TEXT, sanitizeLogoText(value)).apply()

    var preferredQualityHeight: Int
        get() = prefs.getInt(KEY_QUALITY_HEIGHT, 720)
        set(value) = prefs.edit().putInt(KEY_QUALITY_HEIGHT, value).apply()

    var googleCookie: String
        get() = prefs.getString(KEY_GOOGLE_COOKIE, "").orEmpty()
        set(value) = prefs.edit().putString(KEY_GOOGLE_COOKIE, value).apply()

    val isSignedIn: Boolean
        get() = extractSapisid(googleCookie) != null

    fun clearGoogleSession() {
        prefs.edit().remove(KEY_GOOGLE_COOKIE).apply()
    }

    fun recordLocalHistory(item: VideoItem) {
        val current = getLocalHistory().filterNot { it.videoId == item.videoId }.toMutableList()
        current.add(0, item)
        val trimmed = current.take(40)
        val arr = JSONArray()
        for (v in trimmed) {
            arr.put(
                JSONObject().apply {
                    put("id", v.videoId)
                    put("title", v.title)
                    put("channel", v.channelName)
                    put("thumb", v.thumbnailUrl)
                    put("duration", v.durationText)
                    put("views", v.metaText)
                }
            )
        }
        prefs.edit().putString(KEY_LOCAL_HISTORY, arr.toString()).apply()
    }

    fun getLocalHistory(): List<VideoItem> {
        val raw = prefs.getString(KEY_LOCAL_HISTORY, null) ?: return emptyList()
        val out = mutableListOf<VideoItem>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (id.isNotBlank()) {
                    out.add(
                        VideoItem(
                            videoId = id,
                            title = o.optString("title"),
                            channelName = o.optString("channel"),
                            thumbnailUrl = o.optString("thumb"),
                            durationText = o.optString("duration"),
                            metaText = o.optString("views")
                        )
                    )
                }
            }
        } catch (_: Exception) {
        }
        return out
    }

    fun recordSearchQuery(query: String) {
        val clean = query.trim()
        if (clean.isEmpty()) return
        val list = getRecentSearches().filterNot { it.equals(clean, ignoreCase = true) }.toMutableList()
        list.add(0, clean)
        val arr = JSONArray()
        list.take(12).forEach { arr.put(it) }
        prefs.edit().putString(KEY_RECENT_SEARCHES, arr.toString()).apply()
    }

    fun removeSearchQuery(query: String) {
        val list = getRecentSearches().filterNot { it.equals(query, ignoreCase = true) }
        val arr = JSONArray()
        list.forEach { arr.put(it) }
        prefs.edit().putString(KEY_RECENT_SEARCHES, arr.toString()).apply()
    }

    fun getRecentSearches(): List<String> {
        val raw = prefs.getString(KEY_RECENT_SEARCHES, null) ?: return emptyList()
        val out = mutableListOf<String>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val s = arr.optString(i).trim()
                if (s.isNotEmpty()) out.add(s)
            }
        } catch (_: Exception) {
        }
        return out
    }

    companion object {
        private const val PREFS_NAME = "yt_native_shield_prefs"
        private const val KEY_BG_PLAY = "bg_play_enabled"
        private const val KEY_AUTOPLAY = "autoplay_enabled"
        private const val KEY_SPEED = "playback_speed"
        private const val KEY_LOGO_TEXT = "logo_text"
        private const val KEY_QUALITY_HEIGHT = "quality_height"
        private const val KEY_GOOGLE_COOKIE = "google_yt_cookie"
        private const val KEY_LOCAL_HISTORY = "local_watch_history"
        private const val KEY_RECENT_SEARCHES = "recent_search_queries"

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

        fun parseCookies(cookieHeader: String?): Map<String, String> {
            if (cookieHeader.isNullOrBlank()) return emptyMap()
            val map = linkedMapOf<String, String>()
            for (part in cookieHeader.split(";")) {
                val idx = part.indexOf('=')
                if (idx <= 0) continue
                val key = part.substring(0, idx).trim()
                val value = part.substring(idx + 1).trim()
                if (key.isNotEmpty() && value.isNotEmpty()) {
                    map[key] = value
                }
            }
            return map
        }

        fun extractSapisid(cookieHeader: String?): String? {
            val map = parseCookies(cookieHeader)
            return map["SAPISID"] ?: map["__Secure-3PAPISID"] ?: map["__Secure-1PAPISID"]
        }

        fun hasCompleteAuthSession(cookieHeader: String?): Boolean {
            val map = parseCookies(cookieHeader)
            val hasApiSid = map.containsKey("SAPISID") ||
                map.containsKey("__Secure-3PAPISID") ||
                map.containsKey("__Secure-1PAPISID")
            val hasLogin = map.containsKey("LOGIN_INFO") ||
                map.containsKey("SID") ||
                map.containsKey("__Secure-1PSID") ||
                map.containsKey("__Secure-3PSID")
            return hasApiSid && hasLogin
        }
    }
}
