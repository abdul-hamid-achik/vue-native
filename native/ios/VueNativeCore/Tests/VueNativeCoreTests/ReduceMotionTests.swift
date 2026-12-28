#if canImport(UIKit)
import XCTest
import UIKit
@testable import VueNativeCore

final class ReduceMotionTests: XCTestCase {
    func testQueryAndChangeNotification() {
        let module = AccessibilityModule()
        module.isReduceMotionEnabled = { true }
        var events: [(String, Bool?)] = []
        module.dispatchEvent = { events.append(($0, $1["enabled"] as? Bool)) }

        let done = expectation(description: "getReduceMotion")
        module.invoke(method: "getReduceMotion", args: []) { value, error in
            XCTAssertNil(error)
            XCTAssertEqual((value as? [String: Any])?["enabled"] as? Bool, true)
            done.fulfill()
        }
        wait(for: [done], timeout: 5)

        NotificationCenter.default.post(name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        XCTAssertEqual(events.map(\.0), ["accessibility:reduceMotion"])
        XCTAssertEqual(events.first?.1, true)
        module.destroy()
    }
}
#endif
