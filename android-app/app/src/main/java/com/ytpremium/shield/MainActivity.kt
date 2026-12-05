package com.ytpremium.shield

import android.Manifest
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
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
import kotlinx.coroutines.launch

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
    private lateinit var tvEmptyState: TextView
    private lateinit var btnEmptyAction: Button
    private lateinit var bottomNav: BottomNavigationView

    // Native Miniplayer bar
    private lateinit var miniPlayerBar: LinearLayout
    private lateinit var ivMiniThumb: ImageView
    private lateinit var tvMiniTitle: TextView
    private lateinit var tvMiniChannel: TextView
    private lateinit var btnMiniPlayPause: ImageButton
    private lateinit var btnMiniClose: ImageButton

    // Native Watch Overlay (PlayerView + Related Videos)
    private lateinit var watchOverlay: LinearLayout
    private lateinit var playerFrame: FrameLayout
    private lateinit var playerView: PlayerView
    private lateinit var playerLoading: ProgressBar
    private lateinit var watchDetailsContainer: LinearLayout
    private lateinit var tvWatchTitle: TextView
    private lateinit var tvWatchMeta: TextView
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

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null

    private var currentTabId: Int = R.id.nav_home
    private var activeSearchQuery: String? = null
    private var currentPlayback: ExtractedPlayback? = null
    private var currentQuality: QualityOption? = null
    private var isWatchExpanded: Boolean = false
    private var isFullscreenVideo: Boolean = false
    private var loadFeedJob: Job? = null
    private var loadVideoJob: Job? = null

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
        setupTopBar()
        setupFeedAndNav()
        setupWatchAndMiniplayer()
        setupBackNavigation()
        requestNotificationPermissionIfNeeded()
        updateBrandLogo()
        updateSignedInIndicator()

        connectMediaSessionService()
        loadCurrentTab()

        handleIncomingIntent(intent)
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
        tvEmptyState = findViewById(R.id.tvEmptyState)
        btnEmptyAction = findViewById(R.id.btnEmptyAction)
        bottomNav = findViewById(R.id.bottomNav)

        miniPlayerBar = findViewById(R.id.miniPlayerBar)
        ivMiniThumb = findViewById(R.id.ivMiniThumb)
        tvMiniTitle = findViewById(R.id.tvMiniTitle)
        tvMiniChannel = findViewById(R.id.tvMiniChannel)
        btnMiniPlayPause = findViewById(R.id.btnMiniPlayPause)
        btnMiniClose = findViewById(R.id.btnMiniClose)

        watchOverlay = findViewById(R.id.watchOverlay)
        playerFrame = findViewById(R.id.playerFrame)
        playerView = findViewById(R.id.playerView)
        playerLoading = findViewById(R.id.playerLoading)
        watchDetailsContainer = findViewById(R.id.watchDetailsContainer)
        tvWatchTitle = findViewById(R.id.tvWatchTitle)
        tvWatchMeta = findViewById(R.id.tvWatchMeta)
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

    private fun setupTopBar() {
        btnSearchOpen.setOnClickListener {
            brandRow.visibility = View.GONE
            searchBarRow.visibility = View.VISIBLE
            etSearch.requestFocus()
            val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT)
        }

        btnSearchBack.setOnClickListener {
            closeSearchBar(reloadHomeIfSearching = true)
        }

        val submitSearch = {
            val q = etSearch.text?.toString()?.trim().orEmpty()
            if (q.isNotEmpty()) {
                hideKeyboard()
                activeSearchQuery = q
                if (isWatchExpanded) minimizeToMiniplayer()
                loadSearchResults(q)
            }
        }

        btnSearchSubmit.setOnClickListener { submitSearch() }
        etSearch.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_SEARCH ||
                (event != null && event.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            ) {
                submitSearch()
                true
            } else {
                false
            }
        }

        btnSettings.setOnClickListener {
            showSettingsBottomSheet()
        }
    }

    private fun closeSearchBar(reloadHomeIfSearching: Boolean) {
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
        // Sync our on-video top bar (Minimize, Speed 4x, Quality, PiP, Fullscreen) with PlayerView's auto-hide controller!
        playerView.setControllerVisibilityListener(
            PlayerView.ControllerVisibilityListener { visibility ->
                if (!isInPictureInPictureMode) {
                    playerTopOverlay.visibility = visibility
                }
            }
        )

        btnPlayerMinimize.setOnClickListener {
            if (isFullscreenVideo) {
                setFullscreenMode(false)
            } else {
                minimizeToMiniplayer()
            }
        }

        btnPlayerSpeed.text = ShieldPreferences.formatSpeed(prefs.playbackSpeed)
        btnPlayerSpeed.setOnClickListener {
            showInVideoSpeedBottomSheet()
        }

        btnPlayerQuality.setOnClickListener {
            showQualityPickerDialog()
        }

        btnPlayerPip.setOnClickListener {
            enterPipMode()
        }

        btnPlayerFullscreen.setOnClickListener {
            setFullscreenMode(!isFullscreenVideo)
        }

        miniPlayerBar.setOnClickListener {
            expandWatchOverlay()
        }

        btnMiniPlayPause.setOnClickListener {
            val p = PlaybackService.sharedPlayer ?: mediaController ?: return@setOnClickListener
            if (p.isPlaying) p.pause() else p.play()
        }

        btnMiniClose.setOnClickListener {
            val p = PlaybackService.sharedPlayer ?: mediaController
            p?.pause()
            p?.clearMediaItems()
            currentPlayback = null
            miniPlayerBar.visibility = View.GONE
            watchOverlay.visibility = View.GONE
            isWatchExpanded = false
            updateAutoPipParams(false)
        }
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

    private fun openVideo(item: VideoItem) {
        prefs.recordLocalHistory(item)
        expandWatchOverlay()

        tvWatchTitle.text = item.title
        tvWatchMeta.text = listOf(item.channelName, item.metaText).filter { it.isNotBlank() }.joinToString(" • ")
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
                tvWatchMeta.text = listOf(extracted.channelName, extracted.viewCountText)
                    .filter { it.isNotBlank() }
                    .joinToString(" • ")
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

    private fun expandWatchOverlay() {
        isWatchExpanded = true
        miniPlayerBar.visibility = View.GONE
        watchOverlay.visibility = View.VISIBLE
        browseContainer.visibility = View.GONE
        btnPlayerSpeed.text = ShieldPreferences.formatSpeed(prefs.playbackSpeed)
    }

    private fun minimizeToMiniplayer() {
        if (isFullscreenVideo) setFullscreenMode(false)
        isWatchExpanded = false
        watchOverlay.visibility = View.GONE
        browseContainer.visibility = View.VISIBLE
        if (currentPlayback != null || PlaybackService.sharedPlayer?.mediaItemCount ?: 0 > 0) {
            miniPlayerBar.visibility = View.VISIBLE
        }
    }

    private fun setFullscreenMode(fullscreen: Boolean) {
        isFullscreenVideo = fullscreen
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

    private fun applySpeedToPlayer(speed: Float) {
        val clean = ShieldPreferences.clampSpeed(speed)
        prefs.playbackSpeed = clean
        PlaybackService.sharedPlayer?.playbackParameters = PlaybackParameters(clean, 1.0f)
        mediaController?.setPlaybackSpeed(clean)
        btnPlayerSpeed.text = ShieldPreferences.formatSpeed(clean)
        btnPlayerSpeed.isSelected = clean != 1.0f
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
            chips.forEach { (b, v) -> b.isSelected = kotlin.math.abs(v - clean) < 0.01f }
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
                tvAccountStatus.text = "Đã đăng nhập tài khoản Google (Đề xuất & Kênh đăng ký)"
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
        if (!isWatchExpanded) expandWatchOverlay()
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
            playerView.useController = false
            val lp = playerFrame.layoutParams as LinearLayout.LayoutParams
            lp.height = LinearLayout.LayoutParams.MATCH_PARENT
            lp.weight = 1f
            playerFrame.layoutParams = lp
        } else {
            playerView.useController = true
            if (isWatchExpanded) {
                setFullscreenMode(isFullscreenVideo)
                playerTopOverlay.visibility = View.VISIBLE
            } else {
                minimizeToMiniplayer()
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    isFullscreenVideo -> setFullscreenMode(false)
                    isWatchExpanded -> minimizeToMiniplayer()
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

    override fun onStop() {
        super.onStop()
        if (!prefs.bgPlayEnabled && !isInPictureInPictureMode) {
            PlaybackService.sharedPlayer?.pause()
        }
    }

    override fun onDestroy() {
        mediaController?.removeListener(playerListener)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        super.onDestroy()
    }
}
