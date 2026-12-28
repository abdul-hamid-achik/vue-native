package com.vuenative.core

import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Log
import com.eclipsesource.v8.JavaVoidCallback
import com.eclipsesource.v8.V8
import com.eclipsesource.v8.V8ScriptException

/**
 * Core JavaScript runtime. Wraps J2V8's V8 engine on a dedicated HandlerThread.
 *
 * Thread safety contract:
 * - All V8 access happens exclusively on jsThread via jsHandler
 * - Never pass J2V8 objects (V8Array, V8Object) across threads
 * - All View operations happen on main thread via mainHandler
 */
class JSRuntime(private val context: Context) {

    companion object {
        private const val TAG = "VueNative-JSRuntime"
    }

    /** Dedicated JS thread. All V8 operations run here. */
    private val jsThread = HandlerThread("VueNative-JS").apply { start() }

    /** Handler for posting work to the JS thread. */
    val jsHandler = Handler(jsThread.looper)

    /** Handler for posting work to the main (UI) thread. */
    private val mainHandler = Handler(Looper.getMainLooper())

    /** V8 runtime instance. Only access from jsThread. */
    private var v8: V8? = null

    /** Whether the runtime has been initialized. */
    private var isInitialized = false

    /** The NativeBridge instance — manages view registry and operations. */
    val bridge = NativeBridge(context)

    /** Startup time in milliseconds for performance.now(). */
    val startTimeMs: Long = System.currentTimeMillis()

    init {
        // Wire bridge callbacks
        bridge.onFireEvent = { nodeId, eventName, payloadJson ->
            // Called on main thread — dispatch to JS
            jsHandler.post {
                try {
                    if (nodeId == -1 && eventName == "__callback__") {
                        // Native module async callback — route to __VN_resolveCallback
                        v8?.executeVoidScript(
                            "if(typeof __VN_resolveCallback==='function'){" +
                            "var _d=$payloadJson;" +
                            "__VN_resolveCallback(_d.callbackId,_d.result,_d.error);}"
                        )
                    } else {
                        v8?.executeVoidScript(
                            "if(typeof __VN_handleEvent==='function')" +
                            "__VN_handleEvent($nodeId,${encodeJs(eventName)},$payloadJson)"
                        )
                    }
                } catch (e: Throwable) {
                    Log.e(TAG, "Error dispatching event $eventName to JS", e)
                }
            }
        }
        bridge.onDispatchGlobalEvent = { eventName, payloadJson ->
            dispatchGlobalEvent(eventName, payloadJson)
        }
    }

    /** Initialize the V8 runtime on the JS thread. Calls completion when ready. */
    fun initialize(completion: (() -> Unit)? = null) {
        jsHandler.post {
            if (isInitialized) {
                mainHandler.post { completion?.invoke() }
                return@post
            }
            try {
                v8 = V8.createV8Runtime()
                JSPolyfills.register(this)
                // Register __VN_flushOperations — JS calls this to send batched ops to native
                v8?.registerJavaMethod(JavaVoidCallback { _, params ->
                    try {
                        val json = if (params.length() > 0) params.getString(0) else "[]"
                        bridge.processOperations(json)
                    } finally {
                        params.close()
                    }
                }, "__VN_flushOperations")

                // Register __VN_handleError — JS calls this to report errors to native.
                // The payload is the JSON emitted by the runtime errorHandler
                // ({ message, stack, componentName, info }); ErrorOverlayView parses
                // it into a structured overlay. show() hops to the UI thread itself,
                // so it is safe to call from the JS thread.
                v8?.registerJavaMethod(JavaVoidCallback { _, params ->
                    try {
                        val errorJson = if (params.length() > 0) params.getString(0) else "{}"
                        Log.e(TAG, "[VueNative Error] $errorJson")
                        ErrorOverlayView.show(context, errorJson)
                    } finally {
                        params.close()
                    }
                }, "__VN_handleError")

                isInitialized = true
                Log.d(TAG, "V8 runtime initialized")
                mainHandler.post { completion?.invoke() }
            } catch (e: Throwable) {
                // V8.createV8Runtime() loads libj2v8 through System.loadLibrary
                // and fails with UnsatisfiedLinkError when the ABI is missing —
                // an Error, not an Exception. An uncaught Throwable on this
                // HandlerThread kills the whole process, so catch broadly.
                //
                // The failure branch must still invoke `completion`: the host
                // waits on it to load a bundle, and skipping it leaves the app
                // permanently blank with no diagnostic at all.
                Log.e(TAG, "Failed to initialize V8 runtime", e)
                val message = "Failed to initialize the JavaScript engine: " +
                    "${e.javaClass.simpleName}: ${e.message ?: "unknown error"}"
                mainHandler.post {
                    ErrorOverlayView.show(context, message)
                    completion?.invoke()
                }
            }
        }
    }

