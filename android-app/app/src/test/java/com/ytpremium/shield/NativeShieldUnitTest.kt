package com.ytpremium.shield

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeShieldUnitTest {

    @Test
    fun speedClampAndFormat_supportsQuarterTo4x() {
        assertEquals(0.25f, ShieldPreferences.clampSpeed(0.1f), 0.001f)
        assertEquals(4.0f, ShieldPreferences.clampSpeed(8.5f), 0.001f)
        assertEquals(1.0f, ShieldPreferences.clampSpeed(Float.NaN), 0.001f)
        assertEquals(2.75f, ShieldPreferences.clampSpeed(2.75f), 0.001f)

        assertEquals("1x", ShieldPreferences.formatSpeed(1.0f))
        assertEquals("4x", ShieldPreferences.formatSpeed(4.0f))
        assertEquals("2.5x", ShieldPreferences.formatSpeed(2.5f))
        assertEquals("0.25x", ShieldPreferences.formatSpeed(0.25f))
    }

    @Test
    fun logoSanitizer_fallsBackAndTruncates() {
        assertEquals("Premium", ShieldPreferences.sanitizeLogoText(null))
        assertEquals("Premium", ShieldPreferences.sanitizeLogoText("   "))
        assertEquals("MyTube", ShieldPreferences.sanitizeLogoText("  MyTube  "))
        assertEquals(24, ShieldPreferences.sanitizeLogoText("A".repeat(40)).length)
    }

    @Test
    fun sapisidExtraction_prefersSecure3pAndFallsBack() {
        assertNull(ShieldPreferences.extractSapisid(""))
        assertNull(ShieldPreferences.extractSapisid("VISITOR_INFO1_LIVE=abc; YSC=def"))
        assertEquals(
            "secureVal123",
            ShieldPreferences.extractSapisid("SAPISID=oldVal; __Secure-3PAPISID=secureVal123; PREF=f6")
        )
        assertEquals(
            "fallbackVal456",
            ShieldPreferences.extractSapisid("SID=x; SAPISID=fallbackVal456; HSID=y")
        )
    }

    @Test
    fun sapisidHashHeader_matchesExpectedSha1Format() {
        val header = InnerTubeClient.buildSapisidHashHeader(
            sapisid = "test_sapisid_value",
            origin = "https://www.youtube.com",
            timestampSec = 1700000000L
        )
        assertTrue(header.startsWith("SAPISIDHASH 1700000000_"))
        val hashPart = header.substringAfter("_")
        assertEquals(40, hashPart.length)
        assertTrue(hashPart.matches(Regex("[0-9a-f]{40}")))
    }

    @Test
    fun innerTubeParser_extractsVideosAndSkipsAds() {
        val sampleJson = JSONObject(
            """
            {
              "contents": {
                "items": [
                  {
                    "adSlotRenderer": {
                      "videoRenderer": {
                        "videoId": "ADVIDEO1234",
                        "title": { "simpleText": "Sponsored Ad Video" }
                      }
                    }
                  },
                  {
                    "promotedSparklesWebRenderer": {
                      "videoRenderer": {
                        "videoId": "PROMO123456",
                        "title": { "simpleText": "Promoted Banner" }
                      }
                    }
                  },
                  {
                    "videoRenderer": {
                      "videoId": "dQw4w9WgXcQ",
                      "title": { "runs": [{ "text": "Native Media3 Demo" }] },
                      "ownerText": { "runs": [{ "text": "Demo Channel" }] },
                      "lengthText": { "simpleText": "10:15" },
                      "shortViewCountText": { "simpleText": "1.2M views" },
                      "publishedTimeText": { "simpleText": "2 days ago" },
                      "thumbnail": {
                        "thumbnails": [
                          { "url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" }
                        ]
                      }
                    }
                  },
                  {
                    "gridVideoRenderer": {
                      "videoId": "abcDEF12345",
                      "title": { "simpleText": "Second Organic Video" },
                      "shortBylineText": { "runs": [{ "text": "Creator Two" }] }
                    }
                  }
                ]
              }
            }
            """.trimIndent()
        )

        val parsed = InnerTubeClient.parseVideosRecursively(sampleJson)
        assertEquals(2, parsed.size)
        assertEquals("dQw4w9WgXcQ", parsed[0].videoId)
        assertEquals("Native Media3 Demo", parsed[0].title)
        assertEquals("Demo Channel", parsed[0].channelName)
        assertEquals("10:15", parsed[0].durationText)
        assertEquals("1.2M views • 2 days ago", parsed[0].metaText)

        assertEquals("abcDEF12345", parsed[1].videoId)
        assertEquals("Second Organic Video", parsed[1].title)
        assertTrue(parsed.none { it.videoId == "ADVIDEO1234" || it.videoId == "PROMO123456" })
    }

    @Test
    fun repositoryHelpers_extractVideoIdsAndFormatNumbers() {
        assertEquals("dQw4w9WgXcQ", YouTubeRepository.extractVideoIdFromUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s"))
        assertEquals("dQw4w9WgXcQ", YouTubeRepository.extractVideoIdFromUrl("https://youtu.be/dQw4w9WgXcQ"))
        assertEquals("dQw4w9WgXcQ", YouTubeRepository.extractVideoIdFromUrl("https://youtube.com/shorts/dQw4w9WgXcQ"))
        assertNull(YouTubeRepository.extractVideoIdFromUrl("https://example.com"))

        assertEquals("4:05", YouTubeRepository.formatDuration(245))
        assertEquals("1:02:03", YouTubeRepository.formatDuration(3723))

        assertEquals("1.5Tr lượt xem", YouTubeRepository.formatViewCount(1_500_000))
        assertEquals("25.0N lượt xem", YouTubeRepository.formatViewCount(25_000))
        assertEquals("850 lượt xem", YouTubeRepository.formatViewCount(850))
    }

    @Test
    fun googleLoginUserAgent_stripsWebViewMarkers() {
        val raw = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36"
        val cleaned = GoogleLoginActivity.cleanUserAgentForGoogleLogin(raw)
        assertFalse(cleaned.contains("; wv"))
        assertFalse(cleaned.contains("Version/4.0"))
        assertTrue(cleaned.contains("Chrome/131.0.6778.135"))
    }
}
