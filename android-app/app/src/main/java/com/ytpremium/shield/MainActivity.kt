package com.ytpremium.shield

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.util.Rational
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.media3.ui.PlayerView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import coil.load
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.slider.Slider
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

@OptIn(UnstableApi::class)
class MainActivity : AppCompatActivity() {

    private lateinit var prefs: ShieldPreferences
    private lateinit var repository: YouTubeRepository

    // Top bar & browsing UI
    private lateinit var topBar: LinearLayout
    private lateinit var brandRow: LinearLayout
    private lateinit var ivOfficialPremium: ImageView
    private lateinit var tvCustomLogo: TextView
    private lateinit var searchBarRow: LinearLayout
    private lateinit var etSearch: EditText
    private lateinit var btnSearchOpen: ImageButton
    private lateinit var btnSearchBack: ImageButton
    private lateinit var btnSearchSubmit: ImageButton
    private lateinit var btnSettings: ImageButton
    private lateinit var viewSignedInDot: View

    private lateinit var browseContainer: LinearLayout
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var rvFeed: RecyclerView
    private lateinit var rvSearchSuggestions: RecyclerView
    private lateinit var tvEmptyState: TextView
    private lateinit var btnEmptyAction: Button
    private lateinit var bottomNav: BottomNavigationView

    // Native YouTube-style Miniplayer bar
    private lateinit var miniPlayerBar: LinearLayout
    private lateinit var miniProgressBar: ProgressBar
    private lateinit var ivMiniThumb: ImageView
    private lateinit var tvMiniTitle: TextView
    private lateinit var tvMiniChannel: TextView
    private lateinit var btnMiniPlayPause: ImageButton
    private lateinit var btnMiniClose: ImageButton

    // Native Watch Overlay (Gesture-Enabled PlayerView + Details + Action Bar + Related Videos)
    private lateinit var watchOverlay: LinearLayout
    private lateinit var playerFrame: PlayerGestureFrameLayout
    private lateinit var playerView: PlayerView
    private lateinit var playerLoading: ProgressBar
    private lateinit var tvSeekLeftBadge: TextView
    private lateinit var tvSeekRightBadge: TextView
    private lateinit var tvHoldSpeedPill: TextView
    private lateinit var tvLevelBadge: TextView
    private lateinit var btnUnlockScreen: TextView

    private lateinit var watchDetailsContainer: LinearLayout
    private lateinit var watchTitleBlock: LinearLayout
    private lateinit var tvWatchTitle: TextView
    private lateinit var tvWatchMeta: TextView
    private lateinit var scrollWatchDescription: ScrollView
    private lateinit var tvWatchDescription: TextView
    private lateinit var chipShare: TextView
    private lateinit var chipSpeedAction: TextView
    private lateinit var chipSleepTimer: TextView
    private lateinit var chipScreenLock: TextView
    private lateinit var switchAutoplay: MaterialSwitch
    private lateinit var rvRelated: RecyclerView

    // On-video integrated controls
    private lateinit var playerTopOverlay: LinearLayout
    private lateinit var btnPlayerMinimize: ImageButton
    private lateinit var btnPlayerSpeed: TextView
    private lateinit var btnPlayerQuality: TextView
    private lateinit var btnPlayerPip: ImageButton
    private lateinit var btnPlayerFullscreen: ImageButton

    private lateinit var feedAdapter: VideoAdapter
    private lateinit var relatedAdapter: VideoAdapter
    private lateinit var suggestionAdapter: SearchSuggestionAdapter

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null

    private var currentTabId: Int = R.id.nav_home
    private var activeSearchQuery: String? = null
    private var currentPlayback: ExtractedPlayback? = null
    private var currentQuality: QualityOption? = null
    private var isWatchExpanded: Boolean = false
    private var isFullscreenVideo: Boolean = false
    private var isScreenLocked: Boolean = false
    private var isDescriptionExpanded: Boolean = false
    private var isControllerShowing: Boolean = true

    // Gesture & timer states
    private val uiHandler = Handler(Looper.getMainLooper())
    private var preHoldSpeed: Float = 1.0f
    private var accumulatedSeekSec: Int = 0
    private var lastSeekForward: Boolean? = null
    private var hideSeekBadgeRunnable: Runnable? = null
    private var hideUnlockRunnable: Runnable? = null
    private var hideLevelRunnable: Runnable? = null
    private var currentBrightnessFraction: Float = -1f
    private var currentVolumeFraction: Float = -1f

    // Sleep timer state
    private var sleepTimerRunnable: Runnable? = null
    private var sleepAtEndOfVideo: Boolean = false
    private var activeSleepMinutes: Int = 0

    // Coroutine jobs
    private var loadFeedJob: Job? = null
    private var loadVideoJob: Job? = null
    private var suggestJob: Job? = null

