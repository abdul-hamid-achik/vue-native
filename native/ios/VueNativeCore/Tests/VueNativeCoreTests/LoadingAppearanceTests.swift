#if canImport(UIKit)
import XCTest
import UIKit
@testable import VueNativeCore

private final class WhiteLoadingViewController: VueNativeViewController {
    override var loadingBackgroundColor: UIColor { .white }
}

@MainActor
final class LoadingAppearanceTests: XCTestCase {
    func testLoadingBackgroundIsBlackByDefaultAndConfigurable() {
        let standard = VueNativeViewController()
        standard.loadViewIfNeeded()
        XCTAssertEqual(standard.view.backgroundColor, .black)

        let custom = WhiteLoadingViewController()
        custom.loadViewIfNeeded()
        XCTAssertEqual(custom.view.backgroundColor, .white)
    }

    func testColorSchemeIsReadableBeforeTheBundleRuns() {
        let host = UIViewController()
        host.overrideUserInterfaceStyle = .dark
        let ready = expectation(description: "context")
        JSRuntime.shared.initializeForHost { ready.fulfill() }
        wait(for: [ready], timeout: 5)

        NativeBridge.shared.initialize(rootViewController: host)

        let read = expectation(description: "global")
        var scheme: String?
        JSRuntime.shared.evaluateScript("String(globalThis.__VN_colorScheme)") { value in
            scheme = value?.toString()
            read.fulfill()
        }
        wait(for: [read], timeout: 5)
        XCTAssertEqual(scheme, "dark")
    }
}
#endif
