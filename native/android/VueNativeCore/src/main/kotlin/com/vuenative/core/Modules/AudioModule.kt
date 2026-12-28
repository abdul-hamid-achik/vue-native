package com.vuenative.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import java.io.File
import java.util.UUID

/**
 * AudioModule — backs the useAudio() composable.
 *
 * Playback: MediaPlayer (play, pause, resume, stop, seek, setVolume)
 * Recording: MediaRecorder (startRecording, stopRecording, pauseRecording, resumeRecording)
 * Events: audio:progress, audio:complete, audio:error, audio:interrupted
 *
 * `play()` echoes `options.playId` in its events and resolves `{ cancelled: true }`
 * when a later play()/stop() supersedes it while it is still preparing.
 *
 * Audio focus: `play()` takes transient focus (other apps' audio pauses) and gives it
 * back shortly after the clip ends or is stopped, so back-to-back clips keep it.
 * `deactivate()` gives it back at once. Losing focus (call, alarm) or the output
 * device (headphones unplugged) pauses playback and emits `audio:interrupted`.
 */
class AudioModule : NativeModule {
    override val moduleName = "Audio"

    private var player: MediaPlayer? = null
    private var recorder: MediaRecorder? = null
    private var recordingPath: String? = null
    private var bridge: NativeBridge? = null
    private var context: Context? = null
    private var isPlaying = false

    private val handler = Handler(Looper.getMainLooper())
    private var progressRunnable: Runnable? = null

    private var playId: Int? = null
    private var pendingPlay: ((Any?, String?) -> Unit)? = null
    private var isInterrupted = false
    private var resumeUnwanted = false
    private var focusRequest: AudioFocusRequest? = null
    private var hasFocus = false
    private var noisyReceiver: BroadcastReceiver? = null
    private val releaseFocus = Runnable { abandonFocus() }

