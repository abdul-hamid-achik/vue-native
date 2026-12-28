#if canImport(UIKit)
import UIKit
import AVFoundation

/// Native module for audio playback and recording.
///
/// Methods:
///   - play(uri: String, options?: Object)  -- play audio from URI. Options: volume (0–1),
///                                             loop (Bool), rate (0.5–2.0, 1.0 = normal speed),
///                                             playId (Number, echoed back in this clip's events).
///                                             Resolves `{ cancelled: true }` when a later
///                                             play()/stop() superseded it before it started.
///   - pause()                              -- pause playback
///   - resume()                             -- resume playback
///   - stop()                               -- stop playback and release player
///   - seek(position: Number)               -- seek to position in seconds
///   - setVolume(volume: Number)            -- set volume 0.0–1.0
///   - startRecording(options?: Object)     -- start audio recording. Asks for microphone access
///                                             first when the user was never asked (the call stays
///                                             pending while the system prompt is up) and rejects
///                                             with `permission_denied: ...` when access is denied
///                                             or restricted. Also rejects when the recorder cannot
///                                             prepare or start, so a failed start never looks
///                                             like a recording that captured silence.
///   - stopRecording()                      -- stop recording, returns { uri, duration }
///   - pauseRecording()                     -- pause recording
///   - resumeRecording()                    -- resume recording
///   - deactivate()                         -- deactivate the audio session and tell other apps
///                                             they can resume (`.notifyOthersOnDeactivation`).
///                                             Resolves `{ deactivated: false }` and does nothing
///                                             while a clip plays or loads, or a recording exists.
///                                             Never happens automatically.
///   - getStatus()                          -- returns current playback status
///
/// Events (via bridge.dispatchGlobalEvent):
///   - audio:progress { currentTime, duration, playId? }
///   - audio:complete { playId? }
///   - audio:error { message, playId? }
///   - audio:interrupted { reason: "interruption" | "routeChange", state: "began" | "ended",
///     shouldResume?, playId? } -- a call/Siri/another app took the audio, or the output device
///     (headphones) went away. Playback is paused and stays paused until resume().
///   - audio:recordingLevel { level, power, currentTime } -- ~12×/s while recording with
///     `startRecording({ metering: true })`; level is 0…1 (−50 dB…0 dB), power in dBFS
final class AudioModule: NSObject, NativeModule {
    let moduleName = "Audio"

    private var player: AVAudioPlayer?
    private var recorder: AVAudioRecorder?
    private var meterTimer: Timer?
    private var displayLink: CADisplayLink?
    private var isPlaying = false
    private weak var bridge: NativeBridge?

    /// Monotonic play generation. Bumped by `play()` and `stop()`; an asynchronous
    /// remote download only starts playback when the generation it was started in is
    /// still current, so a stopped or superseded clip never begins playing later.
    private var playToken = 0
    private var downloadTask: URLSessionDataTask?
    /// The JS caller's id for the current clip, echoed in its events so JS can drop
    /// events that were already queued when a newer clip was requested.
    private var playId: Int?
    /// True between an interruption's "began" event and its "ended".
    private var isInterrupted = false
    /// The caller paused (or a loading clip was cancelled) during the interruption:
    /// its "ended" must not ask to resume.
    private var resumeUnwanted = false

    /// Test seam: observes every global event this module dispatches.
    var eventObserver: ((String, [String: Any]) -> Void)?

    /// Prefix of the error `startRecording` rejects with when the microphone is not
    /// available to the app. JS can match it with `message.startsWith(...)`.
    static let permissionDeniedCode = "permission_denied"

    /// Microphone authorization as the recorder sees it. `denied` also covers a
    /// restricted microphone (parental controls / MDM): both mean "do not record".
    enum MicrophoneAccess: Equatable {
        case undetermined, granted, denied
    }

    /// Test seam: the current microphone authorization. Defaults to the system's.
    var microphoneStatus: () -> MicrophoneAccess = AudioModule.systemMicrophoneStatus

