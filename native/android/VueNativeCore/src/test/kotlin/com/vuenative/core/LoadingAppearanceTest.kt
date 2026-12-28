package com.vuenative.core

import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.view.ViewGroup
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

class WhiteLoadingActivity : VueNativeActivity() {
    override fun getBundleAssetPath(): String = "missing.js"

    override fun readEmbeddedBundle(): String = ""

    override fun getLoadingBackgroundColor(): Int = Color.WHITE
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LoadingAppearanceTest {
    @Test
    fun loadingBackgroundColorIsApplied() {
        val controller = Robolectric.buildActivity(WhiteLoadingActivity::class.java)
        controller.get().setTheme(androidx.appcompat.R.style.Theme_AppCompat)
        try {
            controller.create()
            val content = controller.get().findViewById<ViewGroup>(android.R.id.content)
            assertEquals(Color.WHITE, (content.getChildAt(0).background as ColorDrawable).color)
        } finally {
            controller.destroy()
        }
    }

    @Test
    fun colorSchemeScriptFollowsTheNightMode() {
        val runtime = JSRuntime(ApplicationProvider.getApplicationContext())
        val night = Configuration().apply { uiMode = Configuration.UI_MODE_NIGHT_YES }
        assertEquals("globalThis.__VN_colorScheme='dark';", runtime.colorSchemeScript(night))
        assertEquals("globalThis.__VN_colorScheme='light';", runtime.colorSchemeScript(Configuration()))
    }
}
