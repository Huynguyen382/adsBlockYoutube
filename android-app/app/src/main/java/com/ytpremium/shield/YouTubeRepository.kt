package com.ytpremium.shield

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.kiosk.KioskInfo
import org.schabi.newpipe.extractor.search.SearchInfo
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem

class YouTubeRepository(private val prefs: ShieldPreferences) {

    private val innerTube = InnerTubeClient(prefs)
    private val suggestionsClient = SearchSuggestionsClient()

    suspend fun getSearchSuggestions(query: String): List<String> = withContext(Dispatchers.IO) {
        suggestionsClient.fetchSuggestions(query)
    }

    suspend fun getHomeFeed(): List<VideoItem> = withContext(Dispatchers.IO) {
        if (prefs.isSignedIn) {
            val personalized = innerTube.fetchBrowseFeed("FEwhat_to_watch")
            if (personalized.isNotEmpty()) return@withContext personalized
        }
        fetchTrendingFallback()
    }

    suspend fun getSubscriptionsFeed(): List<VideoItem> = withContext(Dispatchers.IO) {
        if (!prefs.isSignedIn) return@withContext emptyList()
        innerTube.fetchBrowseFeed("FEsubscriptions")
    }

    suspend fun getHistoryFeed(): List<VideoItem> = withContext(Dispatchers.IO) {
        val remote = if (prefs.isSignedIn) innerTube.fetchBrowseFeed("FEhistory") else emptyList()
        if (remote.isNotEmpty()) return@withContext remote
        prefs.getLocalHistory()
    }

    suspend fun search(query: String): List<VideoItem> = withContext(Dispatchers.IO) {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return@withContext getHomeFeed()

        val newPipeResults = try {
            val handler = ServiceList.YouTube.searchQHFactory.fromQuery(trimmed)
            val info = SearchInfo.getInfo(ServiceList.YouTube, handler)
            info.relatedItems.filterIsInstance<StreamInfoItem>().mapNotNull { toVideoItem(it) }
        } catch (_: Exception) {
            emptyList()
        }

        if (newPipeResults.isNotEmpty()) return@withContext newPipeResults
        innerTube.searchVideos(trimmed)
    }

    suspend fun extractPlayback(videoId: String): ExtractedPlayback = withContext(Dispatchers.IO) {
        val watchUrl = "https://www.youtube.com/watch?v=$videoId"
        val info = StreamInfo.getInfo(ServiceList.YouTube, watchUrl)

        val bestAudio = info.audioStreams
            .filter { !it.content.isNullOrBlank() }
            .maxByOrNull { it.averageBitrate }
            ?.content

        val qualities = mutableListOf<QualityOption>()

        // Prefer adaptive video-only streams paired with best audio for true 1080p/720p HD playback
        if (!bestAudio.isNullOrBlank()) {
            val byHeight = linkedMapOf<Int, QualityOption>()
            info.videoOnlyStreams
                .filter { !it.content.isNullOrBlank() && it.height > 0 }
                .sortedWith(
                    compareByDescending<org.schabi.newpipe.extractor.stream.VideoStream> { it.height }
                        .thenByDescending { it.format?.suffix == "mp4" }
                        .thenByDescending { it.fps }
                )
                .forEach { vs ->
                    if (vs.height <= 1080 && vs.height !in byHeight) {
                        byHeight[vs.height] = QualityOption(
                            label = "${vs.height}p${if (vs.fps >= 50) "60" else ""}",
                            height = vs.height,
                            videoUrl = vs.content,
                            isVideoOnly = true
                        )
                    }
                }
            qualities.addAll(byHeight.values)
        }

        // Fallback muxed streams (video + audio together)
        if (qualities.isEmpty()) {
            info.videoStreams
                .filter { !it.content.isNullOrBlank() }
                .sortedByDescending { it.height }
                .forEach { vs ->
                    val h = if (vs.height > 0) vs.height else 360
                    qualities.add(
                        QualityOption(
                            label = "${h}p",
                            height = h,
                            videoUrl = vs.content,
                            isVideoOnly = false
                        )
                    )
                }
        }

        val hlsUrl = info.hlsUrl?.takeIf { it.isNotBlank() }
        val thumb = info.thumbnails.maxByOrNull { it.width }?.url
            ?: "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
        val related = info.relatedItems
            .filterIsInstance<StreamInfoItem>()
            .mapNotNull { toVideoItem(it) }
            .take(25)

        val viewText = if (info.viewCount > 0) formatViewCount(info.viewCount) else ""
        val rawDesc = info.description?.content.orEmpty()
        val cleanDesc = stripHtmlToPlainText(rawDesc)
        val likeText = if (info.likeCount > 0) formatCompactCount(info.likeCount) else ""
        val subText = if (info.uploaderSubscriberCount > 0) {
            "${formatCompactCount(info.uploaderSubscriberCount)} người đăng ký"
        } else {
            ""
        }

        ExtractedPlayback(
            videoId = videoId,
            title = info.name.orEmpty().ifBlank { "YouTube" },
            channelName = info.uploaderName.orEmpty().ifBlank { "YouTube" },
            thumbnailUrl = thumb,
            viewCountText = viewText,
            hlsUrl = hlsUrl,
            audioUrl = bestAudio,
            qualities = qualities,
            relatedVideos = related,
            description = cleanDesc,
            uploadDateText = info.textualUploadDate.orEmpty(),
            likeCountText = likeText,
            subscriberCountText = subText
        )
    }

