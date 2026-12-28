import XCTest
@testable import VueNativeShared

private final class RecordingDispatcher: NativeEventDispatcher {
    var events: [(name: String, payload: [String: Any])] = []
    func dispatchGlobalEvent(_ eventName: String, payload: [String: Any]) {
        events.append((eventName, payload))
    }
}

/// The macOS module (iOS registers its own). No sound hardware is needed: these
/// only cover calls that fail or do nothing.
final class AudioModuleTests: XCTestCase {
    private func call(_ module: AudioModule, _ method: String, _ args: [Any] = []) -> (result: Any?, error: String?) {
        let done = expectation(description: method)
        var result: Any?
        var error: String?
        module.invoke(method: method, args: args) { value, message in
            result = value
            error = message
            done.fulfill()
        }
        wait(for: [done], timeout: 5)
        return (result, error)
    }

    func testDeactivateIsANoOp() {
        let module = AudioModule(eventDispatcher: RecordingDispatcher())
        let outcome = call(module, "deactivate")
        XCTAssertNil(outcome.error)
        XCTAssertEqual((outcome.result as? [String: Any])?["deactivated"] as? Bool, false)
    }

    func testFailedPlayEmitsAudioErrorWithItsPlayId() {
        let dispatcher = RecordingDispatcher()
        let module = AudioModule(eventDispatcher: dispatcher)

        let outcome = call(module, "play", ["file:///nope/missing.wav", ["playId": 4]])

        XCTAssertNotNil(outcome.error)
        XCTAssertEqual(dispatcher.events.map(\.name), ["audio:error"])
        XCTAssertEqual(dispatcher.events.first?.payload["playId"] as? Int, 4)
    }

    func testStopCancelsADownloadInFlight() {
        let dispatcher = RecordingDispatcher()
        let module = AudioModule(eventDispatcher: dispatcher)
        let cancelled = expectation(description: "play resolves as cancelled")
        // Reserved TEST-NET address: the request cannot finish before stop().
        module.invoke(method: "play", args: ["http://192.0.2.1/clip.mp3"]) { value, error in
            XCTAssertNil(error)
            XCTAssertEqual((value as? [String: Any])?["cancelled"] as? Bool, true)
            cancelled.fulfill()
        }
        module.invoke(method: "stop", args: []) { _, _ in }
        wait(for: [cancelled], timeout: 10)
        XCTAssertTrue(dispatcher.events.isEmpty)
    }
}
