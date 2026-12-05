package com.ytpremium.shield

import android.content.Context
import android.util.AttributeSet
import android.view.View
import android.webkit.WebView

/**
 * Custom WebView that keeps HTML5 media playback running seamlessly when the user
 * turns off the screen or switches to another app on Android 12+.
 */
class BgPlayWebView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = android.R.attr.webViewStyle
) : WebView(context, attrs, defStyleAttr) {

    @Volatile
    var bgPlayEnabled: Boolean = true

    override fun onWindowVisibilityChanged(visibility: Int) {
        if (bgPlayEnabled && visibility != View.VISIBLE) {
            super.onWindowVisibilityChanged(View.VISIBLE)
        } else {
            super.onWindowVisibilityChanged(visibility)
        }
    }
}
