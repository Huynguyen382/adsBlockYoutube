package com.ytpremium.shield

import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.util.Locale

/**
 * Native network-layer ad blocker mirroring the extension's Brave/uAssets DNR rules.
 * Runs inside WebViewClient.shouldInterceptRequest with zero JS overhead.
 */
object AdBlockInterceptor {

    private val BLOCKED_AD_DOMAINS = listOf(
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "adservice.google.com",
        "pagead2.googlesyndication.com",
        "tpc.googlesyndication.com",
        "s0.2mdn.net",
        "googletagmanager.com",
        "google-analytics.com"
    )

    private val BLOCKED_YOUTUBE_PATHS = listOf(
        "/api/stats/ads",
        "/pagead/",
        "/ptracking",
        "/get_midroll_info",
        "/youtubei/v1/player/ad_break",
        "/pcs/activeview"
    )

    private val BLOCKED_GOOGLE_PATHS = listOf(
        "/pagead/",
        "/ads/"
    )

    fun shouldBlockUrl(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val uri = try {
            Uri.parse(rawUrl)
        } catch (_: Exception) {
            return false
        }
        return shouldBlock(
            host = uri.host?.lowercase(Locale.US).orEmpty(),
            path = uri.path?.lowercase(Locale.US).orEmpty(),
            query = uri.encodedQuery?.lowercase(Locale.US).orEmpty()
        )
    }

    internal fun shouldBlock(host: String, path: String, query: String): Boolean {
        if (host.isEmpty()) return false

        // 1. Third-party ad & analytics networks
        for (domain in BLOCKED_AD_DOMAINS) {
            if (host == domain || host.endsWith(".$domain")) {
                return true
            }
        }

        // 2. YouTube-specific ad & telemetry endpoints (never block watchtime, playback, player, or base.js)
        if (host == "youtube.com" || host.endsWith(".youtube.com") || host.endsWith(".youtube-nocookie.com")) {
            for (blockedPath in BLOCKED_YOUTUBE_PATHS) {
                if (path.startsWith(blockedPath)) return true
            }
            if (path.startsWith("/api/stats/qoe") && query.contains("adformat=")) {
                return true
            }
            if (path.startsWith("/get_video_info") && query.contains("ad")) {
                return true
            }
            return false
        }

        // 3. GoogleVideo ad initplayback endpoints (matches uAssets TV/mobile ad initplayback)
        if (host == "googlevideo.com" || host.endsWith(".googlevideo.com")) {
            if (path.startsWith("/initplayback") && query.contains("oad=")) {
                return true
            }
            return false
        }

        // 4. Google pagead / ads endpoints
        if (host == "google.com" || host.endsWith(".google.com")) {
            for (blockedPath in BLOCKED_GOOGLE_PATHS) {
                if (path.startsWith(blockedPath)) return true
            }
        }

        return false
    }

    fun emptyBlockedResponse(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            204,
            "No Content",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(ByteArray(0))
        )
    }
}