    /// Test seam: shows the system prompt and reports the answer (any thread).
    /// Defaults to the system's.
    var requestMicrophoneAccess: (@escaping (Bool) -> Void) -> Void = AudioModule.systemRequestMicrophoneAccess

    /// Test seam: creates the recorder (`AVAudioRecorder(url:settings:)` by default).
    var recorderFactory: (URL, [String: Any]) throws -> AVAudioRecorder = { url, settings in
        try AVAudioRecorder(url: url, settings: settings)
    }

    /// True while a recording exists (recording or paused): the session must keep its
    /// input route, so `play()` must not drop to a playback-only category.
    var isRecordingActive: Bool { recorder != nil }

    /// Test hook: the current player, if any.
    var playerForTesting: AVAudioPlayer? { player }

    /// Test hook: installs a recorder without starting one.
    func installRecorderForTesting(_ recorder: AVAudioRecorder?) { self.recorder = recorder }

    /// The microphone permission is the same one `PermissionsModule` reports for
    /// "microphone" (one system switch for the app). iOS 17 moved the recorder
    /// permission API from `AVAudioSession` to `AVAudioApplication`; this package still
    /// supports iOS 16, which only has the session API.
    static func systemMicrophoneStatus() -> MicrophoneAccess {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return .granted
            case .denied: return .denied
            case .undetermined: return .undetermined
            @unknown default: return .undetermined
            }
        }
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: return .granted
        case .denied: return .denied
        case .undetermined: return .undetermined
        @unknown default: return .undetermined
        }
    }

    static func systemRequestMicrophoneAccess(_ completion: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission(completionHandler: completion)
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission(completion)
        }
    }

    /// Session settings shared by recording and by `play()` during a recording.
    /// defaultToSpeaker: playAndRecord otherwise routes playback to the earpiece,
    /// so everything played after a recording became nearly inaudible.
    static let recordingSessionOptions: AVAudioSession.CategoryOptions = [.defaultToSpeaker, .allowBluetoothA2DP]

    /// The session category `play()` needs. While a recording runs it stays
    /// `.playAndRecord`: `.playback` has no input, so switching to it mid-take cut the
    /// microphone and the rest of the take was silence.
    static func playSessionConfiguration(
        recording: Bool
    ) -> (category: AVAudioSession.Category, options: AVAudioSession.CategoryOptions) {
        recording ? (.playAndRecord, recordingSessionOptions) : (.playback, [])
    }

    private func emit(_ event: String, _ payload: [String: Any] = [:], playId: Int? = nil) {
        var payload = payload
        if let playId { payload["playId"] = playId }
        eventObserver?(event, payload)
        DispatchQueue.main.async { [weak self] in
            self?.bridge?.dispatchGlobalEvent(event, payload: payload)
        }
    }

    /// Result for a play() that was superseded by a later play()/stop(). It resolves
    /// (instead of rejecting) so callers do not see an error for a clip they cancelled;
    /// the JS `useAudio().play` leaves its state untouched when it sees this.
    private static let cancelledResult: [String: Any] = ["cancelled": true]

    /// Reads the optional playback `rate` option, clamped to AVAudioPlayer's supported
    /// 0.5–2.0 range. `nil` when absent or not a number.
    static func playbackRate(from options: [String: Any]) -> Float? {
        guard let number = options["rate"] as? NSNumber else { return nil }
        let rate = number.floatValue
        guard rate.isFinite else { return nil }
        return min(2.0, max(0.5, rate))
    }

    init(bridge: NativeBridge) {
        self.bridge = bridge
        super.init()
        NotificationCenter.default.addObserver(
            self, selector: #selector(handleInterruption(_:)),
            name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(handleRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification, object: nil)
    }

    // MARK: - Interruptions and route changes

    /// AVAudioSession posts these on arbitrary threads; player state is main-thread only.
    private func onMain(_ work: @escaping () -> Void) {
        if Thread.isMainThread {
            work()
        } else {
            DispatchQueue.main.async(execute: work)
        }
    }

    @objc private func handleInterruption(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        let rawOptions = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        let shouldResume = AVAudioSession.InterruptionOptions(rawValue: rawOptions).contains(.shouldResume)

        onMain { [weak self] in
            guard let self else { return }
            switch type {
            case .began:
                // Nothing to report when this module had no audio going.
                let isLoading = self.downloadTask != nil
                guard self.isPlaying || self.isRecordingActive || isLoading else { return }
                self.isInterrupted = true
                self.resumeUnwanted = isLoading
                if isLoading {
                    // It must not start over the call: the pending play() resolves as cancelled.
                    self.playToken += 1
                    self.downloadTask?.cancel()
                    self.downloadTask = nil
                }
                self.pauseForInterruption(reason: "interruption")
            case .ended:
                guard self.isInterrupted else { return }
                self.isInterrupted = false
                self.emit("audio:interrupted", [
                    "reason": "interruption", "state": "ended",
                    "shouldResume": shouldResume && !self.resumeUnwanted,
                ], playId: self.playId)
            @unknown default:
                break
            }
        }
    }

    @objc private func handleRouteChange(_ notification: Notification) {
        guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable else { return }
        onMain { [weak self] in
            // Headphones unplugged: pause instead of carrying on through the speaker.
            guard let self, self.isPlaying else { return }
            self.pauseForInterruption(reason: "routeChange")
        }
    }

    private func pauseForInterruption(reason: String) {
        if isPlaying {
            player?.pause()
            isPlaying = false
            stopProgressReporting()
        }
        emit("audio:interrupted", ["reason": reason, "state": "began"], playId: playId)
    }

    // MARK: - Delegate to forward completion events
    private var playerDelegate: AudioPlayerDelegate?

    func invoke(method: String, args: [Any], callback: @escaping (Any?, String?) -> Void) {
        switch method {
        case "play":
            let uri = args.first as? String ?? ""
            let options = (args.count > 1 ? args[1] as? [String: Any] : nil) ?? [:]
            play(uri: uri, options: options, callback: callback)

        case "pause":
            pause(callback: callback)

        case "resume":
            resume(callback: callback)

        case "stop":
            stop(callback: callback)

        case "seek":
            let position = (args.first as? Double) ?? (args.first as? Int).map(Double.init) ?? 0
            seek(position: position, callback: callback)

        case "setVolume":
            let volume = (args.first as? Double) ?? (args.first as? Int).map(Double.init) ?? 1.0
            setVolume(Float(volume), callback: callback)

        case "startRecording":
            let options = args.first as? [String: Any] ?? [:]
            startRecording(options: options, callback: callback)

        case "stopRecording":
            stopRecording(callback: callback)

        case "pauseRecording":
            pauseRecording(callback: callback)

        case "resumeRecording":
            resumeRecording(callback: callback)

        case "deactivate":
            deactivate(callback: callback)

        case "getStatus":
            getStatus(callback: callback)

        default:
            callback(nil, "AudioModule: Unknown method '\(method)'")
        }
    }

    // MARK: - Playback

    private func play(uri: String, options: [String: Any], callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            // Supersede any earlier play(): cancel its download and invalidate its token.
            self.playToken += 1
            let token = self.playToken
            self.downloadTask?.cancel()
            self.downloadTask = nil

            // Stop any existing playback
            self.stopProgressReporting()
            self.player?.stop()
            self.player = nil
            self.playerDelegate = nil
            self.isPlaying = false
            self.forgetPlaybackInterruption()
            let playId = (options["playId"] as? NSNumber)?.intValue
            self.playId = playId

            do {
                let config = AudioModule.playSessionConfiguration(recording: self.isRecordingActive)
                try AVAudioSession.sharedInstance().setCategory(
                    config.category, mode: .default, options: config.options)
                try AVAudioSession.sharedInstance().setActive(true)
            } catch {
                self.fail("Failed to set audio session: \(error.localizedDescription)", playId: playId, callback: callback)
                return
            }

            guard let url = URL(string: uri) else {
                self.fail("Invalid audio URI: \(uri)", playId: playId, callback: callback)
                return
            }

            // Check if it's a remote URL — download first
            if url.scheme == "http" || url.scheme == "https" {
                self.downloadAndPlay(url: url, token: token, options: options, callback: callback)
            } else {
                self.playLocal(url: url, options: options, callback: callback)
            }
        }
    }

    /// Rejects a play() and tells JS (`audio:error`) so `isPlaying` is reset: the
    /// previous player was already stopped when this is reached.
    private func fail(_ message: String, playId: Int?, callback: @escaping (Any?, String?) -> Void) {
        callback(nil, message)
        emit("audio:error", ["message": message], playId: playId)
    }

    private func downloadAndPlay(url: URL, token: Int, options: [String: Any], callback: @escaping (Any?, String?) -> Void) {
        let playId = self.playId
        let task = CertificatePinning.shared.requestSession.dataTask(with: url) { [weak self] data, _, error in
            DispatchQueue.main.async {
                guard let self = self else { return }
                // A later play()/stop() owns the player now: drop this result.
                guard self.playToken == token else {
                    callback(AudioModule.cancelledResult, nil)
                    return
                }
                self.downloadTask = nil
                if let error = error {
                    self.fail("Failed to download audio: \(error.localizedDescription)", playId: playId, callback: callback)
                    return
                }
                guard let data = data else {
                    self.fail("No audio data received", playId: playId, callback: callback)
                    return
                }
                do {
                    let player = try AVAudioPlayer(data: data)
                    self.setupPlayer(player, options: options, callback: callback)
                } catch {
                    self.fail("Failed to initialize player: \(error.localizedDescription)", playId: playId, callback: callback)
                }
            }
        }
        downloadTask = task
        task.resume()
    }

    private func playLocal(url: URL, options: [String: Any], callback: @escaping (Any?, String?) -> Void) {
        do {
            let player = try AVAudioPlayer(contentsOf: url)
            setupPlayer(player, options: options, callback: callback)
        } catch {
            fail("Failed to play audio: \(error.localizedDescription)", playId: playId, callback: callback)
        }
    }

    private func setupPlayer(_ player: AVAudioPlayer, options: [String: Any], callback: @escaping (Any?, String?) -> Void) {
        let volume = Float(options["volume"] as? Double ?? 1.0)
        let loop = options["loop"] as? Bool ?? false

        player.volume = volume
        player.numberOfLoops = loop ? -1 : 0
        if let rate = AudioModule.playbackRate(from: options) {
            // enableRate must be set before prepareToPlay() for the rate to take effect.
            player.enableRate = true
            player.rate = rate
        }

        let token = playToken
        let playId = self.playId
        let delegate = AudioPlayerDelegate { [weak self] _ in
            // A completion that lands after a newer play()/stop() is not reported.
            guard let self = self, self.playToken == token else { return }
            self.isPlaying = false
            self.stopProgressReporting()
            self.emit("audio:complete", playId: playId)
        }
        player.delegate = delegate
        self.playerDelegate = delegate
        self.player = player

        player.prepareToPlay()
        player.play()
        self.isPlaying = true
        self.startProgressReporting()

        callback([
            "duration": player.duration,
            "currentTime": 0.0,
        ], nil)
    }

    /// A replaced or stopped clip has nothing to resume. A recording still waits for "ended".
    private func forgetPlaybackInterruption() {
        if isRecordingActive {
            resumeUnwanted = true
        } else {
            isInterrupted = false
        }
    }

    private func pause(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            if self?.isInterrupted == true { self?.resumeUnwanted = true }
            self?.player?.pause()
            self?.isPlaying = false
            self?.stopProgressReporting()
            callback(nil, nil)
        }
    }

    private func resume(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard let player = self.player else {
                callback(nil, nil)
                return
            }
            // An interruption leaves the session inactive.
            do {
                try AVAudioSession.sharedInstance().setActive(true)
            } catch {
                callback(nil, "Failed to resume audio: \(error.localizedDescription)")
                return
            }
            guard player.play() else {
                callback(nil, "Failed to resume audio")
                return
            }
            self.isPlaying = true
            self.startProgressReporting()
            callback(nil, nil)
        }
    }

    private func stop(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            // Invalidate any in-flight download so it can not start playing later.
            self.playToken += 1
            self.downloadTask?.cancel()
            self.downloadTask = nil
            self.player?.stop()
            self.player = nil
            self.playerDelegate = nil
            self.isPlaying = false
            self.forgetPlaybackInterruption()
            self.stopProgressReporting()
            callback(nil, nil)
        }
    }

    private func seek(position: Double, callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            self?.player?.currentTime = position
            callback(nil, nil)
        }
    }

    private func setVolume(_ volume: Float, callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            self?.player?.volume = max(0, min(1, volume))
            callback(nil, nil)
        }
    }

    // MARK: - Progress Reporting

    private func startProgressReporting() {
        stopProgressReporting()
        let link = CADisplayLink(target: self, selector: #selector(reportProgress))
        // Report at ~4 Hz (every 15 frames at 60fps)
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 4, maximum: 4, preferred: 4)
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    private func stopProgressReporting() {
        displayLink?.invalidate()
        displayLink = nil
    }

    @objc private func reportProgress() {
        guard player != nil, isPlaying else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let player = self.player else { return }
            self.emit("audio:progress", [
                "currentTime": player.currentTime,
                "duration": player.duration,
            ], playId: self.playId)
        }
    }

    // MARK: - Recording

    private func startRecording(options: [String: Any], callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            switch self.microphoneStatus() {
            case .granted:
                self.beginRecording(options: options, callback: callback)
            case .denied:
                callback(nil, AudioModule.permissionDeniedMessage)
            case .undetermined:
                // The first take must not start until the user answered the prompt, or it
                // would capture silence. The callback stays pending meanwhile.
                self.requestMicrophoneAccess { [weak self] granted in
                    DispatchQueue.main.async {
                        guard let self = self else { return }
                        if granted {
                            self.beginRecording(options: options, callback: callback)
                        } else {
                            callback(nil, AudioModule.permissionDeniedMessage)
                        }
                    }
                }
            }
        }
    }

    private static let permissionDeniedMessage =
        "\(permissionDeniedCode): microphone access is not allowed for this app (Settings > Privacy > Microphone)"

    /// Puts the session back to playback-only so later clips use the normal (speaker) route.
    private func restorePlaybackSession() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
    }

    private static func recorderSettings(options: [String: Any]) -> (settings: [String: Any], ext: String) {
        let quality = options["quality"] as? String ?? "medium"
        let format = options["format"] as? String ?? "m4a"
        if format == "wav" {
            return ([
                AVFormatIDKey: Int(kAudioFormatLinearPCM),
                AVSampleRateKey: quality == "high" ? 44100.0 : 22050.0,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
            ], "wav")
        }
        let sampleRate: Double
        let bitRate: Int
        switch quality {
        case "low":  sampleRate = 22050; bitRate = 32000
        case "high": sampleRate = 44100; bitRate = 128000
        default:     sampleRate = 44100; bitRate = 64000
        }
        return ([
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: sampleRate,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
            AVEncoderBitRateKey: bitRate,
        ], "m4a")
    }

    /// Starts the recorder once the microphone is available. Main thread only.
    private func beginRecording(options: [String: Any], callback: @escaping (Any?, String?) -> Void) {
        do {
            try AVAudioSession.sharedInstance().setCategory(
                .playAndRecord, mode: .default, options: AudioModule.recordingSessionOptions)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            callback(nil, "Failed to set audio session for recording: \(error.localizedDescription)")
            return
        }

        let (settings, ext) = AudioModule.recorderSettings(options: options)
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString + ".\(ext)")

        let recorder: AVAudioRecorder
        do {
            recorder = try recorderFactory(url, settings)
        } catch {
            restorePlaybackSession()
            callback(nil, "Failed to start recording: \(error.localizedDescription)")
            return
        }
        recorder.isMeteringEnabled = options["metering"] as? Bool ?? false

        // Both return false on failure (no input, session interrupted, bad format).
        // Ignoring them reported success for a recording that never ran.
        guard recorder.prepareToRecord(), recorder.record() else {
            recorder.stop()
            recorder.deleteRecording()
            restorePlaybackSession()
            callback(nil, "Failed to start recording: the recorder could not start (no usable microphone input?)")
            return
        }
        self.recorder = recorder
        if recorder.isMeteringEnabled { startMetering() }
        callback(["uri": url.absoluteString], nil)
    }

    private func stopRecording(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let recorder = self.recorder else {
                callback(nil, "No active recording")
                return
            }
            let duration = recorder.currentTime
            let uri = recorder.url.absoluteString
            self.stopMetering()
            recorder.stop()
            self.recorder = nil
            self.restorePlaybackSession()
            callback(["uri": uri, "duration": duration], nil)
        }
    }

    /// Normalized input level: −50 dBFS (silence) … 0 dBFS (loud) → 0…1.
    static func normalizedLevel(power: Float) -> Double {
        let floor: Float = -50
        guard power.isFinite else { return 0 }
        return Double(max(0, min(1, (power - floor) / -floor)))
    }

    private func startMetering() {
        stopMetering()
        let timer = Timer(timeInterval: 0.08, repeats: true) { [weak self] _ in
            guard let self, let recorder = self.recorder, recorder.isRecording else { return }
            recorder.updateMeters()
            let power = recorder.averagePower(forChannel: 0)
            self.bridge?.dispatchGlobalEvent("audio:recordingLevel", payload: [
                "level": Self.normalizedLevel(power: power),
                "power": Double(power.isFinite ? power : -160),
                "currentTime": recorder.currentTime,
            ])
        }
        RunLoop.main.add(timer, forMode: .common)
        meterTimer = timer
    }

    private func stopMetering() {
        meterTimer?.invalidate()
        meterTimer = nil
    }

    private func pauseRecording(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            self?.recorder?.pause()
            callback(nil, nil)
        }
    }

    private func resumeRecording(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            self?.recorder?.record()
            callback(nil, nil)
        }
    }

    // MARK: - Session

    private func deactivate(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            // Deactivating would cut off a clip (or one about to start) or the recording.
            guard !self.isPlaying, self.downloadTask == nil, !self.isRecordingActive else {
                callback(["deactivated": false], nil)
                return
            }
            do {
                try self.deactivateSession()
                callback(["deactivated": true], nil)
            } catch {
                callback(nil, "Failed to deactivate audio session: \(error.localizedDescription)")
            }
        }
    }

    /// Test seam for the session deactivation.
    var deactivateSession: () throws -> Void = {
        try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // MARK: - Status

    private func getStatus(callback: @escaping (Any?, String?) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { callback(nil, nil); return }
            var status: [String: Any] = [
                "isPlaying": self.isPlaying,
                "isRecording": self.recorder?.isRecording ?? false,
            ]
            if let player = self.player {
                status["currentTime"] = player.currentTime
                status["duration"] = player.duration
                status["volume"] = player.volume
            }
            callback(status, nil)
        }
    }

    func destroy() {
        let cleanup = {
            self.stopProgressReporting()
            self.player?.stop()
            self.player?.delegate = nil
            self.player = nil
            self.playerDelegate = nil
            self.stopMetering()
            self.recorder?.stop()
            self.recorder = nil
            self.isPlaying = false
            try? AVAudioSession.sharedInstance().setActive(
                false,
                options: .notifyOthersOnDeactivation
            )
        }

        if Thread.isMainThread {
            cleanup()
        } else {
            DispatchQueue.main.sync(execute: cleanup)
        }
    }
}

// MARK: - AVAudioPlayerDelegate wrapper

private final class AudioPlayerDelegate: NSObject, AVAudioPlayerDelegate {
    private let onComplete: (Bool) -> Void

    init(onComplete: @escaping (Bool) -> Void) {
        self.onComplete = onComplete
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        onComplete(flag)
    }

    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        // Treat decode error as completion failure
        onComplete(false)
    }
}
#endif
