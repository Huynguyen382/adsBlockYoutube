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
 * + SAPISIDHASH/SAPISID1PHASH/SAPISID3PHASH (with HTML ytInitialData fallback) to fetch
 * personalized Home, Subscriptions, Watch History, and ad-free Search results.
 */
class InnerTubeClient(private val prefs: ShieldPreferences) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    @Volatile
    private var cachedClientVersion: String = DEFAULT_WEB_CLIENT_VERSION

    @Volatile
    private var cachedVisitorData: String? = null

    @Volatile
    private var cachedDelegatedSessionId: String? = null

    @Volatile
    private var cachedAuthUser: String = "0"

    @Volatile
    private var lastCookieHash: Int = 0

    fun fetchBrowseFeed(browseId: String): List<VideoItem> {
        val cookie = prefs.googleCookie
        if (ShieldPreferences.extractSapisid(cookie) == null) return emptyList()

        val cookieHash = cookie.hashCode()
        if (cookieHash != lastCookieHash) {
            cachedVisitorData = null
            cachedDelegatedSessionId = null
            cachedAuthUser = "0"
            lastCookieHash = cookieHash
        }

        // 1. Try authenticated InnerTube POST /youtubei/v1/browse first
        val payload = JSONObject().apply {
            put("context", buildWebContext())
            put("browseId", browseId)
        }
        val apiJson = postInnerTube(
            "https://www.youtube.com/youtubei/v1/browse?prettyPrint=false",
            payload,
            cookie
        )
        if (apiJson != null) {
            val apiVideos = parseVideosRecursively(apiJson)
            if (apiVideos.isNotEmpty()) return apiVideos
        }

        // 2. Fallback to authenticated HTML page ytInitialData (handles Brand Accounts,
        // live clientVersion/delegatedSessionId bootstrap, and strict FEhistory endpoints)
        val htmlUrl = browseIdToWebUrl(browseId) ?: return emptyList()
        val html = fetchAuthenticatedHtml(htmlUrl, cookie) ?: return emptyList()
        extractAndCacheYtCfg(html)

        val initialData = extractYtInitialData(html)
        if (initialData != null) {
            val htmlVideos = parseVideosRecursively(initialData)
            if (htmlVideos.isNotEmpty()) return htmlVideos
        }

        // 3. Retry POST /youtubei/v1/browse once if ytcfg yielded delegatedSessionId / fresh version
        if (!cachedDelegatedSessionId.isNullOrBlank()) {
            val retryPayload = JSONObject().apply {
                put("context", buildWebContext())
                put("browseId", browseId)
            }
            val retryJson = postInnerTube(
                "https://www.youtube.com/youtubei/v1/browse?prettyPrint=false",
                retryPayload,
                cookie
            )
            if (retryJson != null) {
                return parseVideosRecursively(retryJson)
            }
        }

        return emptyList()
    }

    fun searchVideos(query: String): List<VideoItem> {
        val cookie = prefs.googleCookie

        val payload = JSONObject().apply {
            put("context", buildWebContext())
            put("query", query)
        }

        val json = postInnerTube(
            "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
            payload,
            cookie
        ) ?: return emptyList()
        return parseVideosRecursively(json)
    }

    private fun buildWebContext(): JSONObject {
        val clientObj = JSONObject().apply {
            put("clientName", "WEB")
            put("clientVersion", cachedClientVersion)
            put("hl", "vi")
            put("gl", "VN")
            put("utcOffsetMinutes", 420)
            cachedVisitorData?.takeIf { it.isNotBlank() }?.let { put("visitorData", it) }
        }
        return JSONObject().apply {
            put("client", clientObj)
            put(
                "user",
                JSONObject().apply {
                    put("lockedSafetyMode", false)
                }
            )
        }
    }

    private fun postInnerTube(
        url: String,
        payload: JSONObject,
        cookie: String
    ): JSONObject? {
        val body = payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val reqBuilder = Request.Builder()
            .url(url)
            .post(body)
            .header("User-Agent", DESKTOP_CHROME_UA)
            .header("Accept", "*/*")
            .header("Accept-Language", "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7")
            .header("Origin", ORIGIN)
            .header("X-Origin", ORIGIN)
            .header("Referer", "$ORIGIN/")
            .header("X-YouTube-Client-Name", "1")
            .header("X-YouTube-Client-Version", cachedClientVersion)

        cachedVisitorData?.takeIf { it.isNotBlank() }?.let {
            reqBuilder.header("X-Goog-Visitor-Id", it)
        }

        val authHeader = buildAuthorizationHeader(cookie, ORIGIN)
        if (cookie.isNotBlank() && authHeader != null) {
            reqBuilder.header("Cookie", cookie)
            reqBuilder.header("Authorization", authHeader)
            reqBuilder.header("X-Goog-AuthUser", cachedAuthUser)
            reqBuilder.header("X-YouTube-Bootstrap-Logged-In", "true")
            cachedDelegatedSessionId?.takeIf { it.isNotBlank() }?.let {
                reqBuilder.header("X-Goog-PageId", it)
            }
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

    private fun fetchAuthenticatedHtml(url: String, cookie: String): String? {
        val req = Request.Builder()
            .url(url)
            .get()
            .header("User-Agent", DESKTOP_CHROME_UA)
            .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
            .header("Accept-Language", "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7")
            .header("Cookie", cookie)
            .build()

        return try {
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                resp.body?.string()
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun extractAndCacheYtCfg(html: String) {
        Regex("\"INNERTUBE_CLIENT_VERSION\"\\s*:\\s*\"([^\"]+)\"").find(html)?.groupValues?.get(1)
            ?.takeIf { it.isNotBlank() }?.let { cachedClientVersion = it }
        Regex("\"VISITOR_DATA\"\\s*:\\s*\"([^\"]+)\"").find(html)?.groupValues?.get(1)
            ?.takeIf { it.isNotBlank() }?.let { cachedVisitorData = it }
        Regex("\"DELEGATED_SESSION_ID\"\\s*:\\s*\"([^\"]+)\"").find(html)?.groupValues?.get(1)
            ?.takeIf { it.isNotBlank() }?.let { cachedDelegatedSessionId = it }
        Regex("\"SESSION_INDEX\"\\s*:\\s*\"?(\\d+)\"?").find(html)?.groupValues?.get(1)
            ?.takeIf { it.isNotBlank() }?.let { cachedAuthUser = it }
    }

    companion object {
        private const val ORIGIN = "https://www.youtube.com"
        private const val DEFAULT_WEB_CLIENT_VERSION = "2.20260401.00.00"
        private const val DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36"

        private val VIDEO_ID_REGEX = Regex("^[a-zA-Z0-9_-]{11}$")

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
            "compactPromotedVideoRenderer",
            "adLayoutMetadata",
            "actionCompanionAdRenderer"
        )

        private fun browseIdToWebUrl(browseId: String): String? = when (browseId) {
            "FEhistory" -> "$ORIGIN/feed/history"
            "FEsubscriptions" -> "$ORIGIN/feed/subscriptions"
            "FEwhat_to_watch" -> "$ORIGIN/"
            else -> null
        }

        private fun sha1Hex(input: String): String {
            val digest = MessageDigest.getInstance("SHA-1").digest(input.toByteArray(Charsets.UTF_8))
            return digest.joinToString("") { "%02x".format(it) }
        }

        fun buildSapisidHashHeader(
            sapisid: String,
            origin: String = ORIGIN,
            timestampSec: Long = System.currentTimeMillis() / 1000L
        ): String {
            val hex = sha1Hex("$timestampSec $sapisid $origin")
            return "SAPISIDHASH ${timestampSec}_$hex"
        }

        /**
         * Builds the full YouTube Web Authorization header matching Chrome:
         * SAPISIDHASH <ts>_<hash(SAPISID)> [SAPISID1PHASH <ts>_<hash(1P)>] [SAPISID3PHASH <ts>_<hash(3P)>]
         */
        fun buildAuthorizationHeader(
            cookieHeader: String?,
            origin: String = ORIGIN,
            timestampSec: Long = System.currentTimeMillis() / 1000L
        ): String? {
            val cookies = ShieldPreferences.parseCookies(cookieHeader)
            val sapisid = cookies["SAPISID"]
            val sapisid1p = cookies["__Secure-1PAPISID"]
            val sapisid3p = cookies["__Secure-3PAPISID"]

            val primary = sapisid ?: sapisid3p ?: sapisid1p ?: return null
            val tokens = mutableListOf<String>()
            tokens.add("SAPISIDHASH ${timestampSec}_${sha1Hex("$timestampSec $primary $origin")}")
            if (!sapisid1p.isNullOrBlank()) {
                tokens.add("SAPISID1PHASH ${timestampSec}_${sha1Hex("$timestampSec $sapisid1p $origin")}")
            }
            if (!sapisid3p.isNullOrBlank()) {
                tokens.add("SAPISID3PHASH ${timestampSec}_${sha1Hex("$timestampSec $sapisid3p $origin")}")
            }
            return tokens.joinToString(" ")
        }

        /**
         * Extracts the embedded `ytInitialData` JSON object from a YouTube HTML page.
         */
        internal fun extractYtInitialData(html: String): JSONObject? {
            val markers = listOf(
                "var ytInitialData = ",
                "window[\"ytInitialData\"] = ",
                "window['ytInitialData'] = ",
                "ytInitialData = "
            )
            for (marker in markers) {
                val startIdx = html.indexOf(marker)
                if (startIdx < 0) continue
                val braceStart = html.indexOf('{', startIdx + marker.length)
                if (braceStart < 0) continue
                val extracted = extractBalancedJsonObject(html, braceStart) ?: continue
                try {
                    return JSONObject(extracted)
                } catch (_: Exception) {
                }
            }
            return null
        }

        private fun extractBalancedJsonObject(source: String, startIndex: Int): String? {
            var depth = 0
            var inString = false
            var escaped = false
            for (i in startIndex until source.length) {
                val c = source[i]
                if (inString) {
                    if (escaped) {
                        escaped = false
                    } else if (c == '\\') {
                        escaped = true
                    } else if (c == '"') {
                        inString = false
                    }
                } else {
                    when (c) {
                        '"' -> inString = true
                        '{' -> depth++
                        '}' -> {
                            depth--
                            if (depth == 0) {
                                return source.substring(startIndex, i + 1)
                            }
                        }
                    }
                }
            }
            return null
        }

        internal fun parseVideosRecursively(root: JSONObject): List<VideoItem> {
            val results = mutableListOf<VideoItem>()
            val seenIds = HashSet<String>()

            fun extractText(obj: JSONObject?): String {
                if (obj == null) return ""
                val simple = obj.optString("simpleText")
                if (simple.isNotEmpty()) return simple
                val content = obj.optString("content")
                if (content.isNotEmpty()) return content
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
                    .ifBlank { extractText(v.optJSONObject("headline")) }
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

            fun tryReadLockupViewModel(lockup: JSONObject) {
                val contentType = lockup.optString("contentType")
                if (contentType.isNotEmpty() &&
                    contentType != "LOCKUP_CONTENT_TYPE_VIDEO" &&
                    contentType != "LOCKUP_CONTENT_TYPE_SHORT"
                ) {
                    return
                }

                val watchVideoId = lockup.optJSONObject("rendererContext")
                    ?.optJSONObject("commandContext")
                    ?.optJSONObject("onTap")
                    ?.optJSONObject("innertubeCommand")
                    ?.optJSONObject("watchEndpoint")
                    ?.optString("videoId")
                    .orEmpty()

                val contentId = lockup.optString("contentId")
                val videoId = when {
                    VIDEO_ID_REGEX.matches(watchVideoId) -> watchVideoId
                    VIDEO_ID_REGEX.matches(contentId) -> contentId
                    else -> return
                }
                if (!seenIds.add(videoId)) return

                val metaModel = lockup.optJSONObject("metadata")
                    ?.optJSONObject("lockupMetadataViewModel")
                    ?: return
                val title = extractText(metaModel.optJSONObject("title"))
                if (title.isBlank()) return

                // Extract channel name + views/time from metadataRows
                val rowStrings = mutableListOf<String>()
                val rows = metaModel.optJSONObject("metadata")
                    ?.optJSONObject("contentMetadataViewModel")
                    ?.optJSONArray("metadataRows")
                if (rows != null) {
                    for (r in 0 until rows.length()) {
                        val parts = rows.optJSONObject(r)?.optJSONArray("metadataParts") ?: continue
                        for (p in 0 until parts.length()) {
                            val txt = extractText(parts.optJSONObject(p)?.optJSONObject("text")).trim()
                            if (txt.isNotEmpty()) {
                                rowStrings.add(txt)
                            }
                        }
                    }
                }

                val channel = rowStrings.firstOrNull().orEmpty().ifBlank { "YouTube" }
                val metaText = if (rowStrings.size > 1) {
                    rowStrings.drop(1).joinToString(" • ")
                } else {
                    ""
                }

                // Extract thumbnail from thumbnailViewModel
                val thumbModel = lockup.optJSONObject("contentImage")
                    ?.optJSONObject("thumbnailViewModel")
                val sources = thumbModel?.optJSONObject("image")?.optJSONArray("sources")
                var thumbUrl = "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
                if (sources != null && sources.length() > 0) {
                    val lastUrl = sources.optJSONObject(sources.length() - 1)?.optString("url").orEmpty()
                    if (lastUrl.startsWith("http")) thumbUrl = lastUrl
                }

                // Extract duration badge from thumbnailViewModel.overlays
                var duration = ""
                val overlays = thumbModel?.optJSONArray("overlays")
                if (overlays != null) {
                    outer@ for (i in 0 until overlays.length()) {
                        val badges = overlays.optJSONObject(i)
                            ?.optJSONObject("thumbnailOverlayBadgeViewModel")
                            ?.optJSONArray("thumbnailBadges") ?: continue
                        for (b in 0 until badges.length()) {
                            val badgeText = badges.optJSONObject(b)
                                ?.optJSONObject("thumbnailBadgeViewModel")
                                ?.optString("text")
                                .orEmpty()
                                .trim()
                            if (badgeText.isNotEmpty()) {
                                duration = badgeText
                                if (badgeText.contains(":")) break@outer
                            }
                        }
                    }
                }

                results.add(
                    VideoItem(
                        videoId = videoId,
                        title = title,
                        channelName = channel,
                        thumbnailUrl = thumbUrl,
                        durationText = duration,
                        metaText = metaText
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
                            when {
                                (key == "videoRenderer" ||
                                    key == "gridVideoRenderer" ||
                                    key == "compactVideoRenderer" ||
                                    key == "playlistVideoRenderer" ||
                                    key == "videoWithContextRenderer") && child is JSONObject -> {
                                    tryReadVideoRenderer(child)
                                }

                                key == "lockupViewModel" && child is JSONObject -> {
                                    tryReadLockupViewModel(child)
                                }

                                else -> walk(child)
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
