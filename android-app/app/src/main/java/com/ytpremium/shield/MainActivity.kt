package com.ytpremium.shield

import android.Manifest
import android.annotation.SuppressLint
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.slider.Slider
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: ShieldPreferences
    private lateinit var mainContentArea: FrameLayout
    private lateinit var webView: BgPlayWebView
    private lateinit var browseWebView: BgPlayWebView
    private lateinit var miniPlayerBar: LinearLayout
    private lateinit var miniPlayerVideoSlot: FrameLayout
    private lateinit var miniPlayerInfo: LinearLayout
    private lateinit var tvMiniTitle: TextView
    private lateinit var tvMiniAuthor: TextView
    private lateinit var btnMiniPlayPause: ImageButton
    private lateinit var btnMiniClose: ImageButton
    private lateinit var fullscreenContainer: FrameLayout

    private var shieldJsSource: String = ""
    private var documentStartSupported: Boolean = false
    private var browseWebViewInitialized: Boolean = false
    private var isMiniplayerActive: Boolean = false
    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    private var currentTitle: String = "YouTube Premium"
    private var currentAuthor: String = "YouTube"
    private var isMediaPlaying: Boolean = false

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* Optional */ }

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

        prefs = ShieldPreferences(this)
        mainContentArea = findViewById(R.id.mainContentArea)
        webView = findViewById(R.id.webView)
        browseWebView = findViewById(R.id.browseWebView)
        miniPlayerBar = findViewById(R.id.miniPlayerBar)
        miniPlayerVideoSlot = findViewById(R.id.miniPlayerVideoSlot)
        miniPlayerInfo = findViewById(R.id.miniPlayerInfo)
        tvMiniTitle = findViewById(R.id.tvMiniTitle)
        tvMiniAuthor = findViewById(R.id.tvMiniAuthor)
        btnMiniPlayPause = findViewById(R.id.btnMiniPlayPause)
        btnMiniClose = findViewById(R.id.btnMiniClose)
        fullscreenContainer = findViewById(R.id.fullscreenContainer)

        shieldJsSource = assets.open("yt_shield.js").bufferedReader().use { it.readText() }
        documentStartSupported = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

        requestNotificationPermissionIfNeeded()
        setupPrimaryWebView()
        setupMiniplayerControls()
        setupBackNavigation()
        setupMediaServiceBridge()

        val initialUrl = extractYouTubeUrl(intent) ?: MOBILE_YOUTUBE_URL
        webView.loadUrl(initialUrl)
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

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureCommonWebView(target: BgPlayWebView) {
        target.bgPlayEnabled = prefs.bgPlayEnabled
        target.setBackgroundColor(Color.parseColor("#0F0F0F"))

        target.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
            javaScriptCanOpenWindowsAutomatically = true
            userAgentString = cleanUserAgentForGoogleLogin(userAgentString)
        }

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(target, true)
        }

        target.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        if (documentStartSupported) {
            WebViewCompat.addDocumentStartJavaScript(
                target,
                shieldJsSource,
                setOf(
                    "https://m.youtube.com",
                    "https://www.youtube.com",
                    "https://music.youtube.com",
                    "https://youtube.com"
                )
            )
        }
    }

    private fun setupPrimaryWebView() {
        configureCommonWebView(webView)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                if (prefs.adblockEnabled) {
                    val url = request?.url?.toString()
                    if (AdBlockInterceptor.shouldBlockUrl(url)) {
                        prefs.incrementBlocked(1)
                        return AdBlockInterceptor.emptyBlockedResponse()
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                val rawUrl = uri.toString()

                if (isOpenAppRedirect(scheme, rawUrl)) return true

                val host = uri.host?.lowercase().orEmpty()
                if (isAllowedInWebViewHost(host)) return false

                if (scheme == "http" || scheme == "https") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                    }
                }
                return true
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!documentStartSupported && view != null && isYouTubePageUrl(url)) {
                    view.evaluateJavascript(shieldJsSource, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                CookieManager.getInstance().flush()
                if (isYouTubePageUrl(url)) {
                    pushConfigToWebView(webView)
                    if (isMiniplayerActive || isInPictureInPictureMode) {
                        setWebViewVideoOnlyMode(true)
                    }
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) return
                if (customFullscreenView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                if (isMiniplayerActive) {
                    expandMiniplayer()
                }
                customFullscreenView = view
                customViewCallback = callback
                fullscreenContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                )
                fullscreenContainer.visibility = View.VISIBLE
                mainContentArea.visibility = View.GONE
                setSystemBarsVisible(false)
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            }

            override fun onHideCustomView() {
                exitFullscreenVideo()
            }
        }
    }

    private fun ensureBrowseWebViewInitialized() {
        if (browseWebViewInitialized) return
        browseWebViewInitialized = true
        configureCommonWebView(browseWebView)

        browseWebView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                if (prefs.adblockEnabled) {
                    val url = request?.url?.toString()
                    if (AdBlockInterceptor.shouldBlockUrl(url)) {
                        prefs.incrementBlocked(1)
                        return AdBlockInterceptor.emptyBlockedResponse()
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                val rawUrl = uri.toString()

                if (isOpenAppRedirect(scheme, rawUrl)) return true

                // If user taps a video while browsing in miniplayer mode, open it in main full-screen player!
                if (isMiniplayerActive && isWatchOrShortsUrl(rawUrl)) {
                    runOnUiThread {
                        expandMiniplayer()
                        webView.loadUrl(rawUrl)
                    }
                    return true
                }

                val host = uri.host?.lowercase().orEmpty()
                if (isAllowedInWebViewHost(host)) return false

                if (scheme == "http" || scheme == "https") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                    }
                }
                return true
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                // Catch SPA navigation inside m.youtube.com when user clicks a video card in browseWebView
                if (isMiniplayerActive && !isReload && isWatchOrShortsUrl(url)) {
                    runOnUiThread {
                        if (browseWebView.canGoBack()) {
                            browseWebView.goBack()
                        }
                        expandMiniplayer()
                        webView.loadUrl(url!!)
                    }
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!documentStartSupported && view != null && isYouTubePageUrl(url)) {
                    view.evaluateJavascript(shieldJsSource, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (isYouTubePageUrl(url)) {
                    pushConfigToWebView(browseWebView)
                }
            }
        }
    }

    private fun setupMiniplayerControls() {
        miniPlayerInfo.setOnClickListener {
            expandMiniplayer()
        }
        miniPlayerVideoSlot.setOnClickListener {
            expandMiniplayer()
        }
        btnMiniPlayPause.setOnClickListener {
            val cmd = if (isMediaPlaying) "pause" else "play"
            webView.evaluateJavascript("window.__ytpAndroidControl && window.__ytpAndroidControl('$cmd');", null)
        }
        btnMiniClose.setOnClickListener {
            closeMiniplayerAndKeepBrowse()
        }
    }

    private fun enterMiniplayer(openSearch: Boolean = false) {
        if (isMiniplayerActive || isInPictureInPictureMode) return
        if (customFullscreenView != null) {
            exitFullscreenVideo()
        }

        ensureBrowseWebViewInitialized()
        isMiniplayerActive = true

        // Reparent primary webView into the 120dp x 68dp miniplayer slot without reloading or pausing video!
        (webView.parent as? ViewGroup)?.removeView(webView)
        miniPlayerVideoSlot.removeAllViews()
        miniPlayerVideoSlot.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setWebViewVideoOnlyMode(true)
        updateMiniplayerBarUi()
        miniPlayerBar.visibility = View.VISIBLE

        browseWebView.visibility = View.VISIBLE
        val targetBrowseUrl = if (openSearch) {
            "$MOBILE_YOUTUBE_URL/results?search_query="
        } else {
            MOBILE_YOUTUBE_URL
        }
        val currentBrowseUrl = browseWebView.url.orEmpty()
        if (currentBrowseUrl.isBlank() || isWatchOrShortsUrl(currentBrowseUrl) || openSearch) {
            browseWebView.loadUrl(targetBrowseUrl)
        }
    }

    private fun expandMiniplayer() {
        if (!isMiniplayerActive) return
        isMiniplayerActive = false

        miniPlayerBar.visibility = View.GONE
        browseWebView.visibility = View.GONE

        (webView.parent as? ViewGroup)?.removeView(webView)
        mainContentArea.addView(
            webView,
            0,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        if (!isInPictureInPictureMode) {
            setWebViewVideoOnlyMode(false)
        }
    }

    private fun closeMiniplayerAndKeepBrowse() {
        if (!isMiniplayerActive) return
        val browseUrl = browseWebView.url?.takeIf { isYouTubePageUrl(it) } ?: MOBILE_YOUTUBE_URL
        webView.evaluateJavascript("window.__ytpAndroidControl && window.__ytpAndroidControl('pause');", null)
        expandMiniplayer()
        webView.loadUrl(browseUrl)
    }

    private fun updateMiniplayerBarUi() {
        tvMiniTitle.text = currentTitle
        tvMiniAuthor.text = currentAuthor
        btnMiniPlayPause.setImageResource(
            if (isMediaPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        )
    }

    private fun setWebViewVideoOnlyMode(enabled: Boolean) {
        webView.evaluateJavascript(
            "window.__ytpAndroidSetVideoOnlyMode && window.__ytpAndroidSetVideoOnlyMode($enabled);",
            null
        )
    }

    private fun exitFullscreenVideo() {
        val view = customFullscreenView ?: return
        fullscreenContainer.removeView(view)
        fullscreenContainer.visibility = View.GONE
        customFullscreenView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        mainContentArea.visibility = View.VISIBLE
        setSystemBarsVisible(true)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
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

    private fun showControlBottomSheet() {
        val dialog = BottomSheetDialog(this, R.style.Theme_ShieldBottomSheet)
        val sheetView = LayoutInflater.from(this).inflate(R.layout.dialog_controls, null)
        dialog.setContentView(sheetView)

        val tvSpeedValue = sheetView.findViewById<TextView>(R.id.tvSpeedValue)
        val sliderSpeed = sheetView.findViewById<Slider>(R.id.sliderSpeed)
        val switchAdblock = sheetView.findViewById<MaterialSwitch>(R.id.switchAdblock)
        val switchBgPlay = sheetView.findViewById<MaterialSwitch>(R.id.switchBgPlay)
        val switchLogo = sheetView.findViewById<MaterialSwitch>(R.id.switchLogo)
        val etLogoText = sheetView.findViewById<EditText>(R.id.etLogoText)
        val tvBlockedStats = sheetView.findViewById<TextView>(R.id.tvBlockedStats)
        val btnApplyLogo = sheetView.findViewById<Button>(R.id.btnApplyLogo)
        val btnEnterPip = sheetView.findViewById<Button>(R.id.btnEnterPip)

        val presetButtons = listOf(
            sheetView.findViewById<Button>(R.id.btnSpeed1) to 1.0f,
            sheetView.findViewById<Button>(R.id.btnSpeed15) to 1.5f,
            sheetView.findViewById<Button>(R.id.btnSpeed2) to 2.0f,
            sheetView.findViewById<Button>(R.id.btnSpeed25) to 2.5f,
            sheetView.findViewById<Button>(R.id.btnSpeed3) to 3.0f,
            sheetView.findViewById<Button>(R.id.btnSpeed4) to 4.0f
        )

        fun syncSpeedUi(speed: Float) {
            val clean = ShieldPreferences.clampSpeed(speed)
            tvSpeedValue.text = ShieldPreferences.formatSpeed(clean)
            if (sliderSpeed.value != clean) {
                sliderSpeed.value = clean
            }
            presetButtons.forEach { (btn, presetVal) ->
                btn.isSelected = kotlin.math.abs(presetVal - clean) < 0.01f
            }
        }

        syncSpeedUi(prefs.playbackSpeed)
        switchAdblock.isChecked = prefs.adblockEnabled
        switchBgPlay.isChecked = prefs.bgPlayEnabled
        switchLogo.isChecked = prefs.logoEnabled
        etLogoText.setText(prefs.logoText)
        tvBlockedStats.text = "Đã chặn: ${prefs.blockedCount} quảng cáo"

        sliderSpeed.addOnChangeListener { _, value, fromUser ->
            if (fromUser) {
                prefs.playbackSpeed = value
                syncSpeedUi(value)
                pushConfigToAllWebViews()
            }
        }

        presetButtons.forEach { (btn, presetVal) ->
            btn.setOnClickListener {
                prefs.playbackSpeed = presetVal
                syncSpeedUi(presetVal)
                pushConfigToAllWebViews()
            }
        }

        switchAdblock.setOnCheckedChangeListener { _, isChecked ->
            prefs.adblockEnabled = isChecked
            pushConfigToAllWebViews()
        }

        switchBgPlay.setOnCheckedChangeListener { _, isChecked ->
            prefs.bgPlayEnabled = isChecked
            webView.bgPlayEnabled = isChecked
            browseWebView.bgPlayEnabled = isChecked
            if (!isChecked) {
                MediaPlaybackService.stop(this)
            }
            pushConfigToAllWebViews()
        }

        switchLogo.setOnCheckedChangeListener { _, isChecked ->
            prefs.logoEnabled = isChecked
            pushConfigToAllWebViews()
        }

        btnApplyLogo.setOnClickListener {
            val sanitized = ShieldPreferences.sanitizeLogoText(etLogoText.text?.toString())
            prefs.logoText = sanitized
            etLogoText.setText(sanitized)
            pushConfigToAllWebViews()
        }

        btnEnterPip.setOnClickListener {
            dialog.dismiss()
            enterPipMode()
        }

        dialog.show()
    }

    private fun enterPipMode() {
        if (!packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return
        if (isMiniplayerActive) {
            expandMiniplayer()
        }
        // Isolate clean 16:9 video BEFORE shrinking into PiP window so no webpage header/comments appear!
        setWebViewVideoOnlyMode(true)
        val params = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .setSeamlessResizeEnabled(true)
            .build()
        try {
            enterPictureInPictureMode(params)
        } catch (_: Exception) {
            setWebViewVideoOnlyMode(false)
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        if (isInPictureInPictureMode) {
            miniPlayerBar.visibility = View.GONE
            browseWebView.visibility = View.GONE
            setWebViewVideoOnlyMode(true)
        } else if (!isMiniplayerActive) {
            setWebViewVideoOnlyMode(false)
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    customFullscreenView != null -> exitFullscreenVideo()
                    isMiniplayerActive && browseWebView.canGoBack() -> browseWebView.goBack()
                    isMiniplayerActive -> expandMiniplayer()
                    isWatchOrShortsUrl(webView.url) && isMediaPlaying -> enterMiniplayer(false)
                    webView.canGoBack() -> webView.goBack()
                    prefs.bgPlayEnabled && isMediaPlaying -> moveTaskToBack(true)
                    else -> {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    private fun setupMediaServiceBridge() {
        MediaPlaybackService.commandListener = { cmd ->
            runOnUiThread {
                val js = when (cmd) {
                    MediaPlaybackService.CMD_PLAY -> "window.__ytpAndroidControl && window.__ytpAndroidControl('play');"
                    MediaPlaybackService.CMD_PAUSE -> "window.__ytpAndroidControl && window.__ytpAndroidControl('pause');"
                    MediaPlaybackService.CMD_SEEK_BACK -> "window.__ytpAndroidControl && window.__ytpAndroidControl('seek', -10);"
                    MediaPlaybackService.CMD_SEEK_FORWARD -> "window.__ytpAndroidControl && window.__ytpAndroidControl('seek', 10);"
                    else -> null
                }
                if (js != null) {
                    webView.evaluateJavascript(js, null)
                }
            }
        }
    }

    private fun buildConfigJson(): String {
        return JSONObject().apply {
            put("adblockEnabled", prefs.adblockEnabled)
            put("bgPlayEnabled", prefs.bgPlayEnabled)
            put("speed", prefs.playbackSpeed.toDouble())
            put("logoEnabled", prefs.logoEnabled)
            put("logoText", prefs.logoText)
        }.toString()
    }

    private fun pushConfigToWebView(target: WebView) {
        val json = buildConfigJson()
        val js = "window.__ytpAndroidUpdateConfig && window.__ytpAndroidUpdateConfig($json);"
        target.evaluateJavascript(js, null)
    }

    private fun pushConfigToAllWebViews() {
        pushConfigToWebView(webView)
        if (browseWebViewInitialized) {
            pushConfigToWebView(browseWebView)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val url = extractYouTubeUrl(intent)
        if (!url.isNullOrBlank()) {
            if (isMiniplayerActive) expandMiniplayer()
            webView.loadUrl(url)
        }
    }

    private fun extractYouTubeUrl(intent: Intent?): String? {
        val data: Uri = intent?.data ?: return null
        val host = data.host?.lowercase().orEmpty()
        return if (host.endsWith("youtube.com") || host == "youtu.be") {
            data.toString()
        } else {
            null
        }
    }

    override fun onPause() {
        super.onPause()
        // Never call webView.onPause() here — Android PiP calls onPause() while video is visible!
        if (prefs.bgPlayEnabled && isMediaPlaying) {
            MediaPlaybackService.updatePlayback(this, currentTitle, currentAuthor, true)
        }
    }

    override fun onStop() {
        super.onStop()
        // Only pause WebView in onStop() when BOTH background play is OFF AND not in PiP mode
        if (!prefs.bgPlayEnabled && !isInPictureInPictureMode) {
            webView.onPause()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
        webView.bgPlayEnabled = prefs.bgPlayEnabled
        if (browseWebViewInitialized) {
            browseWebView.onResume()
            browseWebView.bgPlayEnabled = prefs.bgPlayEnabled
        }
    }

    override fun onDestroy() {
        MediaPlaybackService.commandListener = null
        MediaPlaybackService.stop(this)
        webView.destroy()
        if (browseWebViewInitialized) {
            browseWebView.destroy()
        }
        super.onDestroy()
    }

    inner class AndroidBridge {

        @JavascriptInterface
        fun getConfigJson(): String = buildConfigJson()

        @JavascriptInterface
        fun onAdBlocked(count: Int) {
            prefs.incrementBlocked(count)
        }

        @JavascriptInterface
        fun onSpeedChanged(speed: Float) {
            prefs.playbackSpeed = speed
        }

        @JavascriptInterface
        fun openNativeSettings() {
            runOnUiThread {
                showControlBottomSheet()
            }
        }

        @JavascriptInterface
        fun enterMiniplayer(openSearch: Boolean) {
            runOnUiThread {
                this@MainActivity.enterMiniplayer(openSearch)
            }
        }

        @JavascriptInterface
        fun enterSystemPip() {
            runOnUiThread {
                enterPipMode()
            }
        }

        @JavascriptInterface
        fun onMediaStateChanged(title: String?, author: String?, playing: Boolean) {
            currentTitle = title?.takeIf { it.isNotBlank() } ?: currentTitle
            currentAuthor = author?.takeIf { it.isNotBlank() } ?: currentAuthor
            isMediaPlaying = playing
            runOnUiThread {
                if (isMiniplayerActive) {
                    updateMiniplayerBarUi()
                }
                if (prefs.bgPlayEnabled) {
                    MediaPlaybackService.updatePlayback(
                        this@MainActivity,
                        currentTitle,
                        currentAuthor,
                        playing
                    )
                }
            }
        }
    }

    companion object {
        private const val MOBILE_YOUTUBE_URL = "https://m.youtube.com"
        private val GOOGLE_DOMAIN_REGEX = Regex("(^|\\.)google\\.[a-z.]+$")

        internal fun cleanUserAgentForGoogleLogin(rawUa: String): String {
            return rawUa
                .replace("; wv", "")
                .replace(Regex("\\s*Version/\\d+(?:\\.\\d+)*"), "")
                .replace(Regex("\\s{2,}"), " ")
                .trim()
        }

        internal fun isOpenAppRedirect(scheme: String, rawUrl: String): Boolean {
            if (scheme == "intent" || scheme == "vnd.youtube" || scheme == "vnd.youtube.launch" || scheme == "market") {
                return true
            }
            val lower = rawUrl.lowercase()
            if (lower.contains("play.google.com/store/apps/details") && lower.contains("com.google.android.youtube")) {
                return true
            }
            return false
        }

        internal fun isAllowedInWebViewHost(host: String): Boolean {
            if (host.isEmpty()) return false
            return host == "youtube.com" ||
                host.endsWith(".youtube.com") ||
                host == "youtu.be" ||
                GOOGLE_DOMAIN_REGEX.containsMatchIn(host) ||
                host.endsWith(".googleapis.com") ||
                host.endsWith(".gstatic.com") ||
                host.endsWith(".googleusercontent.com")
        }

        internal fun isWatchOrShortsUrl(url: String?): Boolean {
            if (url.isNullOrBlank()) return false
            val lower = url.lowercase()
            return lower.contains("/watch?") || lower.contains("/shorts/")
        }

        private fun isYouTubePageUrl(url: String?): Boolean {
            if (url.isNullOrBlank()) return false
            val host = try {
                Uri.parse(url).host?.lowercase().orEmpty()
            } catch (_: Exception) {
                ""
            }
            return host == "youtube.com" || host.endsWith(".youtube.com")
        }
    }
}