    /** Load and execute a JavaScript bundle. Must be called after initialize().
     *  @param onComplete Optional callback invoked on main thread: (success, errorMessage). */
    /** Keep `__VN_colorScheme` current after a configuration change. */
    fun updateColorScheme(configuration: Configuration) {
        executeVoidScript(colorSchemeScript(configuration))
    }

    /** The system appearance, readable by JS before any module call answers. */
    internal fun colorSchemeScript(configuration: Configuration): String =
        "globalThis.__VN_colorScheme='${DeviceInfoModule.colorScheme(configuration)}';"

    fun loadBundle(bundleCode: String, onComplete: ((Boolean, String?) -> Unit)? = null) {
        jsHandler.post {
            val engine = v8
            if (engine == null) {
                // initialize() failed (missing V8 native library, OOM, …). Report
                // the failure instead of silently succeeding on a null runtime.
                val msg = "JavaScript runtime is not available; the bundle was not evaluated"
                Log.e(TAG, msg)
                mainHandler.post {
                    ErrorOverlayView.show(context, msg)
                    onComplete?.invoke(false, msg)
                }
                return@post
            }
            try {
                engine.executeVoidScript(colorSchemeScript(context.resources.configuration))
                engine.executeVoidScript(bundleCode)
                Log.d(TAG, "Bundle loaded successfully")
                mainHandler.post { onComplete?.invoke(true, null) }
            } catch (e: Throwable) {
                // Throwable, not Exception: a JS stack overflow surfaces as
                // StackOverflowError from V8's JNI layer and would otherwise
                // escape on the jsThread and terminate the process.
                Log.e(TAG, "Error loading bundle", e)
                val msg = describeJsError(e)
                mainHandler.post {
                    ErrorOverlayView.show(context, msg)
                    onComplete?.invoke(false, msg)
                }
            }
        }
    }

    /**
     * Read the hot-reload auth token that the Vite plugin embeds in the loaded
     * bundle as the `__HOT_RELOAD_TOKEN__` global. Best-effort: yields an empty
     * string when the runtime is uninitialized or the global is absent/unreadable
     * (e.g. production bundles), so callers can always connect safely.
     *
     * The script runs on the JS thread and the primitive String is extracted there
     * before being delivered on the main thread, honoring the V8 threading contract
     * (no V8Object crosses threads).
     */
    fun readHotReloadToken(onResult: (String) -> Unit) {
        jsHandler.post {
            val token = try {
                v8?.executeStringScript("String(globalThis.__HOT_RELOAD_TOKEN__ || '')") ?: ""
            } catch (e: Throwable) {
                Log.w(TAG, "Failed to read hot reload token: ${e.message}")
                ""
            }
            mainHandler.post { onResult(token) }
        }
    }

