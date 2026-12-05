# Keep JS interface methods callable from WebView
-keepclassmembers class com.ytpremium.shield.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
