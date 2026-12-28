#if canImport(UIKit)
import XCTest
import AVFoundation
@testable import VueNativeCore

/// Interruptions, route changes, play ids and session deactivation.
final class AudioModuleSessionTests: XCTestCase {
    private var module: AudioModule!
    private var events: [(name: String, payload: [String: Any])] = []
    private var clipURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        module = AudioModule(bridge: NativeBridge.shared)
        events = []
        module.eventObserver = { [unowned self] name, payload in self.events.append((name, payload)) }

        // Two seconds of silence.
        clipURL = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).wav")
        let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 8000, channels: 1))
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 16000))
        buffer.frameLength = 16000
        try AVAudioFile(forWriting: clipURL, settings: format.settings).write(from: buffer)
    }

    override func tearDown() {
        module.destroy()
        module = nil
        try? FileManager.default.removeItem(at: clipURL)
        super.tearDown()
    }

    private func call(_ method: String, _ args: [Any] = []) -> [String: Any]? {
        let done = expectation(description: method)
        var result: [String: Any]?
        module.invoke(method: method, args: args) { value, _ in
            result = value as? [String: Any]
            done.fulfill()
        }
        wait(for: [done], timeout: 5)
        return result
    }

    private func isPlaying() -> Bool? { call("getStatus")?["isPlaying"] as? Bool }

    private func interruption(_ type: AVAudioSession.InterruptionType, shouldResume: Bool = false) {
        var info: [AnyHashable: Any] = [AVAudioSessionInterruptionTypeKey: type.rawValue]
        if shouldResume {
            info[AVAudioSessionInterruptionOptionKey] = AVAudioSession.InterruptionOptions.shouldResume.rawValue
        }
        NotificationCenter.default.post(name: AVAudioSession.interruptionNotification, object: nil, userInfo: info)
    }

    private func routeChange(_ reason: AVAudioSession.RouteChangeReason) {
        NotificationCenter.default.post(
            name: AVAudioSession.routeChangeNotification, object: nil,
            userInfo: [AVAudioSessionRouteChangeReasonKey: reason.rawValue])
    }

    private var interruptions: [[String: Any]] {
        events.filter { $0.name == "audio:interrupted" }.map(\.payload)
    }

    func testInterruptionStopsIsPlayingAndReportsBeganAndEnded() {
        _ = call("play", [clipURL.absoluteString, ["playId": 7]])
        XCTAssertEqual(isPlaying(), true)

        interruption(.began)
        XCTAssertEqual(isPlaying(), false)
        interruption(.ended, shouldResume: true)

        XCTAssertEqual(interruptions.map { $0["state"] as? String }, ["began", "ended"])
        XCTAssertEqual(interruptions.first?["reason"] as? String, "interruption")
        XCTAssertEqual(interruptions.first?["playId"] as? Int, 7)
        XCTAssertEqual(interruptions.last?["shouldResume"] as? Bool, true)
        XCTAssertEqual(isPlaying(), false, "nothing resumes by itself")
    }

    func testStopDuringAnInterruptionLeavesNothingToResume() {
        _ = call("play", [clipURL.absoluteString])
        interruption(.began)
        _ = call("stop")
        interruption(.ended, shouldResume: true)

        XCTAssertEqual(interruptions.map { $0["state"] as? String }, ["began"])
    }

    func testPauseDuringAnInterruptionIsNotUndoneByItsEnd() {
        _ = call("play", [clipURL.absoluteString])
        interruption(.began)
        _ = call("pause")
        interruption(.ended, shouldResume: true)

        XCTAssertEqual(interruptions.last?["state"] as? String, "ended")
        XCTAssertEqual(interruptions.last?["shouldResume"] as? Bool, false)
    }

    func testResumeAfterAnInterruptionPlaysAgain() throws {
        _ = call("play", [clipURL.absoluteString])
        interruption(.began)
        interruption(.ended, shouldResume: true)
        _ = call("resume")

        XCTAssertEqual(try XCTUnwrap(module.playerForTesting).isPlaying, true)
        XCTAssertEqual(isPlaying(), true)
    }

    func testAnInterruptionCancelsAClipStillLoading() {
        let done = expectation(description: "play")
        var result: [String: Any]?
        // Unroutable: the download is still pending when the call arrives.
        module.invoke(method: "play", args: ["http://10.255.255.1/a.mp3", ["playId": 9]]) { value, _ in
            result = value as? [String: Any]
            done.fulfill()
        }
        _ = call("getStatus")
        interruption(.began)
        wait(for: [done], timeout: 5)

        XCTAssertEqual(result?["cancelled"] as? Bool, true)
        XCTAssertEqual(interruptions.first?["playId"] as? Int, 9)
    }

    func testInterruptionWithoutAudioIsSilent() {
        interruption(.began)
        interruption(.ended)
        XCTAssertTrue(interruptions.isEmpty)
    }

    func testUnpluggingHeadphonesPausesPlayback() {
        _ = call("play", [clipURL.absoluteString])

        routeChange(.newDeviceAvailable)
        XCTAssertEqual(isPlaying(), true)

        routeChange(.oldDeviceUnavailable)
        XCTAssertEqual(isPlaying(), false)
        XCTAssertEqual(interruptions.map { $0["reason"] as? String }, ["routeChange"])
    }

    func testDeactivateRefusesWhilePlayingAndRunsAfterStop() {
        var deactivations = 0
        module.deactivateSession = { deactivations += 1 }

        _ = call("play", [clipURL.absoluteString])
        XCTAssertEqual(call("deactivate")?["deactivated"] as? Bool, false)
        XCTAssertEqual(deactivations, 0)

        _ = call("stop")
        XCTAssertEqual(deactivations, 0, "never deactivated automatically")
        XCTAssertEqual(call("deactivate")?["deactivated"] as? Bool, true)
        XCTAssertEqual(deactivations, 1)
    }

    func testFailedPlayEchoesItsPlayId() {
        _ = call("play", ["file:///nope/missing.wav", ["playId": 3]])
        XCTAssertEqual(events.first { $0.name == "audio:error" }?.payload["playId"] as? Int, 3)
    }

    func testCompletionOfAReplacedClipIsNotReported() throws {
        _ = call("play", [clipURL.absoluteString, ["playId": 1]])
        let first = try XCTUnwrap(module.playerForTesting)
        let firstDelegate = try XCTUnwrap(first.delegate)
        _ = call("play", [clipURL.absoluteString, ["playId": 2]])

        firstDelegate.audioPlayerDidFinishPlaying?(first, successfully: true)
        XCTAssertFalse(events.contains { $0.name == "audio:complete" })
        XCTAssertEqual(isPlaying(), true)

        let second = try XCTUnwrap(module.playerForTesting)
        second.delegate?.audioPlayerDidFinishPlaying?(second, successfully: true)
        XCTAssertEqual(events.first { $0.name == "audio:complete" }?.payload["playId"] as? Int, 2)
    }
}
#endif
