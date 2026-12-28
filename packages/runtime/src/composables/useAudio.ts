import { ref, onUnmounted } from '@vue/runtime-core'
import { NativeBridge } from '../bridge'

// ─── Types ────────────────────────────────────────────────────────────────

export interface AudioPlayOptions {
  /** Volume 0.0–1.0. Default 1.0. */
  volume?: number
  /** Loop playback. Default false. */
  loop?: boolean
  /**
   * Playback speed, 0.5–2.0 (clamped). Default 1.0 (normal speed).
   * iOS only; Android and macOS ignore it for now.
   */
  rate?: number
}

export interface AudioInterruption {
  /** `interruption`: a call, Siri or another app took the audio. `routeChange`: the output device (headphones) went away. */
  reason: 'interruption' | 'routeChange'
  /** `began`: playback is now paused. `ended`: the interruption is over (never sent for `routeChange`). */
  state: 'began' | 'ended'
  /** With `ended`: the system suggests calling `resume()`. */
  shouldResume?: boolean
}

export interface AudioRecordOptions {
  /** Recording quality. Default "medium". */
  quality?: 'low' | 'medium' | 'high'
  /** Output format. Default "m4a". */
  format?: 'm4a' | 'wav'
  /**
   * iOS: report the input level while recording (`recordingLevel`, `onRecordingLevel`),
   * about 12 times a second, e.g. to show that the microphone hears the user.
   */
  metering?: boolean
}

export interface RecordingLevel {
  /** 0 (silence, −50 dBFS or less) … 1 (0 dBFS). */
  level: number
  /** Average power in dBFS. */
  power: number
  /** Seconds recorded so far. */
  currentTime: number
}

export interface AudioRecordResult {
  uri: string
  duration: number
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
}

function getNumberProp(record: Record<string, unknown> | null, key: string): number | undefined {
  const value = record?.[key]
  return typeof value === 'number' ? value : undefined
}

function getStringProp(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key]
  return typeof value === 'string' ? value : undefined
}

// ─── useAudio composable ─────────────────────────────────────────────────

/**
 * Id of the latest `play()` across every `useAudio()` instance (there is one
 * native player). Native echoes it in the clip's events, so an event that was
 * already queued when a newer clip was requested can be told apart and dropped.
 */
let latestPlayId = 0

/** True for an event of an older clip. Events without an id are never stale. */
function isStale(payload: { playId?: number } | undefined): boolean {
  return typeof payload?.playId === 'number' && payload.playId !== latestPlayId
}

/**
 * Audio playback and recording composable.
 *
 * @example
 * ```ts
 * const { play, pause, stop, seek, duration, position, isPlaying } = useAudio()
 *
 * // Play a remote file
 * await play('https://example.com/song.mp3')
 *
 * // Seek to 30 seconds
 * await seek(30)
 *
 * // Record audio
 * const { startRecording, stopRecording, isRecording } = useAudio()
 * await startRecording({ quality: 'high' })
 * const result = await stopRecording() // { uri, duration }
 * ```
 */
