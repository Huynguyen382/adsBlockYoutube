package com.ytpremium.shield

import android.app.PendingIntent
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import android.net.Uri

@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {

    private var mediaSession: MediaSession? = null
    private var player: ExoPlayer? = null

    override fun onCreate() {
        super.onCreate()
        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build()

        val exo = ExoPlayer.Builder(this)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        val prefs = (application as ShieldApp).prefs
        exo.playbackParameters = PlaybackParameters(prefs.playbackSpeed, 1.0f)

        val openActivityIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        mediaSession = MediaSession.Builder(this, exo)
            .setSessionActivity(openActivityIntent)
            .build()

        player = exo
        sharedPlayer = exo
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val prefs = (application as ShieldApp).prefs
        val p = player
        if (!prefs.bgPlayEnabled || p == null || !p.playWhenReady) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        player = null
        sharedPlayer = null
        super.onDestroy()
    }

    companion object {
        @Volatile
        var sharedPlayer: ExoPlayer? = null
            private set

        @OptIn(UnstableApi::class)
        fun playExtracted(
            exo: ExoPlayer,
            playback: ExtractedPlayback,
            quality: QualityOption?,
            speed: Float,
            startPositionMs: Long = 0L
        ) {
            val dataSourceFactory = DefaultHttpDataSource.Factory()
                .setUserAgent(OkHttpNewPipeDownloader.USER_AGENT)
                .setAllowCrossProtocolRedirects(true)

            val metadata = MediaMetadata.Builder()
                .setTitle(playback.title)
                .setArtist(playback.channelName)
                .setArtworkUri(Uri.parse(playback.thumbnailUrl))
                .build()

            val mediaSource = when {
                quality != null && quality.isVideoOnly && !playback.audioUrl.isNullOrBlank() -> {
                    val videoItem = MediaItem.Builder()
                        .setUri(quality.videoUrl)
                        .setMediaMetadata(metadata)
                        .build()
                    val audioItem = MediaItem.fromUri(playback.audioUrl)
                    val videoSrc = ProgressiveMediaSource.Factory(dataSourceFactory).createMediaSource(videoItem)
                    val audioSrc = ProgressiveMediaSource.Factory(dataSourceFactory).createMediaSource(audioItem)
                    MergingMediaSource(videoSrc, audioSrc)
                }

                quality != null -> {
                    val item = MediaItem.Builder()
                        .setUri(quality.videoUrl)
                        .setMediaMetadata(metadata)
                        .build()
                    ProgressiveMediaSource.Factory(dataSourceFactory).createMediaSource(item)
                }

                !playback.hlsUrl.isNullOrBlank() -> {
                    val item = MediaItem.Builder()
                        .setUri(playback.hlsUrl)
                        .setMediaMetadata(metadata)
                        .build()
                    HlsMediaSource.Factory(dataSourceFactory).createMediaSource(item)
                }

                !playback.audioUrl.isNullOrBlank() -> {
                    val item = MediaItem.Builder()
                        .setUri(playback.audioUrl)
                        .setMediaMetadata(metadata)
                        .build()
                    ProgressiveMediaSource.Factory(dataSourceFactory).createMediaSource(item)
                }

                else -> null
            } ?: return

            exo.setMediaSource(mediaSource, startPositionMs)
            exo.playbackParameters = PlaybackParameters(ShieldPreferences.clampSpeed(speed), 1.0f)
            exo.prepare()
            exo.playWhenReady = true
        }
    }
}
