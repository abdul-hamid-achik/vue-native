#if canImport(UIKit)
import XCTest
import UIKit
@testable import VueNativeCore

// NOTE: Not @MainActor — native modules dispatch callbacks via
// DispatchQueue.main.async which deadlocks with @MainActor + waitForExpectations.
final class NativeModuleTests: XCTestCase {

    // MARK: - HapticsModule Tests

    func testHapticsModuleName() {
        let module = HapticsModule()
        XCTAssertEqual(module.moduleName, "Haptics", "HapticsModule should be named 'Haptics'")
    }

    func testHapticsModuleVibrateResolvesCallbackExactlyOnceOnMainThread() {
        let module = HapticsModule()
        let expectation = self.expectation(description: "vibrate callback")
        var callbackCount = 0
        var deliveredOnMainThread = false

        module.invoke(method: "vibrate", args: ["medium"]) { result, error in
            callbackCount += 1
            deliveredOnMainThread = Thread.isMainThread
            XCTAssertNil(error, "vibrate should not return an error")
            XCTAssertNil(result, "vibrate has no payload to resolve")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)

        // The impact generator itself leaves nothing observable in a headless
        // test host, so the contract that matters is the one the bridge depends
        // on: exactly one resolution, no error, delivered on the main thread
        // (UIImpactFeedbackGenerator is UIKit and must be driven from main).
        XCTAssertEqual(callbackCount, 1, "vibrate must resolve the JS callback exactly once")
        XCTAssertTrue(deliveredOnMainThread, "the vibrate callback must be delivered on the main thread")
    }

    func testHapticsModuleVibrateStyles() {
        let module = HapticsModule()
        let styles = ["light", "medium", "heavy", "rigid", "soft"]

        for style in styles {
            let expectation = self.expectation(description: "vibrate \(style)")
            module.invoke(method: "vibrate", args: [style]) { _, error in
                XCTAssertNil(error, "vibrate(\(style)) should not return an error")
                expectation.fulfill()
            }
        }

        waitForExpectations(timeout: 20.0)
    }

    func testHapticsModuleNotificationFeedback() {
        let module = HapticsModule()
        let types = ["success", "warning", "error"]

        for type in types {
            let expectation = self.expectation(description: "notificationFeedback \(type)")
            module.invoke(method: "notificationFeedback", args: [type]) { _, error in
                XCTAssertNil(error, "notificationFeedback(\(type)) should not return an error")
                expectation.fulfill()
            }
        }

        waitForExpectations(timeout: 20.0)
    }

