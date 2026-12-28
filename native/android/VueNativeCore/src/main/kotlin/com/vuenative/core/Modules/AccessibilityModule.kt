package com.vuenative.core

import android.content.Context
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent

/**
 * Accessibility module backing the `useAccessibility()` composable.
 *
 * - `announce(message)` speaks a message through TalkBack without moving focus.
 * - `setFocus(nodeId)` moves accessibility focus to the view registered for `nodeId`.
 * - `getReduceMotion()` resolves `{ enabled }`: true when animations are removed
 *   (Settings > Accessibility > Remove animations, or a zero animator scale).
 *   Changes are reported as `accessibility:reduceMotion { enabled }`.
 *
 * All view work runs on the main thread. Failures are best-effort: they are
 * reported through the callback rather than crashing the host.
 */
class AccessibilityModule : NativeModule {
    override val moduleName = "Accessibility"
    private val mainHandler = Handler(Looper.getMainLooper())
    private var appContext: Context? = null
    private var motionObserver: ContentObserver? = null

    /** Test seam: observes the change events this module dispatches. */
    internal var eventObserver: ((String, Map<String, Any>) -> Unit)? = null

    override fun invoke(method: String, args: List<Any?>, bridge: NativeBridge, callback: (Any?, String?) -> Unit) {
        when (method) {
            "announce", "announceForAccessibility" -> handleAnnounce(args, bridge, callback)
            "setFocus" -> handleSetFocus(args, bridge, callback)
            "getReduceMotion" -> callback(mapOf("enabled" to isReduceMotionEnabled()), null)
            else -> callback(null, "Unknown method: $method")
        }
    }

    private fun handleAnnounce(args: List<Any?>, bridge: NativeBridge, callback: (Any?, String?) -> Unit) {
        val message = args.getOrNull(0)?.toString()
        if (message.isNullOrEmpty()) {
            callback(null, "announce: message is required")
            return
        }
        // Prefer the composed root view; fall back to the host container so an
        // announcement still works before the root view has been attached.
        val target = bridge.rootView ?: bridge.hostContainer ?: run {
            callback(null, "announce: no root view available")
            return
        }
        mainHandler.post {
            runCatching { target.announceForAccessibility(message) }
                .onSuccess { callback(null, null) }
                .onFailure { error -> callback(null, "announce: ${error.message ?: "failed"}") }
        }
    }

    private fun handleSetFocus(args: List<Any?>, bridge: NativeBridge, callback: (Any?, String?) -> Unit) {
        val nodeId = StyleEngine.toInt(args.getOrNull(0), -1)
        val view = bridge.nodeViews[nodeId] ?: run {
            callback(null, "setFocus: view $nodeId not found")
            return
        }
        mainHandler.post {
            runCatching {
                view.requestFocus()
                view.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED)
            }
                .onSuccess { callback(null, null) }
                .onFailure { error -> callback(null, "setFocus: ${error.message ?: "failed"}") }
        }
    }

    private fun isReduceMotionEnabled(): Boolean {
        val resolver = appContext?.contentResolver ?: return false
        return Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }

    override fun initialize(context: Context, bridge: NativeBridge) {
        appContext = context.applicationContext
        val observer = object : ContentObserver(mainHandler) {
            override fun onChange(selfChange: Boolean) {
                val payload = mapOf<String, Any>("enabled" to isReduceMotionEnabled())
                eventObserver?.invoke("accessibility:reduceMotion", payload)
                bridge.dispatchGlobalEvent("accessibility:reduceMotion", payload)
            }
        }
        context.applicationContext.contentResolver.registerContentObserver(
            Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), false, observer
        )
        motionObserver = observer
    }

    override fun destroy() {
        motionObserver?.let { appContext?.contentResolver?.unregisterContentObserver(it) }
        motionObserver = null
    }
}
