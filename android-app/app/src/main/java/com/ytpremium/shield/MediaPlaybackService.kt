package com.ytpremium.shield

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media.app.NotificationCompat.MediaStyle

class MediaPlaybackService : Service() {

    private var mediaSession: MediaSessionCompat? = null
    private var currentTitle: String = "YouTube Premium Shield"
    private var currentAuthor: String = "Đang phát trong nền"
    private var isPlaying: Boolean = false
    private var noisyReceiverRegistered: Boolean = false

    private val becomingNoisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                commandListener?.invoke(CMD_PAUSE)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        initMediaSession()
        val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        ContextCompat.registerReceiver(
            this,
            becomingNoisyReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        noisyReceiverRegistered = true
    }

    private fun initMediaSession() {
        mediaSession = MediaSessionCompat(this, "YouTubePremiumShieldSession").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() {
                    commandListener?.invoke(CMD_PLAY)
                }

                override fun onPause() {
                    commandListener?.invoke(CMD_PAUSE)
                }

                override fun onRewind() {
                    commandListener?.invoke(CMD_SEEK_BACK)
                }

                override fun onFastForward() {
                    commandListener?.invoke(CMD_SEEK_FORWARD)
                }

                override fun onStop() {
                    commandListener?.invoke(CMD_PAUSE)
                    stopSelf()
                }
            })
            isActive = true
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_UPDATE_STATE -> {
                currentTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
                    ?: "YouTube Premium Shield"
                currentAuthor = intent.getStringExtra(EXTRA_AUTHOR)?.takeIf { it.isNotBlank() }
                    ?: "YouTube"
                isPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false)
                updateSessionAndNotification()
            }

            ACTION_TOGGLE_PLAY -> {
                commandListener?.invoke(if (isPlaying) CMD_PAUSE else CMD_PLAY)
            }

            ACTION_SEEK_BACK -> {
                commandListener?.invoke(CMD_SEEK_BACK)
            }

            ACTION_SEEK_FORWARD -> {
                commandListener?.invoke(CMD_SEEK_FORWARD)
            }

            ACTION_STOP -> {
                commandListener?.invoke(CMD_PAUSE)
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }

            else -> {
                updateSessionAndNotification()
            }
        }
        return START_NOT_STICKY
    }

    private fun updateSessionAndNotification() {
        val session = mediaSession ?: return
        val metadata = MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentAuthor)
            .build()
        session.setMetadata(metadata)

        val stateCode = if (isPlaying) {
            PlaybackStateCompat.STATE_PLAYING
        } else {
            PlaybackStateCompat.STATE_PAUSED
        }
        val playbackState = PlaybackStateCompat.Builder()
            .setActions(
                PlaybackStateCompat.ACTION_PLAY or
                    PlaybackStateCompat.ACTION_PAUSE or
                    PlaybackStateCompat.ACTION_PLAY_PAUSE or
                    PlaybackStateCompat.ACTION_REWIND or
                    PlaybackStateCompat.ACTION_FAST_FORWARD or
                    PlaybackStateCompat.ACTION_STOP
            )
            .setState(stateCode, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1.0f)
            .build()
        session.setPlaybackState(playbackState)

        val notification = buildNotification(session)
        try {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                } else {
                    0
                }
            )
        } catch (_: Exception) {
            val nm = getSystemService(NotificationManager::class.java)
            nm?.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(session: MediaSessionCompat): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val seekBackIntent = servicePendingIntent(ACTION_SEEK_BACK, 1)
        val toggleIntent = servicePendingIntent(ACTION_TOGGLE_PLAY, 2)
        val seekForwardIntent = servicePendingIntent(ACTION_SEEK_FORWARD, 3)

        val playPauseIcon = if (isPlaying) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }
        val playPauseLabel = if (isPlaying) "Tạm dừng" else "Phát"

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_shield_notification)
            .setContentTitle(currentTitle)
            .setContentText(currentAuthor)
            .setContentIntent(openAppIntent)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(android.R.drawable.ic_media_rew, "-10s", seekBackIntent)
            .addAction(playPauseIcon, playPauseLabel, toggleIntent)
            .addAction(android.R.drawable.ic_media_ff, "+10s", seekForwardIntent)
            .setStyle(
                MediaStyle()
                    .setMediaSession(session.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build()
    }

    private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, MediaPlaybackService::class.java).setAction(action)
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Phát YouTube trong nền",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Điều khiển phát nhạc/video YouTube khi tắt màn hình"
            setShowBadge(false)
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager?.createNotificationChannel(channel)
    }

    override fun onDestroy() {
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(becomingNoisyReceiver)
            } catch (_: Exception) {
            }
            noisyReceiverRegistered = false
        }
        mediaSession?.isActive = false
        mediaSession?.release()
        mediaSession = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val CHANNEL_ID = "yt_bg_playback_channel"
        const val NOTIFICATION_ID = 1001

        const val ACTION_UPDATE_STATE = "com.ytpremium.shield.ACTION_UPDATE_STATE"
        const val ACTION_TOGGLE_PLAY = "com.ytpremium.shield.ACTION_TOGGLE_PLAY"
        const val ACTION_SEEK_BACK = "com.ytpremium.shield.ACTION_SEEK_BACK"
        const val ACTION_SEEK_FORWARD = "com.ytpremium.shield.ACTION_SEEK_FORWARD"
        const val ACTION_STOP = "com.ytpremium.shield.ACTION_STOP"

        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_AUTHOR = "extra_author"
        const val EXTRA_IS_PLAYING = "extra_is_playing"

        const val CMD_PLAY = "play"
        const val CMD_PAUSE = "pause"
        const val CMD_SEEK_BACK = "seek_back"
        const val CMD_SEEK_FORWARD = "seek_forward"

        @Volatile
        var commandListener: ((String) -> Unit)? = null

        fun updatePlayback(context: Context, title: String, author: String, isPlaying: Boolean) {
            val intent = Intent(context, MediaPlaybackService::class.java).apply {
                action = ACTION_UPDATE_STATE
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_AUTHOR, author)
                putExtra(EXTRA_IS_PLAYING, isPlaying)
            }
            try {
                if (isPlaying) {
                    ContextCompat.startForegroundService(context, intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Exception) {
                // Ignore if OS blocks background foreground-service start
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, MediaPlaybackService::class.java))
            } catch (_: Exception) {
            }
        }
    }
}
