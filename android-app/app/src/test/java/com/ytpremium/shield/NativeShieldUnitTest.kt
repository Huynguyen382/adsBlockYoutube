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
    fun sapisidExtraction_prefersSapisidAndChecksCompleteSession() {
        assertNull(ShieldPreferences.extractSapisid(""))
        assertNull(ShieldPreferences.extractSapisid("VISITOR_INFO1_LIVE=abc; YSC=def"))
        assertEquals(
            "primaryVal",
            ShieldPreferences.extractSapisid("SAPISID=primaryVal; __Secure-3PAPISID=secureVal123; PREF=f6")
        )
        assertEquals(
            "secureOnly",
            ShieldPreferences.extractSapisid("__Secure-3PAPISID=secureOnly; PREF=f6")
        )
        assertFalse(ShieldPreferences.hasCompleteAuthSession("SAPISID=onlyApiSid"))
        assertTrue(ShieldPreferences.hasCompleteAuthSession("SAPISID=abc; LOGIN_INFO=xyz"))
        assertTrue(ShieldPreferences.hasCompleteAuthSession("__Secure-3PAPISID=abc; __Secure-3PSID=xyz"))
    }

    @Test
    fun sapisidHashHeader_andCombinedAuthHeader_matchExpectedFormat() {
        val header = InnerTubeClient.buildSapisidHashHeader(
            sapisid = "test_sapisid_value",
            origin = "https://www.youtube.com",
            timestampSec = 1700000000L
        )
        assertTrue(header.startsWith("SAPISIDHASH 1700000000_"))
        val hashPart = header.substringAfter("_")
        assertEquals(40, hashPart.length)
        assertTrue(hashPart.matches(Regex("[0-9a-f]{40}")))

        val combined = InnerTubeClient.buildAuthorizationHeader(
            cookieHeader = "SAPISID=val0; __Secure-1PAPISID=val1; __Secure-3PAPISID=val3",
            origin = "https://www.youtube.com",
            timestampSec = 1700000000L
        )!!
        assertTrue(combined.contains("SAPISIDHASH 1700000000_"))
        assertTrue(combined.contains("SAPISID1PHASH 1700000000_"))
        assertTrue(combined.contains("SAPISID3PHASH 1700000000_"))
    }

    @Test
    fun innerTubeParser_parsesModernLockupViewModelHistoryAndSkipsPlaylists() {
        val historyJson = JSONObject(
            """
            {
              "contents": {
                "twoColumnBrowseResultsRenderer": {
                  "tabs": [
                    {
                      "tabRenderer": {
                        "content": {
                          "sectionListRenderer": {
                            "contents": [
                              {
                                "itemSectionRenderer": {
                                  "contents": [
                                    {
                                      "lockupViewModel": {
                                        "contentId": "xYz12345678",
                                        "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                                        "contentImage": {
                                          "thumbnailViewModel": {
                                            "image": {
                                              "sources": [
                                                { "url": "https://i.ytimg.com/vi/xYz12345678/hqdefault.jpg" }
                                              ]
                                            },
                                            "overlays": [
                                              {
                                                "thumbnailOverlayBadgeViewModel": {
                                                  "thumbnailBadges": [
                                                    { "thumbnailBadgeViewModel": { "text": "14:22" } }
                                                  ]
                                                }
                                              }
                                            ]
                                          }
                                        },
                                        "metadata": {
                                          "lockupMetadataViewModel": {
                                            "title": { "content": "Google Account History Video" },
                                            "metadata": {
                                              "contentMetadataViewModel": {
                                                "metadataRows": [
                                                  { "metadataParts": [{ "text": { "content": "Tech Channel" } }] },
                                                  { "metadataParts": [{ "text": { "content": "500N lượt xem" } }, { "text": { "content": "3 ngày trước" } }] }
                                                ]
                                              }
                                            }
                                          }
                                        }
                                      }
                                    },
                                    {
                                      "lockupViewModel": {
                                        "contentId": "PL1234567890",
                                        "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST",
                                        "metadata": {
                                          "lockupMetadataViewModel": {
                                            "title": { "content": "Should Skip Playlist" }
                                          }
                                        }
                                      }
                                    }
                                  ]
                                }
                              }
                            ]
                          }
                        }
                      }
                    }
                  ]
                }
              }
            }
            """.trimIndent()
        )

        val parsed = InnerTubeClient.parseVideosRecursively(historyJson)
        assertEquals(1, parsed.size)
        assertEquals("xYz12345678", parsed[0].videoId)
        assertEquals("Google Account History Video", parsed[0].title)
        assertEquals("Tech Channel", parsed[0].channelName)
        assertEquals("14:22", parsed[0].durationText)
        assertEquals("500N lượt xem • 3 ngày trước", parsed[0].metaText)
        assertEquals("https://i.ytimg.com/vi/xYz12345678/hqdefault.jpg", parsed[0].thumbnailUrl)
    }

    @Test
    fun extractYtInitialData_extractsBalancedJsonFromHtml() {
        val html = """
            <html><head><script>
            var ytInitialData = {"contents":{"videoRenderer":{"videoId":"dQw4w9WgXcQ","title":{"simpleText":"Title with {braces}"}}}};
            </script></head></html>
        """.trimIndent()

        val initialData = InnerTubeClient.extractYtInitialData(html)
        assertTrue(initialData != null)
        val parsed = InnerTubeClient.parseVideosRecursively(initialData!!)
        assertEquals(1, parsed.size)
        assertEquals("dQw4w9WgXcQ", parsed[0].videoId)
        assertEquals("Title with {braces}", parsed[0].title)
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

    @Test
    fun playerGestures_classifyZonesAndThresholds() {
        assertEquals(PlayerGestureFrameLayout.TapZone.LEFT, PlayerGestureFrameLayout.classifyTapZone(100f, 1000))
        assertEquals(PlayerGestureFrameLayout.TapZone.CENTER, PlayerGestureFrameLayout.classifyTapZone(500f, 1000))
        assertEquals(PlayerGestureFrameLayout.TapZone.RIGHT, PlayerGestureFrameLayout.classifyTapZone(900f, 1000))

        assertEquals(0.5f, PlayerGestureFrameLayout.computeMinimizeProgress(360f, 3f), 0.01f)
        assertTrue(PlayerGestureFrameLayout.shouldCommitMinimize(320f, 100f, 3f))
        assertTrue(PlayerGestureFrameLayout.shouldCommitMinimize(120f, 2500f, 3f))
        assertFalse(PlayerGestureFrameLayout.shouldCommitMinimize(60f, 100f, 3f))

        assertTrue(PlayerGestureFrameLayout.shouldEnterFullscreenOnSwipeUp(-220f, -100f, 3f))
        assertFalse(PlayerGestureFrameLayout.shouldEnterFullscreenOnSwipeUp(-30f, -50f, 3f))

        assertEquals(2.0f, PlayerGestureFrameLayout.computeHoldBoostSpeed(1.0f), 0.001f)
        assertEquals(2.0f, PlayerGestureFrameLayout.computeHoldBoostSpeed(1.5f), 0.001f)
        assertEquals(3.0f, PlayerGestureFrameLayout.computeHoldBoostSpeed(2.0f), 0.001f)
        assertEquals(4.0f, PlayerGestureFrameLayout.computeHoldBoostSpeed(3.0f), 0.001f)

        assertEquals(1.0f, PlayerGestureFrameLayout.applyVerticalLevelDelta(0.9f, 0.4f), 0.001f)
        assertEquals(0.0f, PlayerGestureFrameLayout.applyVerticalLevelDelta(0.1f, -0.5f), 0.001f)
    }

    @Test
    fun searchSuggestionsAndDescriptionHelpers_parseCleanly() {
        val raw = """["lofi",["lofi hip hop","lofi chill","lofi việt nam"]]"""
        val parsed = SearchSuggestionsClient.parseSuggestionsJson(raw)
        assertEquals(listOf("lofi hip hop", "lofi chill", "lofi việt nam"), parsed)
        assertTrue(SearchSuggestionsClient.parseSuggestionsJson("").isEmpty())

        val htmlDesc = "Line 1<br>Line 2 &amp; <b>bold</b></p>Line 3"
        assertEquals("Line 1\nLine 2 & bold\n\nLine 3", YouTubeRepository.stripHtmlToPlainText(htmlDesc))
        assertEquals("1.2Tr", YouTubeRepository.formatCompactCount(1_200_000))
        assertEquals("45.0N", YouTubeRepository.formatCompactCount(45_000))
    }
}
