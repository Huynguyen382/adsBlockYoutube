package com.ytpremium.shield

import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import java.io.IOException
import java.util.concurrent.TimeUnit

class OkHttpNewPipeDownloader(
    private val prefs: ShieldPreferences
) : Downloader() {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .readTimeout(30, TimeUnit.SECONDS)
        .connectTimeout(20, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    @Throws(IOException::class, ReCaptchaException::class)
    override fun execute(request: Request): Response {
        val url = request.url()
        val dataToSend = request.dataToSend()
        val body = if (dataToSend != null) {
            dataToSend.toRequestBody(null)
        } else if (request.httpMethod().equals("POST", ignoreCase = true)) {
            ByteArray(0).toRequestBody("application/json".toMediaTypeOrNull())
        } else {
            null
        }

        val reqBuilder = okhttp3.Request.Builder()
            .method(request.httpMethod(), body)
            .url(url)
            .header("User-Agent", USER_AGENT)

        for ((headerName, headerValues) in request.headers()) {
            reqBuilder.removeHeader(headerName)
            for (value in headerValues) {
                reqBuilder.addHeader(headerName, value)
            }
        }

        val savedCookie = prefs.googleCookie
        if (savedCookie.isNotBlank() && url.contains("youtube.com")) {
            reqBuilder.header("Cookie", savedCookie)
        }

        client.newCall(reqBuilder.build()).execute().use { resp ->
            if (resp.code == 429) {
                throw ReCaptchaException("reCaptcha Challenge requested", url)
            }
            val bodyStr = resp.body?.string().orEmpty()
            val latestUrl = resp.request.url.toString()
            return Response(
                resp.code,
                resp.message,
                resp.headers.toMultimap(),
                bodyStr,
                latestUrl
            )
        }
    }

    companion object {
        const val USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    }
}
