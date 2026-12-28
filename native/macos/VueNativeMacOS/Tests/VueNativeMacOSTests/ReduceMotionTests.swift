#if canImport(AppKit)
import XCTest
import AppKit
@testable import VueNativeMacOS
import VueNativeShared

private final class MotionDispatcher: NativeEventDispatcher {
    var events: [(name: String, enabled: Bool?)] = []
    func dispatchGlobalEvent(_ eventName: String, payload: [String: Any]) {
        events.append((eventName, payload["enabled"] as? Bool))
    }
}

@MainActor
final class ReduceMotionTests: XCTestCase {
    func testQueryAndChangeNotification() {
        let dispatcher = MotionDispatcher()
        let module = AccessibilityModule(viewLookup: { _ in nil }, eventDispatcher: dispatcher)
        module.isReduceMotionEnabled = { true }

        let done = expectation(description: "getReduceMotion")
        module.invoke(method: "getReduceMotion", args: []) { value, error in
            XCTAssertNil(error)
            XCTAssertEqual((value as? [String: Any])?["enabled"] as? Bool, true)
            done.fulfill()
        }
        wait(for: [done], timeout: 5)

        NSWorkspace.shared.notificationCenter.post(
            name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: NSWorkspace.shared)
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        XCTAssertEqual(dispatcher.events.map(\.name), ["accessibility:reduceMotion"])
        XCTAssertEqual(dispatcher.events.first?.enabled, true)
        module.destroy()
    }
}
#endif
