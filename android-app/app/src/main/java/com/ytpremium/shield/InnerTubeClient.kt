package com.ytpremium.shield

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * Authenticated InnerTube client using the user's locally-stored Google/YouTube browser cookie
 * + SAPISIDHASH to fetch personalized Home, Subscriptions, History, and ad-free Search results.
 */
class InnerTubeClient(private val prefs: ShieldPreferences) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    fun fetchBrowseFeed(browseId: String): List<VideoItem> {
        val cookie = prefs.googleCookie
        val sapisid = ShieldPreferences.extractSapisid(cookie) ?: return emptyList()

        val payload = JSONObject().apply {
            put("context", buildWebContext())
            put("browseId", browseId)
        }

        val json = postInnerTube("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", payload, cookie, sapisid)
            ?: return emptyList()
        return parseVideosRecursively(json)
    }

    fun searchVideos(query: String): List<VideoItem> {
        val cookie = prefs.googleCookie
        val sapisid = ShieldPreferences.extractSapisid(cookie)

        val payload = JSONObject().apply {
            put("context", buildWebContext())
            put("query", query)
        }

        val json = postInnerTube("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", payload, cookie, sapisid)
            ?: return emptyList()
        return parseVideosRecursively(json)
    }

    private fun buildWebContext(): JSONObject {
        return JSONObject().apply {
            put(
                "client",
                JSONObject().apply {
                    put("clientName", "WEB")
                    put("clientVersion", "2.20251101.00.00")
                    put("hl", "vi")
                    put("gl", "VN")
                }
            )
        }
    }

    private fun postInnerTube(
        url: String,
        payload: JSONObject,
        cookie: String,
        sapisid: String?
    ): JSONObject? {
        val body = payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val reqBuilder = Request.Builder()
            .url(url)
            .post(body)
            .header("User-Agent", OkHttpNewPipeDownloader.USER_AGENT)
            .header("Origin", ORIGIN)
            .header("Referer", "$ORIGIN/")
            .header("X-YouTube-Client-Name", "1")
            .header("X-YouTube-Client-Version", "2.20251101.00.00")

        if (cookie.isNotBlank() && sapisid != null) {
            reqBuilder.header("Cookie", cookie)
            reqBuilder.header("Authorization", buildSapisidHashHeader(sapisid, ORIGIN))
        }

        return try {
            client.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val text = resp.body?.string().orEmpty()
                if (text.isBlank()) null else JSONObject(text)
            }
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        private const val ORIGIN = "https://www.youtube.com"

        private val AD_CONTAINER_KEYS = setOf(
            "adSlotRenderer",
            "promotedSparklesWebRenderer",
            "promotedSparklesTextSearchRenderer",
            "displayAdRenderer",
            "bannerPromoRenderer",
            "statementBannerRenderer",
            "videoMastheadAdV3Renderer",
            "inFeedAdLayoutRenderer",
            "mealbarPromoRenderer",
            "promotedVideoRenderer",
            "compactPromotedVideoRenderer"
        )

        fun buildSapisidHashHeader(
            sapisid: String,
            origin: String = ORIGIN,
            timestampSec: Long = System.currentTimeMillis() / 1000L
        ): String {
            val input = "$timestampSec $sapisid $origin"
            val digest = MessageDigest.getInstance("SHA-1").digest(input.toByteArray(Charsets.UTF_8))
            val hex = digest.joinToString("") { "%02x".format(it) }
            return "SAPISIDHASH ${timestampSec}_$hex"
        }

        internal fun parseVideosRecursively(root: JSONObject): List<VideoItem> {
            val results = mutableListOf<VideoItem>()
            val seenIds = HashSet<String>()

            fun extractText(obj: JSONObject?): String {
                if (obj == null) return ""
                val simple = obj.optString("simpleText")
                if (simple.isNotEmpty()) return simple
                val runs = obj.optJSONArray("runs") ?: return ""
                val sb = StringBuilder()
                for (i in 0 until runs.length()) {
                    sb.append(runs.optJSONObject(i)?.optString("text").orEmpty())
                }
                return sb.toString()
            }

            fun extractThumb(videoObj: JSONObject, videoId: String): String {
                val thumbs = videoObj.optJSONObject("thumbnail")?.optJSONArray("thumbnails")
                if (thumbs != null && thumbs.length() > 0) {
                    val last = thumbs.optJSONObject(thumbs.length() - 1)?.optString("url").orEmpty()
                    if (last.startsWith("http")) return last
                }
                return "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
            }

            fun tryReadVideoRenderer(v: JSONObject) {
                val videoId = v.optString("videoId")
                if (videoId.length < 6 || !seenIds.add(videoId)) return
                val title = extractText(v.optJSONObject("title"))
                if (title.isBlank()) return
                val channel = extractText(v.optJSONObject("ownerText"))
                    .ifBlank { extractText(v.optJSONObject("shortBylineText")) }
                    .ifBlank { extractText(v.optJSONObject("longBylineText")) }
                    .ifBlank { "YouTube" }
                val duration = extractText(v.optJSONObject("lengthText"))
                val views = extractText(v.optJSONObject("shortViewCountText"))
                    .ifBlank { extractText(v.optJSONObject("viewCountText")) }
                val published = extractText(v.optJSONObject("publishedTimeText"))
                val meta = listOf(views, published).filter { it.isNotBlank() }.joinToString(" • ")

                results.add(
                    VideoItem(
                        videoId = videoId,
                        title = title,
                        channelName = channel,
                        thumbnailUrl = extractThumb(v, videoId),
                        durationText = duration,
                        metaText = meta
                    )
                )
            }

            fun walk(node: Any?) {
                when (node) {
                    is JSONObject -> {
                        val keys = node.keys()
                        while (keys.hasNext()) {
                            val key = keys.next()
                            if (key in AD_CONTAINER_KEYS) continue
                            val child = node.opt(key)
                            if ((key == "videoRenderer" || key == "gridVideoRenderer" || key == "compactVideoRenderer") && child is JSONObject) {
                                tryReadVideoRenderer(child)
                            } else {
                                walk(child)
                            }
                        }
                    }

                    is JSONArray -> {
                        for (i in 0 until node.length()) {
                            walk(node.opt(i))
                        }
                    }
                }
            }

            walk(root)
            return results
        }
    }
}
