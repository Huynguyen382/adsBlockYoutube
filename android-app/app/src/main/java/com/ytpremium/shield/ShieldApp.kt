package com.ytpremium.shield

import android.app.Application
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.localization.ContentCountry
import org.schabi.newpipe.extractor.localization.Localization

class ShieldApp : Application() {

    lateinit var prefs: ShieldPreferences
        private set

    lateinit var repository: YouTubeRepository
        private set

    override fun onCreate() {
        super.onCreate()
        prefs = ShieldPreferences(this)
        val downloader = OkHttpNewPipeDownloader(prefs)
        NewPipe.init(downloader, Localization("vi", "VN"), ContentCountry("VN"))
        repository = YouTubeRepository(prefs)
    }
}