    /** Test seam: observes every global event this module dispatches. */
    internal var eventObserver: ((String, Map<String, Any>) -> Unit)? = null

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        handler.post { onFocusChange(change) }
    }

    private fun emit(event: String, payload: Map<String, Any> = emptyMap(), id: Int? = playId) {
        val full = if (id != null) payload + ("playId" to id) else payload
        eventObserver?.invoke(event, full)
        bridge?.dispatchGlobalEvent(event, full)
    }

    override fun initialize(context: Context, bridge: NativeBridge) {
        this.context = context.applicationContext
        this.bridge = bridge
    }

    override fun invoke(
        method: String,
        args: List<Any?>,
        bridge: NativeBridge,
        callback: (Any?, String?) -> Unit
    ) {
        when (method) {
            "play" -> {
                val uri = args.getOrNull(0)?.toString() ?: ""
                @Suppress("UNCHECKED_CAST")
                val options = (args.getOrNull(1) as? Map<String, Any?>) ?: emptyMap()
                play(uri, options, callback)
            }
            "pause" -> pause(callback)
            "resume" -> resume(callback)
            "stop" -> stop(callback)
            "seek" -> {
                val position = when (val v = args.getOrNull(0)) {
                    is Number -> v.toDouble()
                    else -> 0.0
                }
                seek(position, callback)
            }
            "setVolume" -> {
                val volume = when (val v = args.getOrNull(0)) {
                    is Number -> v.toFloat()
                    else -> 1.0f
                }
                setVolume(volume, callback)
            }
            "startRecording" -> {
                @Suppress("UNCHECKED_CAST")
                val options = (args.getOrNull(0) as? Map<String, Any?>) ?: emptyMap()
                startRecording(options, callback)
            }
            "stopRecording" -> stopRecording(callback)
            "pauseRecording" -> pauseRecording(callback)
            "resumeRecording" -> resumeRecording(callback)
            "deactivate" -> deactivate(callback)
            "getStatus" -> getStatus(callback)
            else -> callback(null, "AudioModule: Unknown method '$method'")
        }
    }

    // MARK: - Playback

    private fun play(uri: String, options: Map<String, Any?>, callback: (Any?, String?) -> Unit) {
        handler.post {
            val id = (options["playId"] as? Number)?.toInt()
            try {
                releasePlayer()
                // A release still pending from the last clip must not fire while this one loads.
                handler.removeCallbacks(releaseFocus)
                playId = id

                val mp = MediaPlayer()
                player = mp
                mp.setDataSource(uri)

                val volume = (options["volume"] as? Number)?.toFloat() ?: 1.0f
                val loop = options["loop"] as? Boolean ?: false

                mp.setVolume(volume, volume)
                mp.isLooping = loop

                mp.setOnPreparedListener {
                    if (player !== it) return@setOnPreparedListener
                    pendingPlay = null
                    if (!requestFocus()) {
                        // A call or another app holds the audio: do not play over it.
                        releasePlayer()
                        abandonFocus()
                        // The previous clip is gone too: without this JS still shows it playing.
                        emit("audio:interrupted", mapOf("reason" to "interruption", "state" to "began"), id)
                        callback(mapOf("cancelled" to true), null)
                        return@setOnPreparedListener
                    }
                    it.start()
                    isPlaying = true
                    startProgressReporting()
                    callback(mapOf(
                        "duration" to it.duration.toDouble() / 1000.0,
                        "currentTime" to 0.0
                    ), null)
                }

                mp.setOnCompletionListener {
                    if (player !== it) return@setOnCompletionListener
                    isPlaying = false
                    stopProgressReporting()
                    scheduleFocusRelease()
                    emit("audio:complete", id = id)
                }

                mp.setOnErrorListener { failed, what, extra ->
                    if (player !== failed) return@setOnErrorListener true
                    isPlaying = false
                    stopProgressReporting()
                    scheduleFocusRelease()
                    val msg = "MediaPlayer error: what=$what extra=$extra"
                    pendingPlay?.invoke(null, msg)
                    pendingPlay = null
                    emit("audio:error", mapOf("message" to msg), id)
                    true
                }

                pendingPlay = callback
                mp.prepareAsync()
            } catch (e: Exception) {
                pendingPlay = null
                val msg = "Failed to play audio: ${e.message}"
                scheduleFocusRelease()
                callback(null, msg)
                emit("audio:error", mapOf("message" to msg), id)
            }
        }
    }

    /** Releases the current player; a play() still preparing resolves as cancelled. */
    private fun releasePlayer() {
        stopProgressReporting()
        player?.release()
        player = null
        isPlaying = false
        isInterrupted = false
        pendingPlay?.invoke(mapOf("cancelled" to true), null)
        pendingPlay = null
    }

    // MARK: - Audio focus and route changes

    private fun audioManager(): AudioManager? =
        context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    /** Asked for every clip, even while held: a call may have taken the audio since. */
    private fun requestFocus(): Boolean {
        handler.removeCallbacks(releaseFocus)
        registerNoisyReceiver()
        val manager = audioManager() ?: return true
        val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val request = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setOnAudioFocusChangeListener(focusListener, handler)
                .build()
            focusRequest = request
            manager.requestAudioFocus(request)
        } else {
            @Suppress("DEPRECATION")
            manager.requestAudioFocus(
                focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
            )
        }
        val granted = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        hasFocus = hasFocus || granted
        return granted
    }

    private fun scheduleFocusRelease() {
        handler.removeCallbacks(releaseFocus)
        handler.postDelayed(releaseFocus, FOCUS_RELEASE_DELAY_MS)
    }

    /** Returns true when focus was held and has been given back. */
    private fun abandonFocus(): Boolean {
        handler.removeCallbacks(releaseFocus)
        unregisterNoisyReceiver()
        if (!hasFocus) return false
        hasFocus = false
        val manager = audioManager() ?: return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { manager.abandonAudioFocusRequest(it) }
            focusRequest = null
        } else {
            @Suppress("DEPRECATION")
            manager.abandonAudioFocus(focusListener)
        }
        return true
    }

    private fun onFocusChange(change: Int) {
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                if (!isPlaying) return
                isInterrupted = true
                resumeUnwanted = false
                pauseForInterruption("interruption")
            }
            AudioManager.AUDIOFOCUS_LOSS -> {
                if (isPlaying) pauseForInterruption("interruption")
                isInterrupted = false
                abandonFocus()
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (!isInterrupted) return
                isInterrupted = false
                emit("audio:interrupted", mapOf(
                    "reason" to "interruption", "state" to "ended", "shouldResume" to !resumeUnwanted
                ))
            }
        }
    }

    private fun pauseForInterruption(reason: String) {
        player?.pause()
        isPlaying = false
        stopProgressReporting()
        emit("audio:interrupted", mapOf("reason" to reason, "state" to "began"))
    }

    private fun registerNoisyReceiver() {
        val ctx = context ?: return
        if (noisyReceiver != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action != AudioManager.ACTION_AUDIO_BECOMING_NOISY) return
                handler.post { if (isPlaying) pauseForInterruption("routeChange") }
            }
        }
        ContextCompat.registerReceiver(
            ctx,
            receiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        noisyReceiver = receiver
    }

    private fun unregisterNoisyReceiver() {
        val receiver = noisyReceiver ?: return
        noisyReceiver = null
        context?.unregisterReceiver(receiver)
    }

    private fun deactivate(callback: (Any?, String?) -> Unit) {
        handler.post {
            val busy = isPlaying || pendingPlay != null || recorder != null
            if (!busy) abandonFocus()
            callback(mapOf("deactivated" to !busy), null)
        }
    }

    private fun pause(callback: (Any?, String?) -> Unit) {
        handler.post {
            if (isInterrupted) resumeUnwanted = true
            player?.pause()
            isPlaying = false
            stopProgressReporting()
            callback(null, null)
        }
    }

    private fun resume(callback: (Any?, String?) -> Unit) {
        handler.post {
            if (player != null && !requestFocus()) {
                callback(null, "Failed to resume audio: another app holds the audio")
                return@post
            }
            player?.start()
            isPlaying = true
            startProgressReporting()
            callback(null, null)
        }
    }

    private fun stop(callback: (Any?, String?) -> Unit) {
        handler.post {
            releasePlayer()
            scheduleFocusRelease()
            callback(null, null)
        }
    }

    private fun seek(position: Double, callback: (Any?, String?) -> Unit) {
        handler.post {
            val ms = (position * 1000).toInt()
            player?.seekTo(ms)
            callback(null, null)
        }
    }

    private fun setVolume(volume: Float, callback: (Any?, String?) -> Unit) {
        handler.post {
            val v = volume.coerceIn(0f, 1f)
            player?.setVolume(v, v)
            callback(null, null)
        }
    }

    // MARK: - Progress Reporting

    private fun startProgressReporting() {
        stopProgressReporting()
        val runnable = object : Runnable {
            override fun run() {
                val mp = player ?: return
                if (isPlaying) {
                    emit("audio:progress", mapOf(
                        "currentTime" to mp.currentPosition.toDouble() / 1000.0,
                        "duration" to mp.duration.toDouble() / 1000.0
                    ))
                    handler.postDelayed(this, 250)
                }
            }
        }
        progressRunnable = runnable
        handler.postDelayed(runnable, 250)
    }

    private fun stopProgressReporting() {
        progressRunnable?.let { handler.removeCallbacks(it) }
        progressRunnable = null
    }

    // MARK: - Recording

    private fun startRecording(options: Map<String, Any?>, callback: (Any?, String?) -> Unit) {
        handler.post {
            try {
                val ctx = context ?: run {
                    callback(null, "No context available")
                    return@post
                }

                val quality = options["quality"]?.toString() ?: "medium"
                val format = options["format"]?.toString() ?: "m4a"

                val ext = if (format == "wav") "wav" else "m4a"
                val file = File(ctx.cacheDir, "${UUID.randomUUID()}.$ext")
                recordingPath = file.absolutePath

                val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    MediaRecorder(ctx)
                } else {
                    @Suppress("DEPRECATION")
                    MediaRecorder()
                }

                mr.setAudioSource(MediaRecorder.AudioSource.MIC)

                if (format == "wav") {
                    // WAV not directly supported by MediaRecorder — use 3GPP as fallback
                    mr.setOutputFormat(MediaRecorder.OutputFormat.THREE_GPP)
                    mr.setAudioEncoder(MediaRecorder.AudioEncoder.AMR_NB)
                } else {
                    mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                    mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                    when (quality) {
                        "low" -> {
                            mr.setAudioSamplingRate(22050)
                            mr.setAudioEncodingBitRate(32000)
                        }
                        "high" -> {
                            mr.setAudioSamplingRate(44100)
                            mr.setAudioEncodingBitRate(128000)
                        }
                        else -> {
                            mr.setAudioSamplingRate(44100)
                            mr.setAudioEncodingBitRate(64000)
                        }
                    }
                }

                mr.setOutputFile(file.absolutePath)
                mr.prepare()
                mr.start()
                recorder = mr

                callback(mapOf("uri" to "file://${file.absolutePath}"), null)
            } catch (e: Exception) {
                callback(null, "Failed to start recording: ${e.message}")
            }
        }
    }

    private fun stopRecording(callback: (Any?, String?) -> Unit) {
        handler.post {
            val mr = recorder
            val path = recordingPath
            if (mr == null || path == null) {
                callback(null, "No active recording")
                return@post
            }
            try {
                mr.stop()
                mr.release()
                recorder = null

                // Get duration by briefly opening the file with MediaPlayer
                val mp = MediaPlayer()
                mp.setDataSource(path)
                mp.prepare()
                val duration = mp.duration.toDouble() / 1000.0
                mp.release()

                callback(mapOf(
                    "uri" to "file://$path",
                    "duration" to duration
                ), null)
            } catch (e: Exception) {
                callback(null, "Failed to stop recording: ${e.message}")
            }
        }
    }

    private fun pauseRecording(callback: (Any?, String?) -> Unit) {
        handler.post {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                recorder?.pause()
            }
            callback(null, null)
        }
    }

    private fun resumeRecording(callback: (Any?, String?) -> Unit) {
        handler.post {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                recorder?.resume()
            }
            callback(null, null)
        }
    }

    // MARK: - Status

    private fun getStatus(callback: (Any?, String?) -> Unit) {
        handler.post {
            val status = mutableMapOf<String, Any>(
                "isPlaying" to isPlaying,
                "isRecording" to (recorder != null)
            )
            player?.let {
                status["currentTime"] = it.currentPosition.toDouble() / 1000.0
                status["duration"] = it.duration.toDouble() / 1000.0
            }
            callback(status, null)
        }
    }

    override fun destroy() {
        releasePlayer()
        abandonFocus()
        recorder?.release()
        recorder = null
    }

    private companion object {
        /** Long enough for the next clip of a sequence to keep focus. */
        const val FOCUS_RELEASE_DELAY_MS = 500L
    }
}
