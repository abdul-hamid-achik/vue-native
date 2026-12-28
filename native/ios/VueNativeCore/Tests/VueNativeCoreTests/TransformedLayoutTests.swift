#if canImport(UIKit)
import XCTest
import UIKit
@testable import VueNativeCore

/// A relayout while a view carries a translate/scale transform must not resize it.
@MainActor
final class TransformedLayoutTests: XCTestCase {
    override func setUp() {
        super.setUp()
        NativeBridge.shared.reset()
    }

    override func tearDown() {
        NativeBridge.shared.reset()
        super.tearDown()
    }

    func testRelayoutDuringAScaleKeepsTheViewsSize() throws {
        let bridge = NativeBridge.shared
        let host = UIViewController()
        host.view.frame = CGRect(x: 0, y: 0, width: 300, height: 600)
        bridge.prepareHost(rootViewController: host)
        bridge.processOperations([
            ["op": "create", "args": [1, "VView"]],
            ["op": "create", "args": [2, "VView"]],
            ["op": "updateStyle", "args": [1, ["width": 300, "height": 600, "alignItems": "flex-start"]]],
            ["op": "updateStyle", "args": [2, ["width": 100, "height": 100]]],
            ["op": "appendChild", "args": [1, 2]],
            ["op": "setRootView", "args": [1]],
        ])
        host.view.layoutIfNeeded()
        bridge.requestLayout()
        let child = try XCTUnwrap(bridge.view(forId: 2))
        XCTAssertEqual(child.bounds.size, CGSize(width: 100, height: 100), "precondition")
        let restingCenter = child.center

        let transform = CGAffineTransform(translationX: 20, y: 0).scaledBy(x: 2, y: 2)
        child.transform = transform
        bridge.requestLayout()

        XCTAssertEqual(child.bounds.size, CGSize(width: 100, height: 100))
        XCTAssertEqual(child.center, restingCenter)
        XCTAssertEqual(child.transform, transform, "the transform itself is left in place")
    }
}
#endif