    private fun fetchTrendingFallback(): List<VideoItem> {
        return try {
            val kioskExtractor = ServiceList.YouTube.kioskList.defaultKioskExtractor
            val info = KioskInfo.getInfo(kioskExtractor)
            info.relatedItems.filterIsInstance<StreamInfoItem>().mapNotNull { toVideoItem(it) }
        } catch (_: Exception) {
            try {
                val handler = ServiceList.YouTube.searchQHFactory.fromQuery("nhạc trẻ remix việt nam mới nhất")
                val info = SearchInfo.getInfo(ServiceList.YouTube, handler)
                info.relatedItems.filterIsInstance<StreamInfoItem>().mapNotNull { toVideoItem(it) }
            } catch (_: Exception) {
                emptyList()
            }
        }
    }

    private fun toVideoItem(item: StreamInfoItem): VideoItem? {
        val videoId = extractVideoIdFromUrl(item.url) ?: return null
        val thumb = item.thumbnails.maxByOrNull { it.width }?.url
            ?: "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
        val dur = if (item.duration > 0) formatDuration(item.duration) else ""
        val views = if (item.viewCount > 0) formatViewCount(item.viewCount) else ""
        val meta = listOf(views, item.textualUploadDate.orEmpty()).filter { it.isNotBlank() }.joinToString(" • ")

        return VideoItem(
            videoId = videoId,
            title = item.name.orEmpty(),
            channelName = item.uploaderName.orEmpty().ifBlank { "YouTube" },
            thumbnailUrl = thumb,
            durationText = dur,
            metaText = meta
        )
    }

    companion object {
        fun extractVideoIdFromUrl(url: String?): String? {
            if (url.isNullOrBlank()) return null
            val patterns = listOf(
                Regex("[?&]v=([a-zA-Z0-9_-]{11})"),
                Regex("youtu\\.be/([a-zA-Z0-9_-]{11})"),
                Regex("/shorts/([a-zA-Z0-9_-]{11})")
            )
            for (p in patterns) {
                val m = p.find(url)
                if (m != null) return m.groupValues[1]
            }
            return null
        }

        fun formatDuration(seconds: Long): String {
            val h = seconds / 3600
            val m = (seconds % 3600) / 60
            val s = seconds % 60
            return if (h > 0) {
                String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, s)
            } else {
                String.format(java.util.Locale.US, "%d:%02d", m, s)
            }
        }

        fun formatViewCount(views: Long): String {
            return when {
                views >= 1_000_000_000 -> String.format(java.util.Locale.US, "%.1fT lượt xem", views / 1_000_000_000.0)
                views >= 1_000_000 -> String.format(java.util.Locale.US, "%.1fTr lượt xem", views / 1_000_000.0)
                views >= 1_000 -> String.format(java.util.Locale.US, "%.1fN lượt xem", views / 1_000.0)
                else -> "$views lượt xem"
            }
        }

        fun formatCompactCount(count: Long): String {
            return when {
                count >= 1_000_000_000 -> String.format(java.util.Locale.US, "%.1fT", count / 1_000_000_000.0)
                count >= 1_000_000 -> String.format(java.util.Locale.US, "%.1fTr", count / 1_000_000.0)
                count >= 1_000 -> String.format(java.util.Locale.US, "%.1fN", count / 1_000.0)
                else -> count.toString()
            }
        }

        fun stripHtmlToPlainText(raw: String): String {
            if (raw.isBlank()) return ""
            return raw
                .replace(Regex("(?i)<br\\s*/?>"), "\n")
                .replace(Regex("(?i)</p>"), "\n\n")
                .replace(Regex("<[^>]+>"), "")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&nbsp;", " ")
                .replace(Regex("\n{3,}"), "\n\n")
                .trim()
        }
    }
}
