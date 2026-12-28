package com.vuenative.core

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AudioModuleTest {
    private lateinit var context: Context
    private lateinit var bridge: NativeBridge
    private lateinit var module: AudioModule
    private val events = mutableListOf<Pair<String, Map<String, Any>>>()

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        bridge = NativeBridge(context)
        module = AudioModule()
        module.initialize(context, bridge)
        module.eventObserver = { name, payload -> events.add(name to payload) }
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(CLIP), ShadowMediaPlayer.MediaInfo(2000, 0))
    }

    @After
    fun tearDown() {
        module.destroy()
    }

    private fun call(method: String, vararg args: Any?): Any? {
        var result: Any? = null
        module.invoke(method, args.toList(), bridge) { value, _ -> result = value }
        shadowOf(Looper.getMainLooper()).idle()
        return result
    }

    private fun play(playId: Int = 1) = call("play", CLIP, mapOf("playId" to playId))

    private fun isPlaying() = (call("getStatus") as Map<*, *>)["isPlaying"]

    private fun audioManager() = shadowOf(context.getSystemService(Context.AUDIO_SERVICE) as AudioManager)

    private fun changeFocus(change: Int) {
        audioManager().lastAudioFocusRequest.listener.onAudioFocusChange(change)
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun interruptions() = events.filter { it.first == "audio:interrupted" }.map { it.second }

    @Test
    fun transientFocusLossPausesAndReportsBeganThenEnded() {
        play(playId = 5)
        changeFocus(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
        assertEquals(false, isPlaying())
        changeFocus(AudioManager.AUDIOFOCUS_GAIN)

        assertEquals(listOf("began", "ended"), interruptions().map { it["state"] })
        assertEquals(5, interruptions().first()["playId"])
        assertEquals(false, isPlaying())
    }

    @Test
    fun becomingNoisyPausesPlayback() {
        play()
        context.sendBroadcast(Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        shadowOf(Looper.getMainLooper()).idle()

        assertEquals(false, isPlaying())
        assertEquals(listOf("routeChange"), interruptions().map { it["reason"] })
    }

    @Test
    fun deactivateRefusesWhilePlayingAndAbandonsFocusAfterStop() {
        play()
        assertEquals(mapOf("deactivated" to false), call("deactivate"))
        assertNull(audioManager().lastAbandonedAudioFocusRequest)

        call("stop")
        assertEquals(mapOf("deactivated" to true), call("deactivate"))
        assertEquals(
            audioManager().lastAudioFocusRequest.audioFocusRequest,
            audioManager().lastAbandonedAudioFocusRequest
        )
    }

    @Test
    fun focusIsKeptBetweenBackToBackClipsAndReturnedAfterwards() {
        play()
        call("stop")
        play(playId = 2)
        shadowOf(Looper.getMainLooper()).idleFor(400, TimeUnit.MILLISECONDS)
        assertNull(audioManager().lastAbandonedAudioFocusRequest)

        call("stop")
        shadowOf(Looper.getMainLooper()).idleFor(600, TimeUnit.MILLISECONDS)
        assertEquals(
            audioManager().lastAudioFocusRequest.audioFocusRequest,
            audioManager().lastAbandonedAudioFocusRequest
        )
    }

    @Test
    fun pauseDuringAnInterruptionIsNotUndoneByItsEnd() {
        play()
        changeFocus(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
        call("pause")
        changeFocus(AudioManager.AUDIOFOCUS_GAIN)

        assertEquals(false, interruptions().last()["shouldResume"])
    }

    @Test
    fun aClipIsNotStartedWhenFocusIsDenied() {
        audioManager().setNextFocusRequestResponse(AudioManager.AUDIOFOCUS_REQUEST_FAILED)

        assertEquals(mapOf("cancelled" to true), play(playId = 4))
        assertEquals(false, isPlaying())
        assertEquals(listOf(4), interruptions().map { it["playId"] })
    }

    @Test
    fun aSlowNextClipDoesNotLoseFocusToThePendingRelease() {
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(SLOW), ShadowMediaPlayer.MediaInfo(2000, 60_000))
        play()
        call("stop")
        call("play", SLOW)
        shadowOf(Looper.getMainLooper()).idleFor(600, TimeUnit.MILLISECONDS)

        assertNull(audioManager().lastAbandonedAudioFocusRequest)
    }

    @Test
    fun aPlayStillPreparingResolvesCancelledWhenStopped() {
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(SLOW), ShadowMediaPlayer.MediaInfo(2000, 60_000))
        var result: Any? = null
        module.invoke("play", listOf(SLOW), bridge) { value, _ -> result = value }
        shadowOf(Looper.getMainLooper()).idle()
        call("stop")

        assertEquals(mapOf("cancelled" to true), result)
    }

    private companion object {
        const val CLIP = "/clips/a.mp3"
        const val SLOW = "/clips/slow.mp3"
    }
}
