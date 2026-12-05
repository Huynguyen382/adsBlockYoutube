package com.ytpremium.shield

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ImageButton
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowInsetsControllerCompat

/**
 * One-time Google Sign-In screen that captures the user's YouTube session cookie locally
 * (never sent anywhere except directly to youtube.com) to power personalized Home/Subscriptions/History.
 */
class GoogleLoginActivity : AppCompatActivity() {

    private lateinit var prefs: ShieldPreferences
    private lateinit var loginWebView: WebView
    private var completed: Boolean = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.parseColor("#0F0F0F")
        WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightStatusBars = false
        setContentView(R.layout.activity_google_login)

        prefs = (application as ShieldApp).prefs
        loginWebView = findViewById(R.id.loginWebView)
        findViewById<ImageButton>(R.id.btnCloseLogin).setOnClickListener {
            setResult(Activity.RESULT_CANCELED)
            finish()
        }

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(loginWebView, true)
        }

        loginWebView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            javaScriptCanOpenWindowsAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = cleanUserAgentForGoogleLogin(userAgentString)
        }

        loginWebView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url?.toString().orEmpty()
                if (url.startsWith("intent://") || url.startsWith("vnd.youtube://")) {
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                CookieManager.getInstance().flush()
                checkAndSaveCookies(url)
            }
        }

        loginWebView.loadUrl(GOOGLE_YT_LOGIN_URL)
    }

    private fun checkAndSaveCookies(currentUrl: String?) {
        if (completed) return
        val url = currentUrl.orEmpty()
        if (!url.contains("youtube.com")) return

        val cm = CookieManager.getInstance()
        val wwwCookies = cm.getCookie("https://www.youtube.com").orEmpty()
        val mCookies = cm.getCookie("https://m.youtube.com").orEmpty()
        val merged = mergeCookies(wwwCookies, mCookies)
        if (ShieldPreferences.hasCompleteAuthSession(merged)) {
            completed = true
            prefs.googleCookie = merged
            cm.flush()
            Toast.makeText(this, "Đăng nhập tài khoản Google thành công!", Toast.LENGTH_SHORT).show()
            setResult(Activity.RESULT_OK)
            finish()
        }
    }

    private fun mergeCookies(primary: String, secondary: String): String {
        val map = linkedMapOf<String, String>()
        map.putAll(ShieldPreferences.parseCookies(secondary))
        map.putAll(ShieldPreferences.parseCookies(primary))
        return map.entries.joinToString("; ") { "${it.key}=${it.value}" }
    }

    override fun onDestroy() {
        loginWebView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val GOOGLE_YT_LOGIN_URL =
            "https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2F"

        internal fun cleanUserAgentForGoogleLogin(rawUa: String): String {
            return rawUa
                .replace("; wv", "")
                .replace(Regex("\\s*Version/\\d+(?:\\.\\d+)*"), "")
                .replace(Regex("\\s{2,}"), " ")
                .trim()
        }
    }
}