    private val miniProgressTicker = object : Runnable {
        override fun run() {
            val p = PlaybackService.sharedPlayer ?: mediaController
            if (p != null && miniPlayerBar.visibility == View.VISIBLE) {
                val dur = p.duration
                val pos = p.currentPosition.coerceAtLeast(0L)
                if (dur > 0L) {
                    miniProgressBar.progress = ((pos * 1000L) / dur).toInt().coerceIn(0, 1000)
                }
            }
            uiHandler.postDelayed(this, 500L)
        }
    }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* optional */ }

    private val loginLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == Activity.RESULT_OK) {
                updateSignedInIndicator()
                loadCurrentTab()
            }
        }

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            btnMiniPlayPause.setImageResource(
                if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
            )
            updateAutoPipParams(isPlaying)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED) {
                if (sleepAtEndOfVideo) {
                    cancelSleepTimer(showToast = false)
                    Toast.makeText(this@MainActivity, "Đã dừng phát theo hẹn giờ hết video", Toast.LENGTH_SHORT).show()
                    return
                }
                if (prefs.autoplayEnabled) {
                    val next = currentPlayback?.relatedVideos?.firstOrNull()
                    if (next != null) {
                        Toast.makeText(this@MainActivity, "Tự động phát: ${next.title}", Toast.LENGTH_SHORT).show()
                        openVideo(next, expandOverlay = isWatchExpanded)
                    }
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, true)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.parseColor("#0F0F0F")
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.parseColor("#0F0F0F")
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        setContentView(R.layout.activity_main)

        val app = application as ShieldApp
        prefs = app.prefs
        repository = app.repository

        bindViews()
        setupTopBarAndSearch()
        setupFeedAndNav()
        setupWatchAndMiniplayer()
        setupPlayerGestures()
        setupMiniplayerGestures()
        setupBackNavigation()
        requestNotificationPermissionIfNeeded()
        updateBrandLogo()
        updateSignedInIndicator()

        connectMediaSessionService()
        loadCurrentTab()

        handleIncomingIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        uiHandler.removeCallbacks(miniProgressTicker)
        uiHandler.post(miniProgressTicker)
    }

    override fun onStop() {
        super.onStop()
        uiHandler.removeCallbacks(miniProgressTicker)
        if (!prefs.bgPlayEnabled && !isInPictureInPictureMode) {
            PlaybackService.sharedPlayer?.pause()
        }
    }

    private fun bindViews() {
        topBar = findViewById(R.id.topBar)
        brandRow = findViewById(R.id.brandRow)
        ivOfficialPremium = findViewById(R.id.ivOfficialPremium)
        tvCustomLogo = findViewById(R.id.tvCustomLogo)
        searchBarRow = findViewById(R.id.searchBarRow)
        etSearch = findViewById(R.id.etSearch)
        btnSearchOpen = findViewById(R.id.btnSearchOpen)
        btnSearchBack = findViewById(R.id.btnSearchBack)
        btnSearchSubmit = findViewById(R.id.btnSearchSubmit)
        btnSettings = findViewById(R.id.btnSettings)
        viewSignedInDot = findViewById(R.id.viewSignedInDot)

        browseContainer = findViewById(R.id.browseContainer)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        rvFeed = findViewById(R.id.rvFeed)
        rvSearchSuggestions = findViewById(R.id.rvSearchSuggestions)
        tvEmptyState = findViewById(R.id.tvEmptyState)
        btnEmptyAction = findViewById(R.id.btnEmptyAction)
        bottomNav = findViewById(R.id.bottomNav)

        miniPlayerBar = findViewById(R.id.miniPlayerBar)
        miniProgressBar = findViewById(R.id.miniProgressBar)
        ivMiniThumb = findViewById(R.id.ivMiniThumb)
        tvMiniTitle = findViewById(R.id.tvMiniTitle)
        tvMiniChannel = findViewById(R.id.tvMiniChannel)
        btnMiniPlayPause = findViewById(R.id.btnMiniPlayPause)
        btnMiniClose = findViewById(R.id.btnMiniClose)

        watchOverlay = findViewById(R.id.watchOverlay)
        playerFrame = findViewById(R.id.playerFrame)
        playerView = findViewById(R.id.playerView)
        playerLoading = findViewById(R.id.playerLoading)
        tvSeekLeftBadge = findViewById(R.id.tvSeekLeftBadge)
        tvSeekRightBadge = findViewById(R.id.tvSeekRightBadge)
        tvHoldSpeedPill = findViewById(R.id.tvHoldSpeedPill)
        tvLevelBadge = findViewById(R.id.tvLevelBadge)
        btnUnlockScreen = findViewById(R.id.btnUnlockScreen)

        watchDetailsContainer = findViewById(R.id.watchDetailsContainer)
        watchTitleBlock = findViewById(R.id.watchTitleBlock)
        tvWatchTitle = findViewById(R.id.tvWatchTitle)
        tvWatchMeta = findViewById(R.id.tvWatchMeta)
        scrollWatchDescription = findViewById(R.id.scrollWatchDescription)
        tvWatchDescription = findViewById(R.id.tvWatchDescription)
        chipShare = findViewById(R.id.chipShare)
        chipSpeedAction = findViewById(R.id.chipSpeedAction)
        chipSleepTimer = findViewById(R.id.chipSleepTimer)
        chipScreenLock = findViewById(R.id.chipScreenLock)
        switchAutoplay = findViewById(R.id.switchAutoplay)
        rvRelated = findViewById(R.id.rvRelated)

        playerTopOverlay = findViewById(R.id.playerTopOverlay)
        btnPlayerMinimize = findViewById(R.id.btnPlayerMinimize)
        btnPlayerSpeed = findViewById(R.id.btnPlayerSpeed)
        btnPlayerQuality = findViewById(R.id.btnPlayerQuality)
        btnPlayerPip = findViewById(R.id.btnPlayerPip)
        btnPlayerFullscreen = findViewById(R.id.btnPlayerFullscreen)
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun connectMediaSessionService() {
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        val future = MediaController.Builder(this, token).buildAsync()
        controllerFuture = future
        future.addListener(
            {
                try {
                    val controller = future.get()
                    mediaController = controller
                    playerView.player = PlaybackService.sharedPlayer ?: controller
                    controller.addListener(playerListener)
                    applySpeedToPlayer(prefs.playbackSpeed)
                } catch (_: Exception) {
                }
            },
            MoreExecutors.directExecutor()
        )
    }

    private fun setupTopBarAndSearch() {
        suggestionAdapter = SearchSuggestionAdapter(
            onSelect = { selectedQuery ->
                etSearch.setText(selectedQuery)
                etSearch.setSelection(selectedQuery.length)
                executeSearch(selectedQuery)
            },
            onDeleteHistory = { queryToRemove ->
                prefs.removeSearchQuery(queryToRemove)
                showRecentSearches()
            }
        )
        rvSearchSuggestions.layoutManager = LinearLayoutManager(this)
        rvSearchSuggestions.adapter = suggestionAdapter

        btnSearchOpen.setOnClickListener {
            brandRow.visibility = View.GONE
            searchBarRow.visibility = View.VISIBLE
            etSearch.requestFocus()
            showRecentSearches()
            val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT)
        }

        btnSearchBack.setOnClickListener {
            closeSearchBar(reloadHomeIfSearching = true)
        }

        btnSearchSubmit.setOnClickListener {
            executeSearch(etSearch.text?.toString().orEmpty())
        }

        etSearch.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_SEARCH ||
                (event != null && event.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            ) {
                executeSearch(etSearch.text?.toString().orEmpty())
                true
            } else {
                false
            }
        }

        etSearch.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                if (searchBarRow.visibility != View.VISIBLE) return
                val q = s?.toString()?.trim().orEmpty()
                suggestJob?.cancel()
                if (q.isEmpty()) {
                    showRecentSearches()
                    return
                }
                suggestJob = lifecycleScope.launch {
                    delay(200L)
                    val remote = repository.getSearchSuggestions(q)
                    if (searchBarRow.visibility == View.VISIBLE && etSearch.text?.toString()?.trim() == q) {
                        val list = remote.map { SearchSuggestionItem(it, isHistory = false) }
                        suggestionAdapter.submitList(list)
                        rvSearchSuggestions.visibility = if (list.isNotEmpty()) View.VISIBLE else View.GONE
                    }
                }
            }
        })

        btnSettings.setOnClickListener {
            showSettingsBottomSheet()
        }
    }

    private fun showRecentSearches() {
        val recents = prefs.getRecentSearches().map { SearchSuggestionItem(it, isHistory = true) }
        suggestionAdapter.submitList(recents)
        rvSearchSuggestions.visibility = if (recents.isNotEmpty()) View.VISIBLE else View.GONE
    }

    private fun executeSearch(rawQuery: String) {
        val q = rawQuery.trim()
        if (q.isEmpty()) return
        suggestJob?.cancel()
        rvSearchSuggestions.visibility = View.GONE
        hideKeyboard()
        prefs.recordSearchQuery(q)
        activeSearchQuery = q
        if (isWatchExpanded) minimizeToMiniplayer()
        loadSearchResults(q)
    }

    private fun closeSearchBar(reloadHomeIfSearching: Boolean) {
        suggestJob?.cancel()
        rvSearchSuggestions.visibility = View.GONE
        hideKeyboard()
        searchBarRow.visibility = View.GONE
        brandRow.visibility = View.VISIBLE
        etSearch.setText("")
        if (reloadHomeIfSearching && activeSearchQuery != null) {
            activeSearchQuery = null
            loadCurrentTab()
        }
    }

    private fun hideKeyboard() {
        val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.hideSoftInputFromWindow(etSearch.windowToken, 0)
    }

    private fun updateBrandLogo() {
        val text = prefs.logoText
        if (text == ShieldPreferences.DEFAULT_LOGO_TEXT) {
            ivOfficialPremium.visibility = View.VISIBLE
            tvCustomLogo.visibility = View.GONE
        } else {
            ivOfficialPremium.visibility = View.GONE
            tvCustomLogo.visibility = View.VISIBLE
            tvCustomLogo.text = text
        }
    }

    private fun updateSignedInIndicator() {
        viewSignedInDot.visibility = if (prefs.isSignedIn) View.VISIBLE else View.GONE
    }

    private fun setupFeedAndNav() {
        feedAdapter = VideoAdapter { item -> openVideo(item) }
        rvFeed.layoutManager = LinearLayoutManager(this)
        rvFeed.adapter = feedAdapter

        relatedAdapter = VideoAdapter { item -> openVideo(item) }
        rvRelated.layoutManager = LinearLayoutManager(this)
        rvRelated.adapter = relatedAdapter

        swipeRefresh.setColorSchemeColors(Color.parseColor("#FF0000"))
        swipeRefresh.setProgressBackgroundColorSchemeColor(Color.parseColor("#242424"))
        swipeRefresh.setOnRefreshListener {
            val q = activeSearchQuery
            if (q != null) loadSearchResults(q) else loadCurrentTab()
        }

        bottomNav.setOnItemSelectedListener { item ->
            activeSearchQuery = null
            closeSearchBar(reloadHomeIfSearching = false)
            currentTabId = item.itemId
            loadCurrentTab()
            true
        }

        btnEmptyAction.setOnClickListener {
            if (!prefs.isSignedIn) {
                loginLauncher.launch(Intent(this, GoogleLoginActivity::class.java))
            } else {
                loadCurrentTab()
            }
        }
    }

    private fun setupWatchAndMiniplayer() {
        playerView.setControllerVisibilityListener(
            PlayerView.ControllerVisibilityListener { visibility ->
                isControllerShowing = (visibility == View.VISIBLE)
                if (!isInPictureInPictureMode && !isScreenLocked) {
                    playerTopOverlay.visibility = visibility
                }
            }
        )

        btnPlayerMinimize.setOnClickListener {
            if (isFullscreenVideo) {
                setFullscreenMode(false)
            } else {
                animateMinimizeToMiniplayer()
            }
        }

        updateSpeedLabels(prefs.playbackSpeed)

        btnPlayerSpeed.setOnClickListener { showInVideoSpeedBottomSheet() }
        chipSpeedAction.setOnClickListener { showInVideoSpeedBottomSheet() }

        btnPlayerQuality.setOnClickListener { showQualityPickerDialog() }
        btnPlayerPip.setOnClickListener { enterPipMode() }
        btnPlayerFullscreen.setOnClickListener { setFullscreenMode(!isFullscreenVideo) }

        watchTitleBlock.setOnClickListener {
            isDescriptionExpanded = !isDescriptionExpanded
            scrollWatchDescription.visibility = if (isDescriptionExpanded) View.VISIBLE else View.GONE
        }

        chipShare.setOnClickListener {
            val playback = currentPlayback ?: return@setOnClickListener
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, playback.title)
                putExtra(Intent.EXTRA_TEXT, "${playback.title}\nhttps://youtu.be/${playback.videoId}")
            }
            startActivity(Intent.createChooser(shareIntent, "Chia sẻ video"))
        }

        chipSleepTimer.setOnClickListener { showSleepTimerDialog() }

        chipScreenLock.setOnClickListener { setScreenLocked(true) }
        btnUnlockScreen.setOnClickListener { setScreenLocked(false) }

        switchAutoplay.isChecked = prefs.autoplayEnabled
        switchAutoplay.setOnCheckedChangeListener { _, isChecked ->
            prefs.autoplayEnabled = isChecked
        }

        btnMiniPlayPause.setOnClickListener {
            val p = PlaybackService.sharedPlayer ?: mediaController ?: return@setOnClickListener
            if (p.isPlaying) p.pause() else p.play()
        }

        btnMiniClose.setOnClickListener {
            dismissMiniplayerAndStop()
        }
    }

    private fun setupPlayerGestures() {
        playerFrame.callbacks = object : PlayerGestureFrameLayout.GestureCallbacks {
            override fun isFullscreen(): Boolean = isFullscreenVideo
            override fun isInPip(): Boolean = isInPictureInPictureMode
            override fun isScreenLocked(): Boolean = isScreenLocked
            override fun isControllerVisible(): Boolean = isControllerShowing

            override fun onLockedScreenTap() {
                showUnlockButtonBriefly()
            }

            override fun onDoubleTapSeek(deltaMs: Long, isForward: Boolean) {
                performDoubleTapSeek(deltaMs, isForward)
            }

            override fun onHoldSpeedStart() {
                val p = PlaybackService.sharedPlayer ?: mediaController ?: return
                preHoldSpeed = prefs.playbackSpeed
                val boost = PlayerGestureFrameLayout.computeHoldBoostSpeed(preHoldSpeed)
                p.playbackParameters = PlaybackParameters(boost, 1.0f)
                tvHoldSpeedPill.text = "Đang phát ở tốc độ ${ShieldPreferences.formatSpeed(boost)} »"
                tvHoldSpeedPill.visibility = View.VISIBLE
            }

            override fun onHoldSpeedEnd() {
                tvHoldSpeedPill.visibility = View.GONE
                val p = PlaybackService.sharedPlayer ?: mediaController ?: return
                p.playbackParameters = PlaybackParameters(preHoldSpeed, 1.0f)
            }

            override fun onMinimizeDragStart() {
                browseContainer.visibility = View.VISIBLE
                playerTopOverlay.visibility = View.GONE
                playerView.hideController()
            }

            override fun onMinimizeDragMove(dyPx: Float, progress: Float) {
                watchOverlay.translationY = dyPx
                watchDetailsContainer.alpha = (1f - progress * 1.45f).coerceIn(0f, 1f)
                val scale = 1f - progress * 0.14f
                playerFrame.scaleX = scale
                playerFrame.scaleY = scale
            }

            override fun onMinimizeDragEnd(shouldMinimize: Boolean) {
                if (shouldMinimize) {
                    animateMinimizeToMiniplayer()
                } else {
                    watchOverlay.animate()
                        .translationY(0f)
                        .setDuration(170L)
                        .withEndAction {
                            browseContainer.visibility = View.GONE
                        }
                        .start()
                    watchDetailsContainer.animate().alpha(1f).setDuration(170L).start()
                    playerFrame.animate().scaleX(1f).scaleY(1f).setDuration(170L).start()
                }
            }

            override fun onSwipeUpToFullscreen() {
                if (!isFullscreenVideo) setFullscreenMode(true)
            }

            override fun onSwipeDownExitFullscreen() {
                if (isFullscreenVideo) setFullscreenMode(false)
            }

            override fun onBrightnessDrag(deltaFraction: Float) {
                adjustScreenBrightness(deltaFraction)
            }

            override fun onVolumeDrag(deltaFraction: Float) {
                adjustMediaVolume(deltaFraction)
            }

            override fun onLevelDragEnd() {
                hideLevelRunnable?.let { uiHandler.removeCallbacks(it) }
                val r = Runnable { tvLevelBadge.visibility = View.GONE }
                hideLevelRunnable = r
                uiHandler.postDelayed(r, 650L)
            }
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupMiniplayerGestures() {
        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        val density = resources.displayMetrics.density
        var downX = 0f
        var downY = 0f
        var draggingHorizontal = false
        var draggingVertical = false

        miniPlayerBar.setOnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    draggingHorizontal = false
                    draggingVertical = false
                    true
                }

                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (!draggingHorizontal && !draggingVertical) {
                        if (abs(dx) > touchSlop && abs(dx) > abs(dy) * 1.2f) {
                            draggingHorizontal = true
                        } else if (dy < -touchSlop && abs(dy) > abs(dx) * 1.2f) {
                            draggingVertical = true
                        }
                    }
                    if (draggingHorizontal) {
                        v.translationX = dx
                        v.alpha = (1f - abs(dx) / (v.width.coerceAtLeast(1) * 0.7f)).coerceIn(0.15f, 1f)
                    } else if (draggingVertical) {
                        v.translationY = dy.coerceAtMost(0f).coerceAtLeast(-42f * density)
                    }
                    true
                }

                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    val isCancel = event.actionMasked == MotionEvent.ACTION_CANCEL
                    when {
                        !isCancel && draggingHorizontal && abs(dx) > 95f * density -> {
                            val targetX = if (dx > 0) v.width.toFloat() else -v.width.toFloat()
                            v.animate()
                                .translationX(targetX)
                                .alpha(0f)
                                .setDuration(160L)
                                .withEndAction {
                                    v.translationX = 0f
                                    v.translationY = 0f
                                    v.alpha = 1f
                                    dismissMiniplayerAndStop()
                                }
                                .start()
                        }

                        !isCancel && draggingVertical && dy < -36f * density -> {
                            v.translationY = 0f
                            expandWatchOverlay(animated = true)
                        }

                        !isCancel && !draggingHorizontal && !draggingVertical -> {
                            expandWatchOverlay(animated = true)
                        }

                        else -> {
                            v.animate().translationX(0f).translationY(0f).alpha(1f).setDuration(150L).start()
                        }
                    }
                    true
                }

                else -> false
            }
        }
    }

    private fun performDoubleTapSeek(deltaMs: Long, isForward: Boolean) {
        val p = PlaybackService.sharedPlayer ?: mediaController ?: return
        val dur = p.duration.takeIf { it > 0L } ?: Long.MAX_VALUE
        val target = (p.currentPosition + deltaMs).coerceIn(0L, dur)
        p.seekTo(target)

        if (lastSeekForward == isForward) {
            accumulatedSeekSec += 10
        } else {
            accumulatedSeekSec = 10
            lastSeekForward = isForward
        }

        if (isForward) {
            tvSeekLeftBadge.visibility = View.GONE
            tvSeekRightBadge.text = "$accumulatedSeekSec giây »"
            tvSeekRightBadge.visibility = View.VISIBLE
        } else {
            tvSeekRightBadge.visibility = View.GONE
            tvSeekLeftBadge.text = "« $accumulatedSeekSec giây"
            tvSeekLeftBadge.visibility = View.VISIBLE
        }

        hideSeekBadgeRunnable?.let { uiHandler.removeCallbacks(it) }
        val r = Runnable {
            tvSeekLeftBadge.visibility = View.GONE
            tvSeekRightBadge.visibility = View.GONE
            accumulatedSeekSec = 0
            lastSeekForward = null
        }
        hideSeekBadgeRunnable = r
        uiHandler.postDelayed(r, 800L)
    }

    private fun adjustScreenBrightness(deltaFraction: Float) {
        if (currentBrightnessFraction < 0f) {
            val attrVal = window.attributes.screenBrightness
            currentBrightnessFraction = if (attrVal >= 0f) {
                attrVal
            } else {
                try {
                    Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f
                } catch (_: Exception) {
                    0.5f
                }
            }
        }
        currentBrightnessFraction = PlayerGestureFrameLayout.applyVerticalLevelDelta(
            currentBrightnessFraction,
            deltaFraction
        )
        val lp = window.attributes
        lp.screenBrightness = currentBrightnessFraction.coerceAtLeast(0.05f)
        window.attributes = lp
        tvLevelBadge.text = "Độ sáng ${(currentBrightnessFraction * 100f).roundToInt()}%"
        tvLevelBadge.visibility = View.VISIBLE
    }

    private fun adjustMediaVolume(deltaFraction: Float) {
        val am = getSystemService(AUDIO_SERVICE) as? AudioManager ?: return
        val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        if (currentVolumeFraction < 0f) {
            currentVolumeFraction = am.getStreamVolume(AudioManager.STREAM_MUSIC) / maxVol.toFloat()
        }
        currentVolumeFraction = PlayerGestureFrameLayout.applyVerticalLevelDelta(
            currentVolumeFraction,
            deltaFraction
        )
        val newIndex = (currentVolumeFraction * maxVol).roundToInt().coerceIn(0, maxVol)
        am.setStreamVolume(AudioManager.STREAM_MUSIC, newIndex, 0)
        tvLevelBadge.text = "Âm lượng ${(currentVolumeFraction * 100f).roundToInt()}%"
        tvLevelBadge.visibility = View.VISIBLE
    }

    private fun setScreenLocked(locked: Boolean) {
        isScreenLocked = locked
        chipScreenLock.isSelected = locked
        if (locked) {
            playerView.hideController()
            playerView.useController = false
            playerTopOverlay.visibility = View.GONE
            showUnlockButtonBriefly()
            Toast.makeText(this, "Đã khóa màn hình trình phát", Toast.LENGTH_SHORT).show()
        } else {
            hideUnlockRunnable?.let { uiHandler.removeCallbacks(it) }
            btnUnlockScreen.visibility = View.GONE
            playerView.useController = true
            playerView.showController()
            playerTopOverlay.visibility = View.VISIBLE
        }
    }

    private fun showUnlockButtonBriefly() {
        btnUnlockScreen.visibility = View.VISIBLE
        hideUnlockRunnable?.let { uiHandler.removeCallbacks(it) }
        val r = Runnable { btnUnlockScreen.visibility = View.GONE }
        hideUnlockRunnable = r
        uiHandler.postDelayed(r, 3000L)
    }

    private fun showSleepTimerDialog() {
        val labels = arrayOf(
            "15 phút",
            "30 phút",
            "45 phút",
            "60 phút",
            "Hết video này",
            "Tắt hẹn giờ"
        )
        val checked = when {
            sleepAtEndOfVideo -> 4
            activeSleepMinutes == 15 -> 0
            activeSleepMinutes == 30 -> 1
            activeSleepMinutes == 45 -> 2
            activeSleepMinutes == 60 -> 3
            else -> 5
        }
        AlertDialog.Builder(this)
            .setTitle("Hẹn giờ tắt phát")
            .setSingleChoiceItems(labels, checked) { dlg, which ->
                when (which) {
                    0 -> scheduleSleepTimerMinutes(15)
                    1 -> scheduleSleepTimerMinutes(30)
                    2 -> scheduleSleepTimerMinutes(45)
                    3 -> scheduleSleepTimerMinutes(60)
                    4 -> {
                        cancelSleepTimer(showToast = false)
                        sleepAtEndOfVideo = true
                        chipSleepTimer.isSelected = true
                        chipSleepTimer.text = "Hết video"
                        Toast.makeText(this, "Sẽ tự dừng khi hết video này", Toast.LENGTH_SHORT).show()
                    }
                    else -> cancelSleepTimer(showToast = true)
                }
                dlg.dismiss()
            }
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun scheduleSleepTimerMinutes(minutes: Int) {
        cancelSleepTimer(showToast = false)
        activeSleepMinutes = minutes
        chipSleepTimer.isSelected = true
        chipSleepTimer.text = "Tắt sau ${minutes}p"
        val r = Runnable {
            (PlaybackService.sharedPlayer ?: mediaController)?.pause()
            cancelSleepTimer(showToast = false)
            Toast.makeText(this, "Đã tạm dừng theo hẹn giờ ($minutes phút)", Toast.LENGTH_LONG).show()
        }
        sleepTimerRunnable = r
        uiHandler.postDelayed(r, minutes * 60_000L)
        Toast.makeText(this, "Đã hẹn giờ tắt sau $minutes phút", Toast.LENGTH_SHORT).show()
    }

    private fun cancelSleepTimer(showToast: Boolean) {
        sleepTimerRunnable?.let { uiHandler.removeCallbacks(it) }
        sleepTimerRunnable = null
        sleepAtEndOfVideo = false
        activeSleepMinutes = 0
        chipSleepTimer.isSelected = false
        chipSleepTimer.text = "Hẹn giờ tắt"
        if (showToast) {
            Toast.makeText(this, "Đã tắt hẹn giờ", Toast.LENGTH_SHORT).show()
        }
    }

    private fun dismissMiniplayerAndStop() {
        val p = PlaybackService.sharedPlayer ?: mediaController
        p?.pause()
        p?.clearMediaItems()
        currentPlayback = null
        miniProgressBar.progress = 0
        miniPlayerBar.visibility = View.GONE
        watchOverlay.visibility = View.GONE
        browseContainer.visibility = View.VISIBLE
        isWatchExpanded = false
        updateAutoPipParams(false)
    }

    private fun loadCurrentTab() {
        loadFeedJob?.cancel()
        swipeRefresh.isRefreshing = true
        tvEmptyState.visibility = View.GONE
        btnEmptyAction.visibility = View.GONE

        loadFeedJob = lifecycleScope.launch {
            val videos = try {
                when (currentTabId) {
                    R.id.nav_subscriptions -> repository.getSubscriptionsFeed()
                    R.id.nav_history -> repository.getHistoryFeed()
                    else -> repository.getHomeFeed()
                }
            } catch (_: Exception) {
                emptyList()
            }

            swipeRefresh.isRefreshing = false
            feedAdapter.submitList(videos)

            if (videos.isEmpty()) {
                tvEmptyState.visibility = View.VISIBLE
                if ((currentTabId == R.id.nav_subscriptions || currentTabId == R.id.nav_history) && !prefs.isSignedIn) {
                    tvEmptyState.text = if (currentTabId == R.id.nav_history) {
                        "Đăng nhập tài khoản Google để đồng bộ Lịch sử xem từ YouTube."
                    } else {
                        "Đăng nhập tài khoản Google để xem danh sách Kênh đăng ký và Đề xuất cá nhân hóa."
                    }
                    btnEmptyAction.text = "Đăng nhập Google"
                    btnEmptyAction.visibility = View.VISIBLE
                } else {
                    tvEmptyState.text = if (currentTabId == R.id.nav_history) {
                        "Không có video trong lịch sử (hoặc bạn đang tạm dừng Lịch sử xem trên tài khoản Google)."
                    } else {
                        "Chưa có video nào ở mục này."
                    }
                    btnEmptyAction.text = "Tải lại"
                    btnEmptyAction.visibility = View.VISIBLE
                }
            }
        }
    }

    private fun loadSearchResults(query: String) {
        loadFeedJob?.cancel()
        swipeRefresh.isRefreshing = true
        tvEmptyState.visibility = View.GONE
        btnEmptyAction.visibility = View.GONE

        loadFeedJob = lifecycleScope.launch {
            val videos = try {
                repository.search(query)
            } catch (_: Exception) {
                emptyList()
            }
            swipeRefresh.isRefreshing = false
            feedAdapter.submitList(videos)
            if (videos.isEmpty()) {
                tvEmptyState.text = "Không tìm thấy kết quả cho \"$query\""
                tvEmptyState.visibility = View.VISIBLE
            }
        }
    }

    private fun openVideo(item: VideoItem, expandOverlay: Boolean = true) {
        prefs.recordLocalHistory(item)
        if (isScreenLocked) setScreenLocked(false)
        isDescriptionExpanded = false
        scrollWatchDescription.visibility = View.GONE
        if (expandOverlay) {
            expandWatchOverlay(animated = !isWatchExpanded)
        }

        tvWatchTitle.text = item.title
        tvWatchMeta.text = listOf(item.channelName, item.metaText, "...thêm")
            .filter { it.isNotBlank() }
            .joinToString(" • ")
        tvWatchDescription.text = "Đang tải mô tả video..."
        tvMiniTitle.text = item.title
        tvMiniChannel.text = item.channelName
        ivMiniThumb.load(item.thumbnailUrl) { crossfade(true) }

        playerLoading.visibility = View.VISIBLE
        relatedAdapter.submitList(emptyList())

        loadVideoJob?.cancel()
        loadVideoJob = lifecycleScope.launch {
            try {
                val extracted = repository.extractPlayback(item.videoId)
                currentPlayback = extracted
                val chosenQuality = pickPreferredQuality(extracted.qualities, prefs.preferredQualityHeight)
                currentQuality = chosenQuality

                tvWatchTitle.text = extracted.title
                val metaParts = listOf(
                    extracted.channelName,
                    extracted.viewCountText,
                    extracted.uploadDateText,
                    "...thêm"
                ).filter { it.isNotBlank() }
                tvWatchMeta.text = metaParts.joinToString(" • ")

                val descHeader = listOf(
                    extracted.channelName,
                    extracted.subscriberCountText,
                    if (extracted.likeCountText.isNotBlank()) "👍 ${extracted.likeCountText}" else ""
                ).filter { it.isNotBlank() }.joinToString(" • ")
                tvWatchDescription.text = listOf(descHeader, extracted.description.ifBlank { "Không có mô tả." })
                    .filter { it.isNotBlank() }
                    .joinToString("\n\n")

                tvMiniTitle.text = extracted.title
                tvMiniChannel.text = extracted.channelName
                ivMiniThumb.load(extracted.thumbnailUrl) { crossfade(true) }
                btnPlayerQuality.text = chosenQuality?.label ?: "Auto"
                relatedAdapter.submitList(extracted.relatedVideos)

                val exo = PlaybackService.sharedPlayer
                if (exo != null) {
                    playerView.player = exo
                    PlaybackService.playExtracted(exo, extracted, chosenQuality, prefs.playbackSpeed, 0L)
                } else {
                    Toast.makeText(this@MainActivity, "Đang khởi tạo trình phát, vui lòng thử lại...", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                Toast.makeText(
                    this@MainActivity,
                    "Không thể tải luồng video (${e.message ?: "lỗi mạng"})",
                    Toast.LENGTH_LONG
                ).show()
            } finally {
                playerLoading.visibility = View.GONE
            }
        }
    }

    private fun pickPreferredQuality(options: List<QualityOption>, preferredHeight: Int): QualityOption? {
        if (options.isEmpty()) return null
        return options.firstOrNull { it.height <= preferredHeight } ?: options.last()
    }

    private fun expandWatchOverlay(animated: Boolean = false) {
        isWatchExpanded = true
        miniPlayerBar.visibility = View.GONE
        watchOverlay.animate().cancel()
        watchDetailsContainer.animate().cancel()
        playerFrame.animate().cancel()

        watchOverlay.alpha = 1f
        watchDetailsContainer.alpha = 1f
        playerFrame.scaleX = 1f
        playerFrame.scaleY = 1f
        watchOverlay.visibility = View.VISIBLE
        updateSpeedLabels(prefs.playbackSpeed)

        if (animated) {
            val startY = resources.displayMetrics.heightPixels * 0.35f
            watchOverlay.translationY = startY
            watchOverlay.animate()
                .translationY(0f)
                .setDuration(200L)
                .withEndAction {
                    browseContainer.visibility = View.GONE
                }
                .start()
        } else {
            watchOverlay.translationY = 0f
            browseContainer.visibility = View.GONE
        }
        updateAutoPipParams(PlaybackService.sharedPlayer?.isPlaying == true)
    }

    private fun animateMinimizeToMiniplayer() {
        if (isFullscreenVideo) setFullscreenMode(false)
        browseContainer.visibility = View.VISIBLE
        val targetY = resources.displayMetrics.heightPixels * 0.45f
        watchOverlay.animate()
            .translationY(targetY)
            .alpha(0f)
            .setDuration(180L)
            .withEndAction {
                watchOverlay.translationY = 0f
                watchOverlay.alpha = 1f
                watchDetailsContainer.alpha = 1f
                playerFrame.scaleX = 1f
                playerFrame.scaleY = 1f
                minimizeToMiniplayer()
            }
            .start()
    }

    private fun minimizeToMiniplayer() {
        if (isFullscreenVideo) setFullscreenMode(false)
        if (isScreenLocked) setScreenLocked(false)
        isWatchExpanded = false
        watchOverlay.visibility = View.GONE
        browseContainer.visibility = View.VISIBLE
        if (currentPlayback != null || (PlaybackService.sharedPlayer?.mediaItemCount ?: 0) > 0) {
            miniPlayerBar.visibility = View.VISIBLE
            miniPlayerBar.translationX = 0f
            miniPlayerBar.translationY = 0f
            miniPlayerBar.alpha = 1f
        }
        updateAutoPipParams(false)
    }

    private fun setFullscreenMode(fullscreen: Boolean) {
        isFullscreenVideo = fullscreen
        currentBrightnessFraction = -1f
        currentVolumeFraction = -1f
        val lp = playerFrame.layoutParams as LinearLayout.LayoutParams
        if (fullscreen) {
            watchDetailsContainer.visibility = View.GONE
            lp.height = LinearLayout.LayoutParams.MATCH_PARENT
            lp.weight = 1f
            playerFrame.layoutParams = lp
            setSystemBarsVisible(false)
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            watchDetailsContainer.visibility = View.VISIBLE
            lp.height = (resources.displayMetrics.widthPixels * 9) / 16
            lp.weight = 0f
            playerFrame.layoutParams = lp
            setSystemBarsVisible(true)
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    private fun setSystemBarsVisible(visible: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (visible) {
            controller.show(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun updateSpeedLabels(speed: Float) {
        val label = ShieldPreferences.formatSpeed(speed)
        btnPlayerSpeed.text = label
        btnPlayerSpeed.isSelected = speed != 1.0f
        chipSpeedAction.text = "Tốc độ $label"
        chipSpeedAction.isSelected = speed != 1.0f
    }

    private fun applySpeedToPlayer(speed: Float) {
        val clean = ShieldPreferences.clampSpeed(speed)
        prefs.playbackSpeed = clean
        PlaybackService.sharedPlayer?.playbackParameters = PlaybackParameters(clean, 1.0f)
        mediaController?.setPlaybackSpeed(clean)
        updateSpeedLabels(clean)
    }

    private fun showInVideoSpeedBottomSheet() {
        val dialog = BottomSheetDialog(this, R.style.Theme_ShieldBottomSheet)
        val view = LayoutInflater.from(this).inflate(R.layout.dialog_speed, null)
        dialog.setContentView(view)

        val tvSpeedBig = view.findViewById<TextView>(R.id.tvSpeedBig)
        val slider = view.findViewById<Slider>(R.id.sliderVideoSpeed)
        val btnDec = view.findViewById<Button>(R.id.btnSpeedDec)
        val btnInc = view.findViewById<Button>(R.id.btnSpeedInc)

        val chips = listOf(
            view.findViewById<Button>(R.id.chip05) to 0.5f,
            view.findViewById<Button>(R.id.chip10) to 1.0f,
            view.findViewById<Button>(R.id.chip15) to 1.5f,
            view.findViewById<Button>(R.id.chip20) to 2.0f,
            view.findViewById<Button>(R.id.chip25) to 2.5f,
            view.findViewById<Button>(R.id.chip30) to 3.0f,
            view.findViewById<Button>(R.id.chip35) to 3.5f,
            view.findViewById<Button>(R.id.chip40) to 4.0f
        )

        fun refreshUi(sp: Float) {
            val clean = ShieldPreferences.clampSpeed(sp)
            tvSpeedBig.text = ShieldPreferences.formatSpeed(clean)
            if (slider.value != clean) slider.value = clean
            chips.forEach { (b, v) -> b.isSelected = abs(v - clean) < 0.01f }
        }

        refreshUi(prefs.playbackSpeed)

        slider.addOnChangeListener { _, value, fromUser ->
            if (fromUser) {
                applySpeedToPlayer(value)
                refreshUi(value)
            }
        }

        btnDec.setOnClickListener {
            val next = ShieldPreferences.clampSpeed(prefs.playbackSpeed - ShieldPreferences.SPEED_STEP)
            applySpeedToPlayer(next)
            refreshUi(next)
        }

        btnInc.setOnClickListener {
            val next = ShieldPreferences.clampSpeed(prefs.playbackSpeed + ShieldPreferences.SPEED_STEP)
            applySpeedToPlayer(next)
            refreshUi(next)
        }

        chips.forEach { (btn, preset) ->
            btn.setOnClickListener {
                applySpeedToPlayer(preset)
                refreshUi(preset)
            }
        }

        dialog.show()
    }

    private fun showQualityPickerDialog() {
        val playback = currentPlayback ?: return
        val options = playback.qualities
        if (options.isEmpty()) {
            Toast.makeText(this, "Video đang phát ở chất lượng tự động (HLS)", Toast.LENGTH_SHORT).show()
            return
        }

        val labels = options.map { it.label }.toTypedArray()
        val checkedIdx = options.indexOfFirst { it.height == currentQuality?.height }.coerceAtLeast(0)

        AlertDialog.Builder(this)
            .setTitle("Chất lượng video")
            .setSingleChoiceItems(labels, checkedIdx) { dlg, which ->
                val chosen = options[which]
                currentQuality = chosen
                prefs.preferredQualityHeight = chosen.height
                btnPlayerQuality.text = chosen.label
                val exo = PlaybackService.sharedPlayer
                if (exo != null) {
                    val pos = exo.currentPosition.coerceAtLeast(0L)
                    PlaybackService.playExtracted(exo, playback, chosen, prefs.playbackSpeed, pos)
                }
                dlg.dismiss()
            }
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun showSettingsBottomSheet() {
        val dialog = BottomSheetDialog(this, R.style.Theme_ShieldBottomSheet)
        val view = LayoutInflater.from(this).inflate(R.layout.dialog_controls, null)
        dialog.setContentView(view)

        val tvAccountStatus = view.findViewById<TextView>(R.id.tvAccountStatus)
        val btnGoogleAuth = view.findViewById<Button>(R.id.btnGoogleAuth)
        val tvSpeedValue = view.findViewById<TextView>(R.id.tvSpeedValue)
        val sliderSpeed = view.findViewById<Slider>(R.id.sliderSpeed)
        val switchBgPlay = view.findViewById<MaterialSwitch>(R.id.switchBgPlay)
        val etLogoText = view.findViewById<EditText>(R.id.etLogoText)
        val btnApplyLogo = view.findViewById<Button>(R.id.btnApplyLogo)

        fun refreshAuthUi() {
            if (prefs.isSignedIn) {
                tvAccountStatus.text = "Đã đăng nhập tài khoản Google (Đề xuất, Kênh đăng ký & Lịch sử)"
                btnGoogleAuth.text = "Đăng xuất Google"
            } else {
                tvAccountStatus.text = "Chưa đăng nhập Google (đang xem chế độ khách)"
                btnGoogleAuth.text = "Đăng nhập tài khoản Google"
            }
        }

        refreshAuthUi()
        tvSpeedValue.text = ShieldPreferences.formatSpeed(prefs.playbackSpeed)
        sliderSpeed.value = prefs.playbackSpeed
        switchBgPlay.isChecked = prefs.bgPlayEnabled
        etLogoText.setText(prefs.logoText)

        btnGoogleAuth.setOnClickListener {
            if (prefs.isSignedIn) {
                prefs.clearGoogleSession()
                CookieManager.getInstance().removeAllCookies(null)
                CookieManager.getInstance().flush()
                updateSignedInIndicator()
                refreshAuthUi()
                loadCurrentTab()
                Toast.makeText(this, "Đã đăng xuất tài khoản Google", Toast.LENGTH_SHORT).show()
            } else {
                dialog.dismiss()
                loginLauncher.launch(Intent(this, GoogleLoginActivity::class.java))
            }
        }

        sliderSpeed.addOnChangeListener { _, value, fromUser ->
            if (fromUser) {
                applySpeedToPlayer(value)
                tvSpeedValue.text = ShieldPreferences.formatSpeed(value)
            }
        }

        switchBgPlay.setOnCheckedChangeListener { _, isChecked ->
            prefs.bgPlayEnabled = isChecked
        }

        btnApplyLogo.setOnClickListener {
            val clean = ShieldPreferences.sanitizeLogoText(etLogoText.text?.toString())
            prefs.logoText = clean
            etLogoText.setText(clean)
            updateBrandLogo()
            Toast.makeText(this, "Đã đổi logo thành $clean", Toast.LENGTH_SHORT).show()
        }

        dialog.show()
    }

    private fun buildPipParams(autoEnter: Boolean): PictureInPictureParams {
        return PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .setSeamlessResizeEnabled(true)
            .setAutoEnterEnabled(autoEnter)
            .build()
    }

    private fun updateAutoPipParams(isPlaying: Boolean) {
        if (!packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return
        try {
            setPictureInPictureParams(buildPipParams(isPlaying && isWatchExpanded))
        } catch (_: Exception) {
        }
    }

    private fun enterPipMode() {
        if (!packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return
        if (!isWatchExpanded) expandWatchOverlay(animated = false)
        try {
            enterPictureInPictureMode(buildPipParams(true))
        } catch (_: Exception) {
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        if (isInPictureInPictureMode) {
            browseContainer.visibility = View.GONE
            miniPlayerBar.visibility = View.GONE
            watchOverlay.visibility = View.VISIBLE
            watchDetailsContainer.visibility = View.GONE
            playerTopOverlay.visibility = View.GONE
            tvHoldSpeedPill.visibility = View.GONE
            tvLevelBadge.visibility = View.GONE
            btnUnlockScreen.visibility = View.GONE
            playerView.useController = false
            val lp = playerFrame.layoutParams as LinearLayout.LayoutParams
            lp.height = LinearLayout.LayoutParams.MATCH_PARENT
            lp.weight = 1f
            playerFrame.layoutParams = lp
        } else {
            playerView.useController = !isScreenLocked
            if (isWatchExpanded) {
                setFullscreenMode(isFullscreenVideo)
                if (!isScreenLocked) playerTopOverlay.visibility = View.VISIBLE
            } else {
                minimizeToMiniplayer()
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    isScreenLocked -> showUnlockButtonBriefly()
                    isFullscreenVideo -> setFullscreenMode(false)
                    isWatchExpanded -> animateMinimizeToMiniplayer()
                    rvSearchSuggestions.visibility == View.VISIBLE -> rvSearchSuggestions.visibility = View.GONE
                    searchBarRow.visibility == View.VISIBLE -> closeSearchBar(reloadHomeIfSearching = true)
                    currentTabId != R.id.nav_home -> bottomNav.selectedItemId = R.id.nav_home
                    prefs.bgPlayEnabled && (PlaybackService.sharedPlayer?.isPlaying == true) -> moveTaskToBack(true)
                    else -> {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        val url = intent?.data?.toString() ?: return
        val videoId = YouTubeRepository.extractVideoIdFromUrl(url) ?: return
        openVideo(
            VideoItem(
                videoId = videoId,
                title = "Đang tải video...",
                channelName = "YouTube",
                thumbnailUrl = "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
            )
        )
    }

    override fun onDestroy() {
        uiHandler.removeCallbacksAndMessages(null)
        mediaController?.removeListener(playerListener)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        super.onDestroy()
    }
}
