import JavaScriptCore
import AppKit
import VueNativeShared

/// The main bridge between JavaScript and native AppKit.
///
/// Responsibilities:
/// - Registers `__VN_flushOperations` on JSContext to receive batched ops from JS
/// - Parses operation batches (JSON) and processes them on the main thread
/// - Maintains `viewRegistry` mapping node IDs to native NSViews
/// - Triggers layout relayout after processing each batch
/// - Dispatches native events back to JS via `dispatchEventToJS`
///
/// Thread safety:
/// - `__VN_flushOperations` is called on the JS queue
/// - JSON parsing happens on the JS queue
/// - All NSView operations dispatch to main thread
/// - `viewRegistry` is only accessed on the main thread
/// - `eventHandlers` is only accessed on the main thread
@MainActor
public final class NativeBridge: @preconcurrency NativeEventDispatcher {

    // MARK: - Singleton

    public static let shared = NativeBridge()

    // MARK: - Properties

    /// Maps node IDs to their native NSViews. Accessed only on main thread.
    private var viewRegistry: [Int: NSView] = [:]

    /// Maps node IDs to their component type strings. Accessed only on main thread.
    private var typeRegistry: [Int: String] = [:]

    /// Maps (nodeId, eventName) to event handler closures. Accessed only on main thread.
    private var eventHandlers: [String: (Any?) -> Void] = [:]

    /// Reverse index: maps nodeId to the set of event handler keys for that node.
    private var eventKeysPerNode: [Int: Set<String>] = [:]

    /// Maps each child node ID to its parent node ID.
    private var nodeParent: [Int: Int] = [:]

    /// Reverse index: maps parent node ID to an ordered list of child node IDs.
    private var childrenOf: [Int: [Int]] = [:]

    /// Node IDs whose view is an `NSScrollView`. After each layout pass, each
    /// registered scroll view's `documentView` is resized to fit its content
    /// -- see `VScrollViewFactory.layoutDocumentView(for:)`. Mirrors iOS's
    /// `scrollViewNodeIDs` / `updateScrollViewContentSizes()`.
    private var scrollViewNodeIDs: Set<Int> = []

    /// The root NSView that contains all rendered native views.
    private weak var rootView: NSView?
    private var rootConstraints: [NSLayoutConstraint] = []
    private var modalConstraints: [NSLayoutConstraint] = []
    private var appearanceObserver: NSObjectProtocol?

    /// The window's content view that hosts everything.
    private weak var contentView: NSView?
    private var activeHostID: UUID?

    /// The component registry for creating views and handling props/events.
    private let registry = ComponentRegistry.shared

    /// Reference to the JS runtime.
    private let runtime = JSRuntime.shared

    /// Identifies the native host / JavaScript world that owns asynchronous
    /// module callbacks. Host replacement, reset, and reload all advance this
    /// value before releasing old state so late completions cannot resolve a
    /// callback ID that has since been reused by a fresh JS context.
    private var nativeCallbackGeneration: UInt64 = 0

    // MARK: - Teleport Support

    /// Maps teleport marker IDs (start, end) for cleanup.
    private var teleportMarkers: [Int: (start: Int, end: Int)] = [:]

    /// Maps parent node IDs to their teleport containers.
    private var teleportContainers: [Int: NSView] = [:]

    /// Modal container for teleporting modal content.
    private lazy var modalContainer: NSView = {
        let container = FlippedView()
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor
        container.translatesAutoresizingMaskIntoConstraints = false
        return container
    }()

    // MARK: - Initialization

    private init() {}

    // MARK: - Bridge Function Registration

    /// Register `__VN_flushOperations`, `__VN_teardown`, `__VN_log`, and `__VN_handleError`
    /// on the given JSContext.
    /// The system appearance, readable by JS before any module call answers.
    nonisolated private static func setColorScheme(_ scheme: String, in context: JSContext) {
        context.setObject(scheme, forKeyedSubscript: "__VN_colorScheme" as NSString)
    }

    private static func systemColorScheme() -> String {
        NSApplication.shared.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? "dark" : "light"
    }

    nonisolated private func registerBridgeFunctions(on context: JSContext) {
        let flushOps: @convention(block) (JSValue) -> Void = { [weak self] opsValue in
            guard let self = self else { return }
            guard let jsonString = opsValue.toString(), !jsonString.isEmpty else {
                NSLog("[VueNative macOS Bridge] Warning: Empty operations batch")
                return
            }

            guard let data = jsonString.data(using: .utf8),
                  let operations = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
                NSLog("[VueNative macOS Bridge] Error: Failed to parse operations JSON")
                return
            }

            Task { @MainActor [weak self] in
                self?.processOperations(operations)
            }
        }
        context.setObject(flushOps, forKeyedSubscript: "__VN_flushOperations" as NSString)

