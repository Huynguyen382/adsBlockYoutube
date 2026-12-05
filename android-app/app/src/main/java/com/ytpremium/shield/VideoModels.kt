package com.ytpremium.shield

data class VideoItem(
    val videoId: String,
    val title: String,
    val channelName: String,
    val thumbnailUrl: String,
    val durationText: String = "",
    val metaText: String = ""
)

data class QualityOption(
    val label: String,
    val height: Int,
    val videoUrl: String,
    val isVideoOnly: Boolean
)

data class ExtractedPlayback(
    val videoId: String,
    val title: String,
    val channelName: String,
    val thumbnailUrl: String,
    val viewCountText: String,
    val hlsUrl: String?,
    val audioUrl: String?,
    val qualities: List<QualityOption>,
    val relatedVideos: List<VideoItem>,
    val description: String = "",
    val uploadDateText: String = "",
    val likeCountText: String = "",
    val subscriberCountText: String = ""
)
