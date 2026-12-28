package com.vuenative.core

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class DeviceInfoModuleTest {
    @Test
    fun snapshotIncludesTheAppVersionAndBuild() {
        val context: Context = ApplicationProvider.getApplicationContext()
        val info = shadowOf(context.packageManager).getInternalMutablePackageInfo(context.packageName)
        info.versionName = "1.4.0"
        info.longVersionCode = 57

        val snapshot = DeviceInfoModule.snapshot(context)

        assertEquals("1.4.0", snapshot["appVersion"])
        assertEquals("57", snapshot["buildNumber"])
    }
}