        let teardown: @convention(block) () -> Void = {
            NSLog("[VueNative macOS] Teardown called from JS")
        }
        context.setObject(teardown, forKeyedSubscript: "__VN_teardown" as NSString)

        let log: @convention(block) (JSValue) -> Void = { message in
            NSLog("[VueNative macOS JS] \(message.toString() ?? "")")
        }
        context.setObject(log, forKeyedSubscript: "__VN_log" as NSString)

        let handleError: @convention(block) (JSValue) -> Void = { errorInfoValue in
            let jsonString = errorInfoValue.toString() ?? "{}"
            NSLog("[VueNative macOS Error] %@", jsonString)

            if let data = jsonString.data(using: .utf8),
               let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                let message = info["message"] as? String ?? "Unknown error"
                let stack = info["stack"] as? String ?? ""
                let componentName = info["componentName"] as? String ?? "unknown"
                NSLog("[VueNative macOS Error] Component: %@, Message: %@", componentName, message)
                if !stack.isEmpty {
                    NSLog("[VueNative macOS Error] Stack: %@", stack)
                }
            }
        }
        context.setObject(handleError, forKeyedSubscript: "__VN_handleError" as NSString)
    }

    // MARK: - Setup

    /// Initialize the bridge. Must be called after JSRuntime.initialize().
    ///
    /// - Warning: the bridge is a **process-wide singleton**. Calling this a
    ///   second time with a different `contentView` (i.e. a second
    ///   `VueNativeWindowController`) does not create a second Vue app: the
    ///   first host's view registry is torn down, every native module is
    ///   destroyed and re-registered, and `JSRuntime` installs a fresh context
    ///   after running `__VN_teardown`. The first window keeps its views on
    ///   screen but stops receiving updates. Per-window bridges are not
    ///   implemented; this diagnostic exists so the failure is loud instead of
    ///   looking like a random blank/frozen window.
    public func initialize(contentView: NSView, hostID: UUID? = nil) {
        // The bridge is process-wide but host windows can be replaced. Clear
        // the old hierarchy while the old contentView is still available so
        // constraints and the distributed appearance observer cannot leak
        // into the next host.
        if let currentHost = self.contentView,
           currentHost !== contentView {
            NSLog("""
            [VueNative macOS Bridge] WARNING: NativeBridge.initialize() was called for a second host \
            contentView while another one was still installed. NativeBridge and JSRuntime are process \
            singletons, so the previous window's %d registered views are being torn down, all native \
            modules are destroyed and re-registered, and the JS context is recreated. The previous \
            window will keep showing its last-rendered views but will no longer update. \
            Multi-window hosting requires a per-window bridge and is not supported.
            """, viewRegistry.count)
            clearManagedViewState()
        }
        self.contentView = contentView
        activeHostID = hostID

        let runtime = self.runtime

        let colorScheme = Self.systemColorScheme()
        runtime.jsQueue.async { [weak self] in
            guard let self = self, let context = runtime.context else { return }
            self.registerBridgeFunctions(on: context)
            Self.setColorScheme(colorScheme, in: context)
        }

        // Register all native modules, passing self as event dispatcher and
        // a view lookup closure for modules that need to reference views (e.g. Animation).
        NativeModuleRegistry.shared.registerDefaults(
            dispatcher: self,
            viewLookup: { [weak self] nodeId in self?.view(forId: nodeId) },
            nodeSnapshot: { [weak self] in self?.inspectionSnapshot() ?? [] }
        )
    }

    @discardableResult
    func releaseHost(hostID: UUID) -> Bool {
        guard activeHostID == hostID else { return false }
        reset()
        contentView = nil
        activeHostID = nil
        return true
    }

    // MARK: - Operation Processing

    private static let treeMutationOps: Set<String> = [
        "create", "createText", "appendChild", "insertBefore", "removeChild",
        "setRootView", "setText", "setElementText"
    ]

    private static let layoutAffectingStyles: Set<String> = [
        "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight",
        "flex", "flexGrow", "flexShrink", "flexBasis", "flexDirection",
        "flexWrap", "alignItems", "alignSelf", "alignContent", "justifyContent",
        "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
        "paddingHorizontal", "paddingVertical", "paddingStart", "paddingEnd",
        "margin", "marginTop", "marginRight", "marginBottom", "marginLeft",
        "marginHorizontal", "marginVertical", "marginStart", "marginEnd",
        "gap", "rowGap", "columnGap",
        "position", "top", "right", "bottom", "left", "start", "end",
        "aspectRatio", "display", "overflow", "direction",
    ]

    func processOperations(_ operations: [[String: Any]]) {
        dispatchPrecondition(condition: .onQueue(.main))
        #if DEBUG
        NSLog("[VueNative macOS Bridge] Processing %d operations", operations.count)
        #endif

        var needsLayout = false

        for operation in operations {
            guard let op = operation["op"] as? String,
                  let args = operation["args"] as? [Any] else {
                NSLog("[VueNative macOS Bridge] Warning: Invalid operation format: \(operation)")
                continue
            }

            PerformanceModule.recordBridgeOperations(1)

            if !needsLayout && NativeBridge.treeMutationOps.contains(op) {
                needsLayout = true
            }

            if !needsLayout && op == "updateStyle",
               args.count >= 2,
               let styles = args[1] as? [String: Any] {
                for key in styles.keys where NativeBridge.layoutAffectingStyles.contains(key) {
                    needsLayout = true
                    break
                }
            }

            switch op {
            case "create":
                handleCreate(args: args)
            case "createText":
                handleCreateText(args: args)
            case "setText":
                handleSetText(args: args)
            case "setElementText":
                handleSetElementText(args: args)
            case "updateProp":
                handleUpdateProp(args: args)
            case "updateStyle":
                handleUpdateStyle(args: args)
            case "appendChild":
                handleAppendChild(args: args)
            case "insertBefore":
                handleInsertBefore(args: args)
            case "removeChild":
                handleRemoveChild(args: args)
            case "addEventListener":
                handleAddEventListener(args: args)
            case "removeEventListener":
                handleRemoveEventListener(args: args)
            case "setRootView":
                handleSetRootView(args: args)
            case "createTeleport":
                handleCreateTeleport(args: args)
            case "removeTeleport":
                handleRemoveTeleport(args: args)
            case "teleportTo":
                handleTeleportTo(args: args)
            case "invokeNativeModule":
                handleInvokeNativeModule(args: args)
            case "invokeNativeModuleSync":
                handleInvokeNativeModuleSync(args: args)
            default:
                NSLog("[VueNative macOS Bridge] Warning: Unknown operation '\(op)'")
            }
        }

        if needsLayout {
            triggerLayout()
        }
    }

    // MARK: - Operation Handlers

    /// create: [nodeId: Int, type: String]
    private func handleCreate(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let type = args[1] as? String else {
            NSLog("[VueNative macOS Bridge] Error: Invalid create args: \(args)")
            return
        }

        guard let view = registry.createView(type: type) else {
            NSLog("[VueNative macOS Bridge] Error: Failed to create view for type '\(type)'")
            return
        }

        viewRegistry[nodeId] = view
        typeRegistry[nodeId] = type
        if view is NSScrollView {
            scrollViewNodeIDs.insert(nodeId)
        }
    }

    /// createText: [nodeId: Int, text: String]
    private func handleCreateText(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let text = args[1] as? String else {
            NSLog("[VueNative macOS Bridge] Error: Invalid createText args: \(args)")
            return
        }

        guard let view = registry.createView(type: "VText") else { return }

        if let textField = view as? NSTextField {
            textField.stringValue = text
            textField.ensureLayoutNode().markDirty()
        }

        viewRegistry[nodeId] = view
        typeRegistry[nodeId] = "VText"
    }

    /// setText: [nodeId: Int, text: String]
    private func handleSetText(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let text = args[1] as? String else {
            return
        }

        guard let view = viewRegistry[nodeId] else { return }

        if let textField = view as? NSTextField {
            textField.stringValue = text
            textField.ensureLayoutNode().markDirty()
        }

        if let parentId = nodeParent[nodeId] {
            refreshTextHierarchy(startingAt: parentId)
        }
    }

    /// setElementText: [nodeId: Int, text: String]
    private func handleSetElementText(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let text = args[1] as? String else {
            return
        }

        guard let view = viewRegistry[nodeId] else { return }

        if let textField = view as? NSTextField {
            textField.stringValue = text
            textField.ensureLayoutNode().markDirty()
        } else {
            if let existingTextField = view.subviews.first(where: { $0 is NSTextField }) as? NSTextField {
                existingTextField.stringValue = text
                existingTextField.ensureLayoutNode().markDirty()
            }
        }

        if let parentId = nodeParent[nodeId] {
            refreshTextHierarchy(startingAt: parentId)
        }
    }

    /// updateProp: [nodeId: Int, key: String, value: Any?]
    private func handleUpdateProp(args: [Any]) {
        guard args.count >= 3,
              let nodeId = asInt(args[0]),
              let key = args[1] as? String else {
            return
        }

        guard let view = viewRegistry[nodeId] else { return }
        let value: Any? = (args[2] is NSNull) ? nil : args[2]
        registry.updateProp(view: view, key: key, value: value)
    }

    /// updateStyle: [nodeId: Int, styles: [String: Any]]
    private func handleUpdateStyle(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let styles = args[1] as? [String: Any] else {
            return
        }

        guard let view = viewRegistry[nodeId] else { return }

        for (key, value) in styles {
            let resolvedValue: Any? = (value is NSNull) ? nil : value
            if let type = typeRegistry[nodeId], let factory = registry.factory(for: type) {
                factory.updateProp(view: view, key: key, value: resolvedValue)
            } else {
                StyleEngine.apply(key: key, value: resolvedValue, to: view)
            }
        }
    }

    /// appendChild: [parentId: Int, childId: Int]
    private func handleAppendChild(args: [Any]) {
        guard args.count >= 2,
              let parentId = asInt(args[0]),
              let childId = asInt(args[1]) else {
            return
        }

        guard let parentView = viewRegistry[parentId],
              let childView = viewRegistry[childId] else {
            return
        }

        moveChild(childView, id: childId, to: parentView, parentId: parentId, before: nil)
    }

    /// insertBefore: [parentId: Int, childId: Int, beforeId: Int]
    private func handleInsertBefore(args: [Any]) {
        guard args.count >= 3,
              let parentId = asInt(args[0]),
              let childId = asInt(args[1]),
              let beforeId = asInt(args[2]) else {
            return
        }

        guard let parentView = viewRegistry[parentId],
              let childView = viewRegistry[childId],
              let beforeView = viewRegistry[beforeId] else {
            return
        }

        // A keyed diff can ask us to insert a node before itself. There is
        // nothing to move in that case, and detaching it would invalidate the
        // anchor before the native factory sees it.
        guard childId != beforeId else { return }

        moveChild(childView, id: childId, to: parentView, parentId: parentId, before: (beforeId, beforeView))
    }

    /// Move (or insert) a child while keeping the bridge's logical ownership
    /// map in lockstep with AppKit and custom containers such as VList/VText.
    /// AppKit reparents normal views automatically, but custom factories keep
    /// their own ordered arrays, so they must be asked to detach first.
    private func moveChild(
        _ childView: NSView,
        id childId: Int,
        to parentView: NSView,
        parentId: Int,
        before anchor: (id: Int, view: NSView)?
    ) {
        detachChildForMove(childView, id: childId)

        var siblings = childrenOf[parentId, default: []]
        siblings.removeAll { $0 == childId }
        if let anchor, let index = siblings.firstIndex(of: anchor.id) {
            siblings.insert(childId, at: index)
        } else {
            siblings.append(childId)
        }
        childrenOf[parentId] = siblings
        nodeParent[childId] = parentId

        let container = childContainer(for: parentView)
        if let factory = ComponentRegistry.factory(for: parentView) {
            factory.insertChild(childView, into: container, before: anchor?.view)
        } else if let anchor = anchor,
                  container.subviews.contains(anchor.view) {
            container.addSubview(childView, positioned: .below, relativeTo: anchor.view)
        } else {
            container.addSubview(childView)
        }

        refreshTextHierarchy(startingAt: parentId)
    }

    /// Detach a node for a move without unregistering it or its descendants.
    /// `handleRemoveChild` remains the destructive path used for unmounts.
    private func detachChildForMove(_ childView: NSView, id childId: Int) {
        guard let oldParentId = nodeParent[childId] else { return }

        childrenOf[oldParentId]?.removeAll { $0 == childId }

        guard let oldParentView = viewRegistry[oldParentId] else {
            childView.removeFromSuperview()
            return
        }

        let oldContainer = childContainer(for: oldParentView)
        if let oldFactory = ComponentRegistry.factory(for: oldParentView) {
            oldFactory.removeChild(childView, from: oldContainer)
        } else {
            childView.removeFromSuperview()
        }

        refreshTextHierarchy(startingAt: oldParentId)
    }

    /// Returns the view that children should be inserted into.
    private func childContainer(for view: NSView) -> NSView {
        // For scroll views, children go into the documentView.
        if let scrollView = view as? NSScrollView,
           let docView = scrollView.documentView {
            return docView
        }
        return view
    }

    /// removeChild: [childId: Int]
    private func handleRemoveChild(args: [Any]) {
        guard args.count >= 1,
              let childId = asInt(args[0]) else {
            return
        }

        guard let childView = viewRegistry[childId] else { return }
        let removingRoot = childView === rootView

        removeDescendantsFromIndex(childId)

        if let parentId = nodeParent[childId],
           let parentView = viewRegistry[parentId],
           let factory = ComponentRegistry.factory(for: parentView) {
            let container = childContainer(for: parentView)
            factory.removeChild(childView, from: container)
        } else {
            childView.removeFromSuperview()
        }

        if let parentId = nodeParent[childId] {
            childrenOf[parentId]?.removeAll { $0 == childId }
            refreshTextHierarchy(startingAt: parentId)
        }

        cleanupNodeRegistries(childId)

        if removingRoot {
            clearRootConstraints()
            rootView = nil
        }
    }

    /// VText renders logical text-node children as one AppKit label. Keep that
    /// composed value synchronized when a child changes, moves, or is removed,
    /// including through nested VText elements.
    private func refreshTextHierarchy(startingAt nodeId: Int) {
        var currentId: Int? = nodeId

        while let id = currentId,
              typeRegistry[id] == "VText",
              let label = viewRegistry[id] as? NSTextField {
            let text = childrenOf[id, default: []].compactMap { childId in
                (viewRegistry[childId] as? NSTextField)?.stringValue
            }.joined()
            label.stringValue = text
            label.ensureLayoutNode().markDirty()
            currentId = nodeParent[id]
        }
    }

    private func cleanupNodeRegistries(_ nodeId: Int) {
        if let view = viewRegistry[nodeId] {
            if let keys = eventKeysPerNode[nodeId] {
                let prefix = "\(nodeId):"
                for key in keys where key.hasPrefix(prefix) {
                    registry.removeEventListener(
                        view: view,
                        event: String(key.dropFirst(prefix.count))
                    )
                }
            }
            registry.destroyView(view: view)
        }

        nodeParent.removeValue(forKey: nodeId)
        viewRegistry.removeValue(forKey: nodeId)
        typeRegistry.removeValue(forKey: nodeId)
        childrenOf.removeValue(forKey: nodeId)
        scrollViewNodeIDs.remove(nodeId)

        if let keys = eventKeysPerNode.removeValue(forKey: nodeId) {
            for key in keys {
                eventHandlers.removeValue(forKey: key)
            }
        }
    }

    private func removeDescendantsFromIndex(_ nodeId: Int) {
        guard let children = childrenOf[nodeId] else { return }
        for childId in children {
            removeDescendantsFromIndex(childId)
            cleanupNodeRegistries(childId)
        }
    }

    /// addEventListener: [nodeId: Int, eventName: String, callbackId: Int]
    private func handleAddEventListener(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let eventName = args[1] as? String else {
            return
        }

        guard let view = viewRegistry[nodeId] else { return }

        let handlerKey = "\(nodeId):\(eventName)"

        let handler: (Any?) -> Void = { [weak self] payload in
            self?.dispatchEventToJS(nodeId: nodeId, eventName: eventName, payload: payload)
        }

        eventHandlers[handlerKey] = handler
        eventKeysPerNode[nodeId, default: []].insert(handlerKey)

        registry.addEventListener(view: view, event: eventName, handler: handler)
    }

    /// removeEventListener: [nodeId: Int, eventName: String]
    private func handleRemoveEventListener(args: [Any]) {
        guard args.count >= 2,
              let nodeId = asInt(args[0]),
              let eventName = args[1] as? String else {
            return
        }

        let handlerKey = "\(nodeId):\(eventName)"
        eventHandlers.removeValue(forKey: handlerKey)
        eventKeysPerNode[nodeId]?.remove(handlerKey)

        if let view = viewRegistry[nodeId] {
            registry.removeEventListener(view: view, event: eventName)
        }
    }

    /// setRootView: [nodeId: Int]
    private func handleSetRootView(args: [Any]) {
        guard args.count >= 1,
              let nodeId = asInt(args[0]) else {
            return
        }

        NSLog("[VueNative macOS Bridge] handleSetRootView called with nodeId=%d", nodeId)

        guard let view = viewRegistry[nodeId] else {
            NSLog("[VueNative macOS Bridge] Error: Root view \(nodeId) not found in registry")
            return
        }

        guard let contentView = contentView else {
            NSLog("[VueNative macOS Bridge] Error: No content view set")
            return
        }

        NSLog("[VueNative macOS Bridge] Setting up root view, contentView bounds: %.1f x %.1f", contentView.bounds.width, contentView.bounds.height)

        if let oldRoot = rootView, oldRoot !== view {
            oldRoot.removeFromSuperview()
        }
        clearRootConstraints()
        rootView = view
        view.translatesAutoresizingMaskIntoConstraints = false

        contentView.addSubview(view)

        // Pin root view to content view edges
        rootConstraints = [
            view.topAnchor.constraint(equalTo: contentView.topAnchor),
            view.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            view.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
        ]
        NSLayoutConstraint.activate(rootConstraints)

        contentView.needsLayout = true
        contentView.layoutSubtreeIfNeeded()

        DispatchQueue.main.async { [weak self] in
            self?.triggerLayoutWithRetries(remaining: 3)
        }

        // Monitor dark mode changes
        setupAppearanceObserver()

        installModalContainerIfNeeded()
    }

    /// Set up observation for dark mode (effective appearance) changes.
    private func setupAppearanceObserver() {
        guard appearanceObserver == nil else { return }

        // On macOS, observe NSApp.effectiveAppearance via KVO
        // or use DistributedNotificationCenter for theme changes.
        appearanceObserver = DistributedNotificationCenter.default().addObserver(
            forName: NSNotification.Name("AppleInterfaceThemeChangedNotification"),
            object: nil,
            queue: .main
        ) { [weak self] _ in
            let isDark = NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            Task { @MainActor [weak self] in
                guard let self else { return }
                // `FlippedView.viewDidChangeEffectiveAppearance` covers the
                // flipped views that make up most of a Vue Native tree, but
                // `NSTextField`, `NSScrollView` and friends are plain AppKit
                // classes with no such override. Walk the registry so every
                // managed view re-resolves its style colors.
                for view in self.viewRegistry.values {
                    if StyleEngine.hasDynamicColors(view) {
                        StyleEngine.reapplyDynamicColors(on: view)
                    }
                }
                let runtime = self.runtime
                let scheme = isDark ? "dark" : "light"
                runtime.jsQueue.async {
                    if let context = runtime.context { Self.setColorScheme(scheme, in: context) }
                }
                self.dispatchGlobalEvent(
                    "colorScheme:change",
                    payload: ["colorScheme": isDark ? "dark" : "light"]
                )
            }
        }
    }

    // MARK: - Teleport Handlers

    private func handleCreateTeleport(args: [Any]) {
        guard args.count >= 3,
              let parentId = asInt(args[0]),
              let startId = asInt(args[1]),
              let endId = asInt(args[2]) else {
            NSLog("[VueNative macOS Bridge] Error: Invalid createTeleport args: \(args)")
            return
        }

        guard let parentView = viewRegistry[parentId] else {
            NSLog("[VueNative macOS Bridge] Error: Parent view not found for teleport (id: \(parentId))")
            return
        }

        teleportMarkers[parentId] = (start: startId, end: endId)

        let container = FlippedView()
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor
        parentView.addSubview(container)
        teleportContainers[parentId] = container
    }

    private func handleRemoveTeleport(args: [Any]) {
        guard args.count >= 1,
              let parentId = asInt(args[0]) else {
            NSLog("[VueNative macOS Bridge] Error: Invalid removeTeleport args: \(args)")
            return
        }

        teleportContainers.removeValue(forKey: parentId)?.removeFromSuperview()
        teleportMarkers.removeValue(forKey: parentId)
    }

    private func handleTeleportTo(args: [Any]) {
        guard args.count >= 2,
              let target = args[0] as? String,
              let nodeId = asInt(args[1]) else {
            NSLog("[VueNative macOS Bridge] Error: Invalid teleportTo args: \(args)")
            return
        }

        guard let targetView = getTeleportTarget(target) else {
            NSLog("[VueNative macOS Bridge] Warning: Teleport target '\(target)' not found")
            return
        }

        guard let childView = viewRegistry[nodeId] else {
            NSLog("[VueNative macOS Bridge] Warning: Node view not found for teleport (id: \(nodeId))")
            return
        }

        childView.removeFromSuperview()
        childView.translatesAutoresizingMaskIntoConstraints = false
        targetView.addSubview(childView)
        NSLayoutConstraint.activate([
            childView.topAnchor.constraint(equalTo: targetView.topAnchor),
            childView.leadingAnchor.constraint(equalTo: targetView.leadingAnchor),
            childView.trailingAnchor.constraint(equalTo: targetView.trailingAnchor),
            childView.bottomAnchor.constraint(equalTo: targetView.bottomAnchor),
        ])
    }

    private func getTeleportTarget(_ target: String) -> NSView? {
        switch target {
        case "root":
            return rootView
        case "modal":
            installModalContainerIfNeeded()
            return modalContainer
        default:
            return nil
        }
    }

    private func installModalContainerIfNeeded() {
        guard let rootView, modalContainer.superview !== rootView else { return }
        modalContainer.removeFromSuperview()
        NSLayoutConstraint.deactivate(modalConstraints)
        modalConstraints.removeAll()
        rootView.addSubview(modalContainer)
        modalConstraints = [
            modalContainer.topAnchor.constraint(equalTo: rootView.topAnchor),
            modalContainer.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            modalContainer.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            modalContainer.bottomAnchor.constraint(equalTo: rootView.bottomAnchor),
        ]
        NSLayoutConstraint.activate(modalConstraints)
    }

    // MARK: - Native Module Handlers

    private func handleInvokeNativeModule(args: [Any]) {
        guard args.count >= 4,
              let moduleName = args[0] as? String,
              let methodName = args[1] as? String,
              let moduleArgs = args[2] as? [Any],
              let callbackId = asInt(args[3]) else {
            NSLog("[VueNative macOS Bridge] Error: Invalid invokeNativeModule args: \(args)")
            return
        }

        let originatingGeneration = nativeCallbackGeneration
        NativeModuleRegistry.shared.invoke(
            module: moduleName,
            method: methodName,
            args: moduleArgs
        ) { [weak self] result, error in
            Task { @MainActor [weak self] in
                guard let self,
                      self.nativeCallbackGeneration == originatingGeneration else {
                    return
                }
                self.resolveNativeCallback(callbackId: callbackId, result: result, error: error)
            }
        }
    }

    private func handleInvokeNativeModuleSync(args: [Any]) {
        guard args.count >= 3,
              let moduleName = args[0] as? String,
              let methodName = args[1] as? String,
              let moduleArgs = args[2] as? [Any] else {
            NSLog("[VueNative macOS Bridge] Error: Invalid invokeNativeModuleSync args: \(args)")
            return
        }

        _ = NativeModuleRegistry.shared.invokeSync(
            module: moduleName,
            method: methodName,
            args: moduleArgs
        )
    }

    private func resolveNativeCallback(callbackId: Int, result: Any?, error: String?) {
        let safeResult: Any = result ?? NSNull()
        let safeError: Any = error ?? NSNull()
        runtime.callFunction("__VN_resolveCallback", withArguments: [callbackId, safeResult, safeError])
    }

    // MARK: - Layout

    /// Trigger layout on the root view using the LayoutNode system.
    private func triggerLayout() {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let rootView = rootView else { return }

        rootView.layoutSubtreeIfNeeded()

        let bounds = rootView.bounds
        #if DEBUG
        NSLog("[VueNative macOS Bridge] triggerLayout() rootView bounds: %.1f x %.1f", bounds.width, bounds.height)
        #endif

        guard bounds.width > 0 && bounds.height > 0 else {
            #if DEBUG
            NSLog("[VueNative macOS Bridge] triggerLayout() skipped: bounds not yet resolved")
            #endif
            ExternalLayoutRootRegistry.layoutAll()
            return
        }

        // Run layout using the LayoutNode system
        if let layoutNode = rootView.layoutNode {
            layoutNode.layout(availableWidth: bounds.width, availableHeight: bounds.height)
        }
        ExternalLayoutRootRegistry.layoutAll()

        // NSScrollView's documentView sits behind an NSClipView, which has no
        // LayoutNode of its own -- the recursive walk above never reaches it,
        // so its children never get positioned by the pass above (run after
        // ExternalLayoutRootRegistry so scroll views nested inside a modal
        // have their own scrollView frame already resolved).
        updateScrollViewDocumentSizes()
    }

    /// After the main layout pass, resize each registered scroll view's
    /// `documentView` to fit its content. See
    /// `VScrollViewFactory.layoutDocumentView(for:)`.
    private func updateScrollViewDocumentSizes() {
        for nodeId in scrollViewNodeIDs {
            if let scrollView = viewRegistry[nodeId] as? NSScrollView {
                VScrollViewFactory.layoutDocumentView(for: scrollView)
            }
        }
    }

    private func triggerLayoutWithRetries(remaining: Int) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard let rootView = rootView else { return }

        rootView.layoutSubtreeIfNeeded()
        let bounds = rootView.bounds

        if bounds.width > 0 && bounds.height > 0 {
            triggerLayout()
        } else if remaining > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                self?.triggerLayoutWithRetries(remaining: remaining - 1)
            }
        } else {
            NSLog("[VueNative macOS Bridge] triggerLayoutWithRetries exhausted -- root view bounds still zero")
        }
    }

    // MARK: - Event Dispatch to JS

    /// Dispatch a native event to the JS side.
    public func dispatchEventToJS(nodeId: Int, eventName: String, payload: Any?) {
        let safePayload: Any
        if let payload = payload {
            if JSONSerialization.isValidJSONObject(["v": payload]) {
                safePayload = payload
            } else if let str = payload as? String {
                safePayload = str
            } else if let num = payload as? NSNumber {
                safePayload = num
            } else {
                safePayload = NSNull()
            }
        } else {
            safePayload = NSNull()
        }

        runtime.callFunction("__VN_handleEvent", withArguments: [nodeId, eventName, safePayload])
    }

    /// Dispatch a global event to the JS side (not tied to any specific node).
    public func dispatchGlobalEvent(_ eventName: String, payload: [String: Any] = [:]) {
        let payloadJSON: String
        if let data = try? JSONSerialization.data(withJSONObject: payload),
           let str = String(data: data, encoding: .utf8) {
            payloadJSON = str
        } else {
            payloadJSON = "{}"
        }

        runtime.callFunction("__VN_handleGlobalEvent", withArguments: [eventName, payloadJSON])
    }

    // MARK: - View Registry Access

    /// Get a view from the registry by node ID. Must be called on main thread.
    public func view(forNodeId nodeId: Int) -> NSView? {
        dispatchPrecondition(condition: .onQueue(.main))
        return viewRegistry[nodeId]
    }

    func view(forId id: Int) -> NSView? {
        return viewRegistry[id]
    }

    public var registeredViewCount: Int {
        return viewRegistry.count
    }

    /// Snapshot of every registered node (id, component type, view) for devtools
    /// inspection. Nodes without a recorded type are omitted. Must be called on
    /// the main thread.
    func inspectionSnapshot() -> [(id: Int, type: String, view: NSView)] {
        dispatchPrecondition(condition: .onQueue(.main))
        return viewRegistry.compactMap { nodeId, view in
            guard let type = typeRegistry[nodeId] else { return nil }
            return (id: nodeId, type: type, view: view)
        }
    }

    // MARK: - Hot Reload

    /// Reload the app with a new JavaScript bundle string.
    ///
    /// The old context's `__VN_teardown` runs **asynchronously** on the JS
    /// queue. It used to be a `jsQueue.sync` from this main-queue method with no
    /// timeout: arbitrary user JS (a stuck promise loop, a long synchronous
    /// cleanup) would block the main thread and beachball the whole app. The
    /// teardown now runs on the JS queue and the main-thread half of the reload
    /// is resumed from its completion.
    public func reloadWithBundle(_ bundle: String) {
        dispatchPrecondition(condition: .onQueue(.main))
        NSLog("[VueNative macOS Bridge] reloadWithBundle: calling __VN_teardown on old context...")

        let runtime = self.runtime
        runtime.jsQueue.async { [weak self, weak runtime] in
            guard let runtime else { return }
            if let context = runtime.context,
               let teardown = context.objectForKeyedSubscript("__VN_teardown"),
               !teardown.isUndefined {
                teardown.call(withArguments: [])
                context.evaluateScript("void 0;")
            }

            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                NSLog("[VueNative macOS Bridge] reloadWithBundle: clearing view hierarchy...")

                self.clearManagedViewState()

                let colorScheme = Self.systemColorScheme()
                runtime.reload(
                    bundle: bundle,
                    teardownOldContext: false,
                    prepareContext: { [weak self] context in
                        self?.registerBridgeFunctions(on: context)
                        Self.setColorScheme(colorScheme, in: context)
                    },
                    completion: { success in
                        guard success else {
                            NSLog("[VueNative macOS Bridge] reloadWithBundle: runtime reload failed")
                            DispatchQueue.main.async {
                                ErrorOverlayView.show(error: "Hot reload failed.\n\nThe new bundle could not be evaluated. Check the terminal for the JS error.\n\nSave the file again to retry.")
                            }
                            return
                        }

                        NSLog("[VueNative macOS Bridge] reloadWithBundle: bridge re-registered on new context")
                    }
                )
            }
        }
    }

    // MARK: - Cleanup

    public func reset() {
        clearManagedViewState()
        NativeModuleRegistry.shared.removeAll()
    }

    /// Clear all native state owned by the current content view. Host
    /// replacement invokes this synchronously before installing a new weak
    /// contentView reference.
    private func clearManagedViewState() {
        nativeCallbackGeneration &+= 1

        for view in viewRegistry.values {
            view.removeFromSuperview()
        }
        for container in teleportContainers.values {
            container.removeFromSuperview()
        }
        clearRootConstraints()

        for nodeId in Array(viewRegistry.keys) {
            cleanupNodeRegistries(nodeId)
        }

        viewRegistry.removeAll()
        typeRegistry.removeAll()
        eventHandlers.removeAll()
        eventKeysPerNode.removeAll()
        nodeParent.removeAll()
        childrenOf.removeAll()
        scrollViewNodeIDs.removeAll()
        teleportMarkers.removeAll()
        teleportContainers.removeAll()
        rootView = nil
    }

    private func clearRootConstraints() {
        NSLayoutConstraint.deactivate(rootConstraints)
        NSLayoutConstraint.deactivate(modalConstraints)
        rootConstraints.removeAll()
        modalConstraints.removeAll()
        modalContainer.removeFromSuperview()

        if let appearanceObserver {
            DistributedNotificationCenter.default().removeObserver(appearanceObserver)
            self.appearanceObserver = nil
        }
    }

    // MARK: - Helpers

    private func asInt(_ value: Any) -> Int? {
        if let i = value as? Int { return i }
        if let d = value as? Double {
            guard d.isFinite, d >= Double(Int.min), d <= Double(Int.max) else { return nil }
            return Int(d)
        }
        if let n = value as? NSNumber { return n.intValue }
        return nil
    }
}
