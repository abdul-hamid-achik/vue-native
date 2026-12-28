#if canImport(UIKit)
import UIKit

/// Native module providing screen-reader (VoiceOver) accessibility helpers.
///
/// Methods:
///   - announce(message: String) -- announce a message via VoiceOver without moving focus
///   - setFocus(nodeId: Int) -- move VoiceOver accessibility focus to the view for nodeId
///   - getReduceMotion() -- resolves `{ enabled }` (Settings > Accessibility > Motion)
///
/// Events: `accessibility:reduceMotion { enabled }` when that setting changes.
///
/// Backs the `useAccessibility()` composable on the JS side. All UIKit and
/// view-registry access happens on the main thread; failures are reported
/// best-effort through the callback rather than crashing.
final class AccessibilityModule: NativeModule {
    let moduleName = "Accessibility"

    /// Test seams.
    var isReduceMotionEnabled: () -> Bool = { UIAccessibility.isReduceMotionEnabled }
    var dispatchEvent: (String, [String: Any]) -> Void = { name, payload in
        MainActor.assumeIsolated { NativeBridge.shared.dispatchGlobalEvent(name, payload: payload) }
    }
    private var motionObserver: NSObjectProtocol?

    init() {
        motionObserver = NotificationCenter.default.addObserver(
            forName: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            self.dispatchEvent("accessibility:reduceMotion", ["enabled": self.isReduceMotionEnabled()])
        }
    }

    func destroy() {
        if let motionObserver { NotificationCenter.default.removeObserver(motionObserver) }
        motionObserver = nil
    }

    func invoke(method: String, args: [Any], callback: @escaping (Any?, String?) -> Void) {
        switch method {
        case "announce":
            guard let message = args.first as? String else {
                callback(nil, "announce: missing message")
                return
            }
            DispatchQueue.main.async {
                UIAccessibility.post(notification: .announcement, argument: message)
                callback(nil, nil)
            }

        case "setFocus":
            // JS numbers frequently cross the bridge as Double, so accept either.
            guard let nodeId = args.first.flatMap({ $0 as? Int ?? ($0 as? Double).map(Int.init) }) else {
                callback(nil, "setFocus: missing nodeId")
                return
            }
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let view = NativeBridge.shared.view(forId: nodeId) else {
                        callback(nil, "setFocus: view \(nodeId) not found")
                        return
                    }
                    UIAccessibility.post(notification: .screenChanged, argument: view)
                    callback(nil, nil)
                }
            }

        case "getReduceMotion":
            DispatchQueue.main.async { [weak self] in
                callback(["enabled": self?.isReduceMotionEnabled() ?? false], nil)
            }

        default:
            callback(nil, "AccessibilityModule: Unknown method '\(method)'")
        }
    }
}
#endif