    /**
     * Build a developer-facing error string. For V8 script exceptions this
     * includes the JS message, source location, offending source line, and the
     * JavaScript stack trace (mirroring the iOS error overlay), rather than only
     * the bare exception message.
     */
    private fun describeJsError(e: Throwable): String {
        if (e !is V8ScriptException) {
            return e.message ?: "Unknown error"
        }
        val sb = StringBuilder()
        sb.append(e.getJSMessage() ?: e.message ?: "JavaScript error")

        val fileName = e.getFileName()
        val line = e.getLineNumber()
        if (!fileName.isNullOrBlank() || line > 0) {
            sb.append("\n  at ").append(if (fileName.isNullOrBlank()) "<anonymous>" else fileName)
            if (line > 0) {
                sb.append(":").append(line)
                val col = e.getStartColumn()
                if (col >= 0) sb.append(":").append(col)
            }
        }

        val sourceLine = e.getSourceLine()
        if (!sourceLine.isNullOrBlank()) {
            sb.append("\n").append(sourceLine)
        }

        val stack = e.getJSStackTrace()
        if (!stack.isNullOrBlank()) {
            sb.append("\n\nStack trace:\n").append(stack)
        }
        return sb.toString()
    }

    /** Post work to the JS thread. */
    fun runOnJsThread(block: () -> Unit) {
        if (Looper.myLooper() === jsThread.looper) {
            block()
        } else {
            jsHandler.post(block)
        }
    }

    /** Post work to the main (UI) thread. */
    fun runOnMainThread(block: () -> Unit) {
        mainHandler.post(block)
    }

    /** Execute a void script on the JS thread. Safe to call from any thread. */
    fun executeVoidScript(script: String) {
        jsHandler.post {
            try {
                v8?.executeVoidScript(script)
            } catch (e: Throwable) {
                Log.e(TAG, "Script error: ${e.message}")
            }
        }
    }

    /** Dispatch a global event to JS and optionally report whether JS had a listener. */
    fun dispatchGlobalEvent(
        eventName: String,
        payloadJson: String,
        onHandled: ((Boolean) -> Unit)? = null
    ) {
        jsHandler.post {
            val handled = try {
                v8?.executeBooleanScript(
                    "typeof __VN_handleGlobalEvent==='function' && " +
                        "__VN_handleGlobalEvent(${encodeJs(eventName)},${encodeJs(payloadJson)}) === true"
                ) ?: false
            } catch (e: Throwable) {
                Log.e(TAG, "Error dispatching global event $eventName", e)
                false
            }

            if (onHandled != null) {
                mainHandler.post { onHandled(handled) }
            }
        }
    }

    /** Register a void Java method as a global JS function. Call from JS thread only. */
    fun registerVoidCallback(name: String, callback: (Array<Any?>) -> Unit) {
        jsHandler.post {
            v8?.registerJavaMethod(JavaVoidCallback { _, params ->
                try {
                    val args = Array<Any?>(params.length()) { i ->
                        when {
                            params.getType(i) == 1 -> params.getInteger(i) // INT
                            params.getType(i) == 2 -> params.getDouble(i) // DOUBLE
                            params.getType(i) == 3 -> params.getBoolean(i) // BOOLEAN
                            params.getType(i) == 4 -> params.getString(i) // STRING
                            else -> null
                        }
                    }
                    callback(args)
                } finally {
                    params.close()
                }
            }, name)
        }
    }

    /** Access raw V8 instance — only call from JS thread! */
    fun withV8(block: (V8) -> Unit) {
        jsHandler.post {
            v8?.let(block)
        }
    }

    /** Get raw V8 — ONLY call from JS thread. Returns null if not initialized. */
    fun v8(): V8? = v8

    /** Release the V8 runtime. */
    fun release() {
        jsHandler.post {
            try {
                JSPolyfills.reset(this)
                v8?.release(true)
            } catch (e: Throwable) {
                // A throwing native release must not escape on the jsThread —
                // that terminates the process during Activity teardown.
                Log.w(TAG, "Error releasing V8 runtime: ${e.message}")
            } finally {
                v8 = null
                isInitialized = false
            }
        }
        jsThread.quitSafely()
    }

    private fun encodeJs(value: String): String =
        "\"${value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "\\r")}\""
}