export function useAudio() {
  const duration = ref(0)
  const position = ref(0)
  const isPlaying = ref(false)
  const isRecording = ref(false)
  const error = ref<string | null>(null)
  /** Input level 0…1 while recording with `metering: true` (iOS); 0 otherwise. */
  const recordingLevel = ref(0)
  const levelHandlers = new Set<(l: RecordingLevel) => void>()

  const unsubLevel = NativeBridge.onGlobalEvent<RecordingLevel>('audio:recordingLevel', (payload) => {
    recordingLevel.value = payload.level ?? 0
    levelHandlers.forEach(fn => fn(payload))
  })

  // Subscribe to progress events
  const unsubProgress = NativeBridge.onGlobalEvent<{ currentTime?: number, duration?: number, playId?: number }>('audio:progress', (payload) => {
    if (isStale(payload)) return
    position.value = payload.currentTime ?? 0
    duration.value = payload.duration ?? 0
  })

  const unsubComplete = NativeBridge.onGlobalEvent<{ playId?: number }>('audio:complete', (payload) => {
    if (isStale(payload)) return
    isPlaying.value = false
    position.value = 0
  })

  const unsubError = NativeBridge.onGlobalEvent<{ message?: string, playId?: number }>('audio:error', (payload) => {
    if (isStale(payload)) return
    error.value = payload.message ?? 'Unknown audio error'
    isPlaying.value = false
  })

  const interruptionHandlers = new Set<(i: AudioInterruption) => void>()
  const unsubInterrupted = NativeBridge.onGlobalEvent<AudioInterruption & { playId?: number }>('audio:interrupted', (payload) => {
    if (isStale(payload)) return
    if (payload.state === 'began') isPlaying.value = false
    const { reason, state, shouldResume } = payload
    interruptionHandlers.forEach(fn => fn(shouldResume === undefined ? { reason, state } : { reason, state, shouldResume }))
  })

  // Auto-cleanup on component unmount
  onUnmounted(() => {
    unsubProgress()
    unsubComplete()
    unsubError()
    unsubLevel()
    unsubInterrupted()
    levelHandlers.clear()
    interruptionHandlers.clear()
    // Stop playback and recording to free resources
    NativeBridge.invokeNativeModule('Audio', 'stop', []).catch((err: unknown) => {
      if (__DEV__) console.warn('[vue-native] Audio.stop failed:', err)
    })
    if (isRecording.value) {
      NativeBridge.invokeNativeModule('Audio', 'stopRecording', []).catch((err: unknown) => {
        if (__DEV__) console.warn('[vue-native] Audio.stopRecording failed:', err)
      })
    }
  })

  /**
   * Plays a clip. Resolves `true` once it started, `false` when a later
   * `play()`/`stop()` cancelled it first; rejects when it cannot be played.
   */
  async function play(uri: string, options: AudioPlayOptions = {}): Promise<boolean> {
    error.value = null
    const playId = ++latestPlayId
    const result = asRecord(await NativeBridge.invokeNativeModule('Audio', 'play', [uri, { ...options, playId }]))
    // Native resolves `{ cancelled: true }` when a later play()/stop() superseded this
    // call before the clip (e.g. a remote download) started: leave the state alone.
    if (result?.cancelled === true) return false
    const audioDuration = getNumberProp(result, 'duration')
    if (audioDuration !== undefined) {
      duration.value = audioDuration
    }
    isPlaying.value = true
    return true
  }

  async function pause(): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'pause', [])
    isPlaying.value = false
  }

  async function resume(): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'resume', [])
    isPlaying.value = true
  }

  async function stop(): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'stop', [])
    isPlaying.value = false
    position.value = 0
    duration.value = 0
  }

  async function seek(positionSec: number): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'seek', [positionSec])
  }

  async function setVolume(volume: number): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'setVolume', [volume])
  }

  /**
   * Starts recording and resolves with the file URI once the recorder is running.
   *
   * iOS asks for microphone access first when the user was never asked (the promise
   * stays pending while the system prompt is up, so it has no timeout) and rejects with
   * a message starting with `permission_denied` when access is denied or restricted.
   * It also rejects when the recorder cannot start.
   * On a rejection `isRecording` stays `false` and `error` holds the message.
   */
  async function startRecording(options: AudioRecordOptions = {}): Promise<string> {
    error.value = null
    let result: Record<string, unknown> | null
    try {
      // timeoutMs 0: the call waits for the user to answer the permission prompt.
      result = asRecord(await NativeBridge.invokeNativeModule('Audio', 'startRecording', [options], 0))
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      throw err
    }
    isRecording.value = true
    return getStringProp(result, 'uri') ?? ''
  }

  async function stopRecording(): Promise<AudioRecordResult> {
    const result = asRecord(await NativeBridge.invokeNativeModule('Audio', 'stopRecording', []))
    isRecording.value = false
    recordingLevel.value = 0
    return {
      uri: getStringProp(result, 'uri') ?? '',
      duration: getNumberProp(result, 'duration') ?? 0,
    }
  }

  async function pauseRecording(): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'pauseRecording', [])
  }

  async function resumeRecording(): Promise<void> {
    await NativeBridge.invokeNativeModule('Audio', 'resumeRecording', [])
  }

  /**
   * Releases the audio session so other apps' audio (music, podcasts) resumes.
   * Never done automatically. Resolves `false` and does nothing while a clip is
   * playing or loading or a recording exists. No-op on macOS (resolves `false`).
   */
  async function deactivate(): Promise<boolean> {
    const result = asRecord(await NativeBridge.invokeNativeModule('Audio', 'deactivate', []))
    return result?.deactivated === true
  }

  /** Called when playback is interrupted or the interruption ends. Returns an unsubscribe. */
  function onInterrupted(handler: (interruption: AudioInterruption) => void): () => void {
    interruptionHandlers.add(handler)
    return () => interruptionHandlers.delete(handler)
  }

  /** Called with every level sample while recording with `metering: true`. Returns an unsubscribe. */
  function onRecordingLevel(handler: (level: RecordingLevel) => void): () => void {
    levelHandlers.add(handler)
    return () => levelHandlers.delete(handler)
  }

  return {
    // Playback
    play,
    pause,
    resume,
    stop,
    seek,
    setVolume,
    deactivate,
    onInterrupted,

    // Recording
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    onRecordingLevel,

    // Reactive state
    duration,
    position,
    isPlaying,
    isRecording,
    recordingLevel,
    error,
  }
}
