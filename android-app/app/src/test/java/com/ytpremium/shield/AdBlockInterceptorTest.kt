package com.ytpremium.shield

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AdBlockInterceptorTest {

    @Test
    fun blocksKnownAdNetworks() {
        assertTrue(AdBlockInterceptor.shouldBlock("googleads.g.doubleclick.net", "/pagead/ads", ""))
        assertTrue(AdBlockInterceptor.shouldBlock("pagead2.googlesyndication.com", "/pagead/js/adsbygoogle.js", ""))
        assertTrue(AdBlockInterceptor.shouldBlock("www.googletagmanager.com", "/gtag/js", ""))
        assertTrue(AdBlockInterceptor.shouldBlock("www.google-analytics.com", "/collect", ""))
    }

    @Test
    fun blocksYouTubeAdEndpoints() {
        assertTrue(AdBlockInterceptor.shouldBlock("m.youtube.com", "/api/stats/ads", "cpn=abc"))
        assertTrue(AdBlockInterceptor.shouldBlock("www.youtube.com", "/pagead/adview", ""))
        assertTrue(AdBlockInterceptor.shouldBlock("www.youtube.com", "/youtubei/v1/player/ad_break", ""))
        assertTrue(AdBlockInterceptor.shouldBlock("m.youtube.com", "/get_midroll_info", ""))
        assertTrue(AdBlockInterceptor.shouldBlock("m.youtube.com", "/api/stats/qoe", "adformat=15_2_1"))
        assertTrue(AdBlockInterceptor.shouldBlock("rr1---sn-abc.googlevideo.com", "/initplayback", "source=youtube&oad=1"))
    }

    @Test
    fun allowsEssentialYouTubePlaybackAndHistoryEndpoints() {
        assertFalse(AdBlockInterceptor.shouldBlock("m.youtube.com", "/watch", "v=dQw4w9WgXcQ"))
        assertFalse(AdBlockInterceptor.shouldBlock("m.youtube.com", "/youtubei/v1/player", "key=abc"))
        assertFalse(AdBlockInterceptor.shouldBlock("m.youtube.com", "/api/stats/watchtime", "docid=abc"))
        assertFalse(AdBlockInterceptor.shouldBlock("m.youtube.com", "/api/stats/playback", "docid=abc"))
        assertFalse(AdBlockInterceptor.shouldBlock("rr1---sn-abc.googlevideo.com", "/videoplayback", "expire=123456"))
    }

    @Test
    fun clampsAndFormatsPlaybackSpeedUpTo4x() {
        assertEquals(0.25f, ShieldPreferences.clampSpeed(0.1f))
        assertEquals(4.0f, ShieldPreferences.clampSpeed(8.0f))
        assertEquals(1.0f, ShieldPreferences.clampSpeed(Float.NaN))
        assertEquals(2.5f, ShieldPreferences.clampSpeed(2.5f))

        assertEquals("1x", ShieldPreferences.formatSpeed(1.0f))
        assertEquals("1.5x", ShieldPreferences.formatSpeed(1.5f))
        assertEquals("2.25x", ShieldPreferences.formatSpeed(2.25f))
        assertEquals("4x", ShieldPreferences.formatSpeed(4.0f))
        assertEquals("4x", ShieldPreferences.formatSpeed(10.0f))
    }

    @Test
    fun sanitizesLogoText() {
        assertEquals("Premium", ShieldPreferences.sanitizeLogoText(""))
        assertEquals("Premium", ShieldPreferences.sanitizeLogoText("   "))
        assertEquals("HuyTube", ShieldPreferences.sanitizeLogoText("  HuyTube  "))
        assertEquals(24, ShieldPreferences.sanitizeLogoText("A".repeat(40)).length)
    }

    @Test
    fun cleansUserAgentForGoogleSignIn() {
        val raw = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36"
        val cleaned = MainActivity.cleanUserAgentForGoogleLogin(raw)
        assertFalse(cleaned.contains("; wv"))
        assertFalse(cleaned.contains("Version/4.0"))
        assertTrue(cleaned.contains("Chrome/131.0.0.0"))
    }

    @Test
    fun blocksOpenInYouTubeAppRedirects() {
        assertTrue(MainActivity.isOpenAppRedirect("intent", "intent://www.youtube.com/watch?v=123#Intent;package=com.google.android.youtube;end"))
        assertTrue(MainActivity.isOpenAppRedirect("vnd.youtube", "vnd.youtube://dQw4w9WgXcQ"))
        assertTrue(MainActivity.isOpenAppRedirect("https", "https://play.google.com/store/apps/details?id=com.google.android.youtube"))
        assertFalse(MainActivity.isOpenAppRedirect("https", "https://m.youtube.com/watch?v=123"))
    }

    @Test
    fun allowsGoogleRegionalDomainsForSignIn() {
        assertTrue(MainActivity.isAllowedInWebViewHost("accounts.google.com"))
        assertTrue(MainActivity.isAllowedInWebViewHost("accounts.google.com.vn"))
        assertTrue(MainActivity.isAllowedInWebViewHost("accounts.youtube.com"))
        assertTrue(MainActivity.isAllowedInWebViewHost("m.youtube.com"))
        assertFalse(MainActivity.isAllowedInWebViewHost("example.com"))
    }

    @Test
    fun detectsWatchAndShortsUrlsForMiniplayer() {
        assertTrue(MainActivity.isWatchOrShortsUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ"))
        assertTrue(MainActivity.isWatchOrShortsUrl("https://m.youtube.com/shorts/abc123"))
        assertFalse(MainActivity.isWatchOrShortsUrl("https://m.youtube.com/results?search_query=music"))
        assertFalse(MainActivity.isWatchOrShortsUrl("https://m.youtube.com/"))
    }
}
