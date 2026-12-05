package com.ytpremium.shield

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class SearchSuggestionsClient {

    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .build()

    fun fetchSuggestions(query: String): List<String> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return emptyList()
        val encoded = URLEncoder.encode(trimmed, "UTF-8")
        val url = "https://suggestqueries-clients6.youtube.com/complete/search?client=firefox&ds=yt&hl=vi&gl=VN&q=$encoded"
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", OkHttpNewPipeDownloader.USER_AGENT)
            .build()
        return try {
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return emptyList()
                parseSuggestionsJson(resp.body?.string().orEmpty())
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    companion object {
        internal fun parseSuggestionsJson(raw: String): List<String> {
            if (raw.isBlank()) return emptyList()
            return try {
                val root = JSONArray(raw)
                if (root.length() < 2) return emptyList()
                val arr = root.optJSONArray(1) ?: return emptyList()
                val out = mutableListOf<String>()
                for (i in 0 until arr.length()) {
                    val item = arr.optString(i).trim()
                    if (item.isNotEmpty()) out.add(item)
                }
                out.take(10)
            } catch (_: Exception) {
                emptyList()
            }
        }
    }
}