    func testHapticsModuleSelectionChanged() {
        let module = HapticsModule()
        let expectation = self.expectation(description: "selectionChanged callback")

        module.invoke(method: "selectionChanged", args: []) { _, error in
            XCTAssertNil(error, "selectionChanged should not return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    func testHapticsModuleUnknownMethodReturnsError() {
        let module = HapticsModule()
        let expectation = self.expectation(description: "unknown method callback")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            XCTAssertTrue(error!.contains("Unknown method"), "Error should mention 'Unknown method'")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    // MARK: - ClipboardModule Tests

    func testClipboardModuleName() {
        let module = ClipboardModule()
        XCTAssertEqual(module.moduleName, "Clipboard", "ClipboardModule should be named 'Clipboard'")
    }

    func testClipboardModuleCopy() {
        let module = ClipboardModule()
        let expectation = self.expectation(description: "copy callback")

        module.invoke(method: "copy", args: ["test clipboard"]) { _, copyError in
            XCTAssertNil(copyError, "copy should not return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 20.0)
    }

    // NOTE: Clipboard paste test omitted — UIPasteboard.general.string (read)
    // triggers iOS clipboard access permission dialog in the simulator,
    // which blocks the test runner indefinitely.

    func testClipboardModuleCopyMissingTextReturnsError() {
        let module = ClipboardModule()
        let expectation = self.expectation(description: "copy without text")

        module.invoke(method: "copy", args: []) { _, error in
            XCTAssertNotNil(error, "copy without text should return an error")
            XCTAssertTrue(error!.contains("missing text"), "Error should indicate missing text")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    func testClipboardModuleUnknownMethod() {
        let module = ClipboardModule()
        let expectation = self.expectation(description: "unknown method")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    // MARK: - DeviceInfoModule Tests

    func testDeviceInfoModuleName() {
        let module = DeviceInfoModule()
        XCTAssertEqual(module.moduleName, "DeviceInfo", "DeviceInfoModule should be named 'DeviceInfo'")
    }

    func testDeviceInfoModuleGetInfoReturnsDeviceData() {
        let module = DeviceInfoModule()
        let expectation = self.expectation(description: "getInfo callback")

        module.invoke(method: "getInfo", args: []) { result, error in
            XCTAssertNil(error, "getInfo should not return an error")
            XCTAssertNotNil(result, "getInfo should return device info")

            if let info = result as? [String: Any] {
                XCTAssertNotNil(info["model"], "Should include model")
                XCTAssertNotNil(info["systemVersion"], "Should include systemVersion")
                XCTAssertNotNil(info["systemName"], "Should include systemName")
                XCTAssertNotNil(info["screenWidth"], "Should include screenWidth")
                XCTAssertNotNil(info["screenHeight"], "Should include screenHeight")
                XCTAssertNotNil(info["scale"], "Should include scale")
                XCTAssertNotNil(info["appVersion"] as? String, "Should include appVersion")
                XCTAssertNotNil(info["buildNumber"] as? String, "Should include buildNumber")

                // Verify screen dimensions are positive
                let width = info["screenWidth"] as? CGFloat ?? 0
                XCTAssertGreaterThan(width, 0, "screenWidth should be positive")
                let height = info["screenHeight"] as? CGFloat ?? 0
                XCTAssertGreaterThan(height, 0, "screenHeight should be positive")
                let scale = info["scale"] as? CGFloat ?? 0
                XCTAssertGreaterThan(scale, 0, "scale should be positive")
            } else {
                XCTFail("getInfo result should be a [String: Any] dictionary")
            }

            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    func testDeviceInfoModuleUnknownMethod() {
        let module = DeviceInfoModule()
        let expectation = self.expectation(description: "unknown method")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    // MARK: - AsyncStorageModule Tests

    func testAsyncStorageModuleName() {
        let module = AsyncStorageModule()
        XCTAssertEqual(module.moduleName, "AsyncStorage", "AsyncStorageModule should be named 'AsyncStorage'")
    }

    func testAsyncStorageSetAndGetItem() {
        let module = AsyncStorageModule()
        let testKey = "test_key_\(UUID().uuidString)"

        // AsyncStorageModule dispatches to DispatchQueue.global, so we can
        // chain set → get → remove within a single expectation to avoid
        // multiple sequential waitForExpectations on @MainActor.
        let expectation = self.expectation(description: "set, get, and remove")

        module.invoke(method: "setItem", args: [testKey, "test_value"]) { _, setError in
            XCTAssertNil(setError, "setItem should not return an error")

            module.invoke(method: "getItem", args: [testKey]) { result, getError in
                XCTAssertNil(getError, "getItem should not return an error")
                XCTAssertEqual(result as? String, "test_value", "getItem should return the stored value")

                // Clean up
                module.invoke(method: "removeItem", args: [testKey]) { _, _ in
                    expectation.fulfill()
                }
            }
        }

        waitForExpectations(timeout: 20.0)
    }

    func testAsyncStorageRemoveItem() {
        let module = AsyncStorageModule()
        let testKey = "remove_test_\(UUID().uuidString)"
        let expectation = self.expectation(description: "set, remove, verify")

        // Chain: set → remove → get (verify nil) in one expectation
        module.invoke(method: "setItem", args: [testKey, "to_remove"]) { _, _ in
            module.invoke(method: "removeItem", args: [testKey]) { _, removeError in
                XCTAssertNil(removeError, "removeItem should not return an error")

                module.invoke(method: "getItem", args: [testKey]) { result, getError in
                    XCTAssertNil(getError, "getItem should not return an error")
                    XCTAssertNil(result, "getItem should return nil after removal")
                    expectation.fulfill()
                }
            }
        }

        waitForExpectations(timeout: 20.0)
    }

    func testAsyncStorageGetItemMissingKeyReturnsError() {
        let module = AsyncStorageModule()
        let expectation = self.expectation(description: "getItem missing key")

        module.invoke(method: "getItem", args: []) { _, error in
            XCTAssertNotNil(error, "getItem without key should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    func testAsyncStorageSetItemMissingArgsReturnsError() {
        let module = AsyncStorageModule()
        let expectation = self.expectation(description: "setItem missing args")

        module.invoke(method: "setItem", args: ["keyOnly"]) { _, error in
            XCTAssertNotNil(error, "setItem with missing value should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    func testAsyncStorageUnknownMethod() {
        let module = AsyncStorageModule()
        let expectation = self.expectation(description: "unknown method")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    // MARK: - AnimationModule Tests

    func testAnimationModuleName() {
        let module = AnimationModule()
        XCTAssertEqual(module.moduleName, "Animation", "AnimationModule should be named 'Animation'")
    }

    func testAnimationModuleInvokeSyncReturnsNil() {
        let module = AnimationModule()
        let result = module.invokeSync(method: "timing", args: [])
        XCTAssertNil(result, "invokeSync should return nil for AnimationModule")
    }

    func testAnimationModuleUnknownMethodReturnsError() {
        let module = AnimationModule()
        let expectation = self.expectation(description: "unknown method")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            XCTAssertTrue(error!.contains("unknown method"), "Error should mention unknown method")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    /// Regression test: keyframe "scale" used to map to only
    /// "transform.scale.x", so a uniform scale keyframe stretched the view on
    /// the x axis instead of scaling it uniformly. It must drive both axes.
    func testAnimationModuleKeyframeScaleDrivesBothAxes() {
        XCTAssertEqual(
            AnimationModule.keyPaths(forKeyframeProperty: "scale"),
            ["transform.scale.x", "transform.scale.y"],
            "a uniform 'scale' keyframe should animate both the x and y scale axes"
        )
    }

    func testAnimationModuleKeyframeScaleXIsXAxisOnly() {
        XCTAssertEqual(AnimationModule.keyPaths(forKeyframeProperty: "scaleX"), ["transform.scale.x"])
    }

    func testAnimationModuleKeyframeScaleYIsYAxisOnly() {
        XCTAssertEqual(AnimationModule.keyPaths(forKeyframeProperty: "scaleY"), ["transform.scale.y"])
    }

    func testAnimationModuleInteractiveOptions() {
        XCTAssertTrue(AnimationModule.interactiveOptions.contains(.allowUserInteraction))
        XCTAssertTrue(AnimationModule.interactiveOptions.contains(.beginFromCurrentState))
    }

    /// Unspecified components must be preserved, specified ones replaced.
    func testAnimationModuleComposedTransformKeepsUnspecifiedComponents() {
        var base = CGAffineTransform(scaleX: 2, y: 3)
        base.tx = 10
        base.ty = 20

        let moved = AnimationModule.composedTransform(from: base, translateX: 5, translateY: nil, scaleX: nil, scaleY: nil)
        XCTAssertEqual(moved.tx, 5)
        XCTAssertEqual(moved.ty, 20)
        XCTAssertEqual(moved.a, 2)
        XCTAssertEqual(moved.d, 3)

        let scaled = AnimationModule.composedTransform(from: base, translateX: nil, translateY: nil, scaleX: 1, scaleY: nil)
        XCTAssertEqual(scaled.a, 1)
        XCTAssertEqual(scaled.d, 3)
        XCTAssertEqual(scaled.tx, 10)
        XCTAssertEqual(scaled.ty, 20)
    }

    func testAnimationModuleComposedTransformPreservesRotation() {
        let rotated = CGAffineTransform(rotationAngle: .pi / 2)
        let result = AnimationModule.composedTransform(from: rotated, translateX: nil, translateY: nil, scaleX: 2, scaleY: 2)
        XCTAssertEqual(hypot(result.a, result.b), 2, accuracy: 0.0001)
        XCTAssertEqual(hypot(result.c, result.d), 2, accuracy: 0.0001)
        XCTAssertEqual(atan2(result.b, result.a), .pi / 2, accuracy: 0.0001)
    }

    func testAnimationModuleAppliesTranslateAndScaleStyles() {
        let view = UIView(frame: CGRect(x: 0, y: 0, width: 50, height: 50))
        MainActor.assumeIsolated {
            AnimationModule.applyAnimatedStyles(
                ["opacity": 0.5, "translateY": 12, "scale": 1.5],
                to: view
            )
        }
        XCTAssertEqual(view.alpha, 0.5, accuracy: 0.0001)
        XCTAssertEqual(view.transform.ty, 12, accuracy: 0.0001)
        XCTAssertEqual(view.transform.a, 1.5, accuracy: 0.0001)
        XCTAssertEqual(view.transform.d, 1.5, accuracy: 0.0001)

        // translateX alone keeps the earlier translateY and scale.
        MainActor.assumeIsolated {
            AnimationModule.applyAnimatedStyles(["translateX": -30], to: view)
        }
        XCTAssertEqual(view.transform.tx, -30, accuracy: 0.0001)
        XCTAssertEqual(view.transform.ty, 12, accuracy: 0.0001)
        XCTAssertEqual(view.transform.a, 1.5, accuracy: 0.0001)
    }

    func testAnimationModuleKeyframeUnknownPropertyReturnsNil() {
        XCTAssertNil(AnimationModule.keyPaths(forKeyframeProperty: "unknownProp"), "an unrecognized keyframe property should not produce an animation")
    }

    // MARK: - NetworkModule Tests

    @MainActor
    func testNetworkModuleName() {
        let module = NetworkModule(bridge: NativeBridge.shared)
        XCTAssertEqual(module.moduleName, "Network", "NetworkModule should be named 'Network'")
    }

    @MainActor
    func testNetworkModuleGetStatusReturnsInfo() {
        let module = NetworkModule(bridge: NativeBridge.shared)
        let expectation = self.expectation(description: "getStatus callback")

        module.invoke(method: "getStatus", args: []) { result, error in
            XCTAssertNil(error, "getStatus should not return an error")
            XCTAssertNotNil(result, "getStatus should return connection info")

            if let info = result as? [String: Any] {
                XCTAssertNotNil(info["isConnected"], "Should include isConnected")
                XCTAssertNotNil(info["connectionType"], "Should include connectionType")
            }
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    @MainActor
    func testNetworkModuleUnknownMethod() {
        let module = NetworkModule(bridge: NativeBridge.shared)
        let expectation = self.expectation(description: "unknown method")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    @MainActor
    func testNetworkModuleInvokeSyncReturnsNil() {
        let module = NetworkModule(bridge: NativeBridge.shared)
        let result = module.invokeSync(method: "getStatus", args: [])
        XCTAssertNil(result, "invokeSync should return nil")
    }

    // MARK: - KeyboardModule Tests

    func testKeyboardModuleName() {
        let module = KeyboardModule()
        XCTAssertEqual(module.moduleName, "Keyboard", "KeyboardModule should be named 'Keyboard'")
    }

    @MainActor
    func testKeyboardModuleDismissResolvesCallbackExactlyOnceOnMainThread() {
        let module = KeyboardModule()

        // The visible effect of `dismiss` cannot be asserted in this test host.
        // `KeyboardModule` dismisses via
        // `UIApplication.shared.sendAction(#selector(UIResponder
        // .resignFirstResponder), to: nil, from: nil, for: nil)`, which UIKit
        // routes to the *application's* key window's first responder. Verified
        // on the iPhone 17 simulator: inside the headless `xctest` process a
        // `makeKeyAndVisible()` test window does report `isKeyWindow == true`
        // and `becomeFirstResponder()` succeeds, but
        // `UIApplication.shared.keyWindow` does not resolve to it (the host has
        // no scene-attached app window), so `sendAction(to: nil)` returns false
        // and nothing resigns. Asserting the resignation here would pin the
        // test to that host quirk and fail inside a real app.
        //
        // What is asserted instead is the contract the bridge depends on.
        let expectation = self.expectation(description: "dismiss callback")
        var callbackCount = 0
        var deliveredOnMainThread = false

        module.invoke(method: "dismiss", args: []) { result, error in
            callbackCount += 1
            deliveredOnMainThread = Thread.isMainThread
            XCTAssertNil(error, "dismiss should not return an error")
            XCTAssertNil(result, "dismiss has no payload to resolve")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)

        XCTAssertEqual(callbackCount, 1, "dismiss must resolve the JS callback exactly once")
        XCTAssertTrue(deliveredOnMainThread, "the dismiss callback must be delivered on the main thread")
    }

    func testKeyboardModuleGetHeight() {
        let module = KeyboardModule()
        let expectation = self.expectation(description: "getHeight callback")

        module.invoke(method: "getHeight", args: []) { result, error in
            XCTAssertNil(error, "getHeight should not return an error")
            XCTAssertNotNil(result, "getHeight should return keyboard info")

            if let info = result as? [String: Any] {
                XCTAssertNotNil(info["height"], "Should include height")
                XCTAssertNotNil(info["isVisible"], "Should include isVisible")
            }
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    func testKeyboardModuleUnknownMethod() {
        let module = KeyboardModule()
        let expectation = self.expectation(description: "unknown method")

        module.invoke(method: "nonexistent", args: []) { _, error in
            XCTAssertNotNil(error, "Unknown method should return an error")
            expectation.fulfill()
        }

        waitForExpectations(timeout: 2.0)
    }

    // MARK: - NativeModule Protocol Default Implementation

    func testNativeModuleDefaultInvokeSyncReturnsNil() {
        let module = HapticsModule()
        let result = module.invokeSync(method: "vibrate", args: ["light"])
        XCTAssertNil(result, "Default invokeSync should return nil")
    }
}
#endif
