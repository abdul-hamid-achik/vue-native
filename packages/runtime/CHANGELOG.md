# @thelacanians/vue-native-runtime

## 0.23.4

### Patch Changes

- de18d95: Audio: interruptions and headphone unplugging pause playback and emit `audio:interrupted` (`useAudio().onInterrupted`); events of a clip that a newer `play()` replaced are ignored; `play()` resolves `true` when the clip started and `false` when it was cancelled; `useAudio().deactivate()` releases the audio session so other apps' audio resumes. Android now takes transient audio focus while a clip plays.

  `useFileSystem().exists()` resolves `false` for a path outside the sandbox instead of rejecting. `v-show` takes hidden views out of the layout. `VTransition` respects Reduce Motion, exposed as `useReducedMotion()`. `VueNativeViewController.loadingBackgroundColor` configures the loading background, `useColorScheme()` is right from the first frame, `useDeviceInfo()` gains `appVersion` and `buildNumber`, and on iOS a relayout no longer resizes a view that has a scale or translate applied.

## 0.23.3

### Patch Changes

- c832160: iOS `Audio.startRecording` is safe on its own: it requests microphone access when the user was never asked (the call waits for the prompt) and rejects with `permission_denied` when access is denied, instead of recording silence. It also rejects, and cleans up, when the recorder fails to prepare or start. `play()` during a recording keeps the `playAndRecord` session so the microphone is not cut mid-take. `useAudio().startRecording` has no bridge timeout (it may wait on the prompt) and sets `error` when it rejects.
- 47490ad: `VTransition` can no longer leave an entering view stuck at its `enterFrom` style (e.g. invisible at opacity 0) when an animation call is lost, rejected or superseded: each element's enter chain carries a token, and a failed or cancelled enter snaps to `enterTo`. On iOS, `timing`/`spring` now apply `translateX`, `translateY`, `scale`, `scaleX` and `scaleY` (they were ignored, only opacity animated) and keep views interactive while animating. iOS audio: `stop()` and a newer `play()` cancel an in-flight remote download (a stopped clip no longer starts late; the superseded call resolves `{ cancelled: true }`), every failed `play()` emits `audio:error` so `isPlaying` resets, and `play(uri, { rate })` sets the playback speed (0.5 to 2.0, iOS only).

## 0.23.2

## 0.23.1

## 0.23.0

### Patch Changes

- 828ccfd: `useDatabase` recovers from a failed open, gestures follow remounts, and tab guards cannot race.

  - `useDatabase` retries the native open after a failure instead of replaying the
    same rejection for the life of the component.
  - `useGesture` and `useComposedGestures` follow a template ref for the life of
    the scope, so a `v-if` remount or `key` change moves the listeners to the new
    view, and a comment anchor is never bound.
  - Tab and drawer navigators apply only the latest request when async guards
    resolve out of order.

- 3c58623: Fix `<VWebView :source="{ uri }">` never loading on iOS and macOS since 0.21.0.

  `VWebView` sent its default `allowedOrigins: []` right after `source`, and the
  native allowlist treated that empty list as "allow nothing". WebKit reports even
  the initial load as a non-explicit navigation, so it was cancelled and the view
  stayed blank. On Android the first page loaded, but messages and same-origin
  links were refused.

  The runtime now sends `allowedOrigins` only when the list is non-empty. The
  three native policies keep the origin derived from `source` apart from the
  host's list: a non-empty `allowedOrigins` replaces the derived origin, and an
  empty or cleared list restores it, whatever order the props arrive in. A source
  change now replaces the previous source's origin instead of accumulating it.
  `allowedOrigins` must be an array of strings on iOS and macOS; a comma-separated
  string is no longer accepted there.

  On Android, page messages now go through WebView's message listener when the
  installed WebView supports it, so the origin of every frame is checked, not just
  the main frame's URL. Outdated WebViews keep the previous JavaScript interface
  and log a warning.

## 0.22.0

### Patch Changes

- 5d0e1dc: Make `useGesture` / `useComposedGestures` attach through the documented template-ref pattern.

  A template ref on a component (`<VView ref="viewRef">`) does not resolve to the
  native node: Vue's `setRef` stores the component's public instance proxy, whose
  `$el` is the root element. Target resolution only accepted `{ id }`, so the
  documented `useGesture(viewRef)` pattern threw `Target ref has no .value.id` at
  mount — and because the deferred-attach watcher rethrew on every retry, a
  gesture could never bind through a template ref at all. Resolution now unwraps
  `$el`, and the public `GestureTarget` type accepts the component-instance
  shape. A new test mounts a real `VView` with a template ref and asserts the
  listener lands on the id of the created node.

  The `gestures` example renders again as part of this: its five demos were plain
  objects with `template:` strings, which the compiler-less runtime mounts as
  no-ops; they are now single-file components under `app/demos/`.

- 3af2cea: Fix a second, internal unhandled rejection on every failed storage write.

  `createWriteQueue`'s chain cleanup registered only a fulfilment handler, so a
  rejected write produced an unhandled rejection inside the queue itself on top
  of the one the caller observes. In JavaScriptCore and V8 that is console noise
  at best and a termination risk at worst, and it fired on the path that matters
  most: a Keychain or EncryptedSharedPreferences failure during a token refresh.
  The cleanup now settles on both outcomes. `writeQueue` also gains its first
  tests: same-key ordering, cross-key concurrency, surviving a rejection, and
  per-backend independence for identical keys.

## 0.21.0

### Minor Changes

- 47fd9ed: 0.21.0 — security fail-closed, a buildable Android scaffold, and a macOS host.

  ## Breaking changes

  - **Android: the library no longer injects permissions into your app.** CAMERA,
    ACCESS_FINE/COARSE_LOCATION, READ/WRITE_CONTACTS, READ/WRITE_CALENDAR,
    POST_NOTIFICATIONS, READ_MEDIA_IMAGES and READ_EXTERNAL_STORAGE are no longer
    merged from the library manifest. Apps that use those features must declare
    them themselves (an opt-in snippet is in the library manifest and README);
    without them the feature is denied rather than silently granted to every
    app. RECORD_AUDIO, the Bluetooth permissions and BILLING are now documented
    as host-provided too. `com.android.vending.BILLING` and a `<queries>` block
    for http/https/mailto/tel ARE added.
  - **Android: `NativeModuleRegistry.destroyAll()` now requires an owner.**
    Hosts calling the no-argument form must pass their bridge.
  - **Android: the `onBackPressed()` override is gone**, replaced by
    `OnBackPressedDispatcher`. Hosts that overrode it or called
    `super.onBackPressed()` must migrate; `performDefaultBackAction()` is
    unchanged.
  - **OTA updates fail closed.** Without a natively configured publisher key
    (Info.plist `VueNativeOTAVerifyKey`, AndroidManifest meta-data
    `com.vuenative.ota.verifyKey`, or `configurePublisherKey`) every update is
    rejected; the hash-only path is gone. `OTA.setVerifyKey` from JavaScript is
    refused — it previously let any code running in the bundle replace the key
    used to authenticate updates. Downgrades, including equal versions, are
    rejected. `useOTAUpdate(url, { verifyKey })` is deprecated and ignored with a
    warning.
  - **FileSystem is sandboxed.** Paths outside documents/caches/app-support/tmp
    now error instead of working, including `exists()` which used to return
    false; relative paths resolve against documents; the framework's own
    VueNativeOTA directory is denied. `downloadFile` requires HTTPS (loopback
    exempt) and caps at 25 MiB by default.
  - **VWebView refuses non-HTTP sources** (`file:`, `javascript:`, `data:`) and
    any navigation or `postMessage` from an origin other than the one in
    `source`. Add `allowedOrigins` to extend it.
  - **`vue-native run` builds a development bundle by default.** It writes the
    same `dist/vue-native-bundle.js` that `dev` serves, so the previous
    production default silently replaced a live session's bundle with a
    minified, `__DEV__=false`, sourcemap-less one. Pass `--mode production` for
    the old behaviour.
  - **Newly scaffolded iOS apps declare eight privacy usage descriptions.**
    They were previously commented out, which made the first `useCamera()` call
    a hard process termination. Delete the ones you do not use before App Store
    submission.

  ## Added

  - `vue-native create` scaffolds a **macOS host** (`macos/` XcodeGen project),
    so `vue-native run macos` and `build macos` work on a fresh project.
    `examples/macos-showcase` now ships one too.
  - `vue-native run --port N` reaches the native host via build settings
    (Info.plist `VueNativeDevServerURL`, Android `BuildConfig.DEV_SERVER_URL`);
    the port is no longer hardcoded in scaffolded sources.
  - `vue-native doctor` checks XcodeGen, the iOS Simulator **runtime** (the 8.5
    GB download that is the most common first-run blocker) and `adb`, searching
    the usual SDK locations when it is not on PATH.
  - `useSecureStorage` exposes `getProtectedItem` / `setProtectedItem` /
    `removeProtectedItem` (biometry-gated on iOS/macOS; Android rejects with an
    explanation). `VWebView` exposes `allowedOrigins`. `VInput` exposes
    `autoFocus` (macOS). `VStatusBar` exposes `backgroundColor` (Android).
  - `useGesture` / `useComposedGestures` accept a template ref that is still
    null during setup and attach when it resolves; `useComposedGestures` also
    returns `attach` / `detach`.

  ## Fixed

  - Android scaffolds build: AGP 8.7.3 with a Gradle 8.6 wrapper was
    impossible; the wrapper is now 8.11.1 and a test compares the two versions
    against a minimum-Gradle table instead of asserting a literal string.
  - `@longPress` fires on iOS and on macOS `VButton` (event-name casing).
  - macOS renders auto-sized text: `LayoutNode` gave children without an
    explicit main-axis size a basis of 0. Layout also stops compounding
    percentages per nesting level. **Layouts that relied on text collapsing to
    zero height will grow.**
  - macOS installs a standard main menu, so Cmd+Q quits and Cmd+C/V/X/A work;
    the window is no longer hardcoded black and semantic colours re-resolve on
    appearance change.
  - The bridge no longer discards a whole frame when one prop is
    unserialisable, no longer evicts in-flight `timeoutMs: 0` calls such as IAP
    purchases, and settles pending calls on reset instead of stranding them.
  - Sixteen human-gated or unbounded module calls (IAP, camera capture, file
    download, sign-in, permission prompts, Bluetooth connect) no longer reject
    at the 30 s default timeout.
  - `vue-native dev` fails loudly on a busy port instead of waiting forever;
    Android hot reload is gated on debuggable builds and private hosts.
  - Examples: broken composable calls, array `:style` on `VFlatList`, and every
    example is now typechecked with `vue-tsc`.

  ## Tooling

  - New gates: component/prop/event parity across the three native registries
    (with a shrinking baseline of known gaps), docs-content contracts, AGP↔Gradle
    compatibility, and 16 KB page alignment of bundled native libraries.
  - CI now bounds every job, uploads xcresult/Gradle/receipt artifacts, runs the
    app-shell smoke with `--require`, and adds a nightly latest-toolchain matrix
    plus Renovate with dashboard approval for native bumps.

## 0.20.0

### Minor Changes

- 03aff46: Serialize navigation transitions so concurrent pushes cannot drop a route; keep replace/reset/goBack guard redirects on the same stack operation; disable pointer events on inactive RouterView screens. Flatten array styles, fix concurrent useDatabase opens, and clear Teleport targets on hot-reload teardown. Android certificate pins now merge like Apple, and OTA/FileSystem/image loads use the pin-aware HTTP client. Android VScrollView honors `horizontal` and `scrollEnabled`.

## 0.19.0

### Minor Changes

- 7755434: Developer-experience and platform-parity round: debug builds with a dev server configured now show a small hot-reload connection badge (orange "Connecting…", red "Disconnected — check `vue-native dev`" after several failed attempts, green "Connected" that auto-hides) on iOS, Android, and macOS; `useCamera().scanQRCode()` works on Android via a CameraX scanning screen backed by ML Kit's bundled barcode model with iOS-matching payloads and `type` strings; `usePermissions()` supports `'contacts'` and `'calendar'` on all platforms (the macOS module also no longer collapses `restricted` into `denied`); `VRefreshControl`'s `style` prop actually reaches the native view; and macOS scroll views finally lay out their document content through the shared layout engine (previously the recursive layout pass never descended past `NSClipView`, leaving scroll content at zero size — `flexGrow` directly inside scroll content remains a documented limitation).

## 0.18.1

### Patch Changes

- a39f837: Composable cleanup and API-consistency fixes: `useDragDrop`/`useMenu` subscriptions are released automatically on unmount like the rest of the on\* API, `useBluetooth` cancels active GATT characteristic subscriptions when the component unmounts (previously the peripheral kept notifying forever), `useSecureStorage` serializes writes per key exactly like `useAsyncStorage` (token refreshes from concurrent flows can no longer land out of order), `VFlatList` keys measured heights by `keyExtractor` identity so reordering/filtering data doesn't misplace variable-height items, and `VPicker` supports `v-model` (`modelValue`/`update:modelValue`) with the legacy `value`/`change` pair kept as a working alias.
- cd80840: Fix node-lifecycle leaks and broken built-ins in the renderer and bridge: removed nodes now release their event-handler closures (previously leaked for the app's lifetime), multiple subscribers can share one (node, event) listener so a manual gesture `on()` no longer silently knocks out the declarative binding, handler-identity changes swap in place without bridge traffic, `v-model` writes through the latest binding after re-renders, `<KeepAlive>` actually detaches deactivated subtrees natively, `<Teleport to="modal|root">` now mounts (querySelector was missing, content was silently dropped), and `useDatabase` refcounts shared connections so one unmount cannot close a database another component is using.

## 0.18.0

### Patch Changes

- f8b825f: Fix editor/LSP support for Vue Native components in `.vue` templates:

  - The runtime now augments `@vue/runtime-core`'s `GlobalComponents` interface with every built-in component (`VView`, `VText`, `VButton`, ...). Language servers (Volar, vue-tsc, ts-ls integrations in VS Code and Neovim) now resolve the globally registered components: template autocomplete, prop typing, and unknown-component errors work out of the box in scaffolded projects.
  - `createStyleSheet()` now uses a `const` type parameter, so style literals keep their literal types (`justifyContent: 'center'` instead of `string`) and are checked against the style unions.

## 0.17.0

### Minor Changes

- d72ae63: Variable-height list virtualization and native-driven pinch/rotate gestures.

  - **`VFlatList` variable heights:** `itemHeight` is now optional. Omit it and pass `estimatedItemHeight` for variable-height lists — the native side measures each item's real height and reports it via an `itemLayout` event, and the list positions items by their cumulative measured heights (binary-search windowing). Fixed-height lists (`itemHeight`) keep the fast path.
  - **Native-driven pinch/rotate gestures:** `useGesture`'s `nativeDrive` now also drives pinch (scale) and rotate transforms on the native UI thread (in addition to pan), so gesture-driven animations run without a per-frame JS round-trip. Backed by native gesture handling on iOS/Android/macOS (ships with the tag).

## 0.16.0

### Minor Changes

- a6dd93b: Devtools, image picking, and a native-component escape hatch.

  - **`useInspector()`**: `dumpTree()` returns the live native view tree (`ViewTreeNode` — id, type, frame, children) serialized by the new native `Inspector` module. Useful for debugging layout and building devtools.
  - **`useImagePicker()`**: `pickImage()` presents the platform photo picker (`PHPickerViewController` on iOS, system Photo Picker on Android, `NSOpenPanel` on macOS) and resolves to `{ uri, width, height }`, or `null` if cancelled. Exported `PickedImage` type.
  - **`createNativeComponent(name)`**: escape hatch to embed a custom native component registered on the host. The native hosts now expose a public `registerComponent(name, factory)` API (iOS `VueNativeViewController`, Android `VueNativeActivity`, macOS `VueNativeWindowController`).

  Docs added: `useInspector`, `useImagePicker`, and a "Custom Native Components" guide.

## 0.15.0

### Minor Changes

- 1c4bf05: **Runtime:**

  - New `useBattery()` composable: reactive battery `level` (0..1) and `isCharging`, with `isSupported` false on devices without a battery (desktop Mac). Polls every 60s by default (`pollInterval` configurable).
  - `createTheme`'s `<ThemeProvider>` accepts a `persist` prop (boolean or custom storage key) that saves the color scheme via AsyncStorage on change and restores it on startup.
  - The style engine now recognizes semantic color names (`background`, `label`, `secondaryLabel`, `tertiaryLabel`, `separator`, `systemBlue`, `systemRed`, `systemGreen`, `systemOrange`, `systemGray`) that resolve to platform dynamic colors (auto light/dark).

  **CLI:**

  - `vue-native run ios --device` now installs and launches the app on a connected physical device via `xcrun devicectl` (Xcode 15+), with a `--device-id <udid>` flag to pick a device. Falls back to a clear error pointing to Xcode/`ios-deploy` when `devicectl` is unavailable.

  **Native (ships with the tag):**

  - iOS/Android/macOS: the JS error overlay is now structured — bold message, monospace scrollable stack trace, the failing component name, and a Reload button.
  - iOS/Android: new `Battery` native module backing `useBattery`.
  - iOS/Android/macOS: semantic color resolution to platform dynamic colors.
  - iOS: CJK composition events (`compositionstart`/`compositionend`) best-effort from the IME.

## 0.14.1

### Patch Changes

- 5c318ba: **Runtime:**

  - `VToolbar`, `VSplitView`, and `VOutlineView` (macOS-only components) now log a development warning when used on iOS/Android, where they render nothing — instead of failing silently.

  **CLI:**

  - `vue-native run ios` now auto-detects a simulator when `--simulator` is omitted (prefers an already-booted simulator, then the first available iPhone), instead of assuming a hardcoded "iPhone 16" that may not exist.

  **Native (ships with the tag):**

  - iOS/macOS hot reload now reconnects indefinitely with exponential backoff (1s→30s cap) instead of giving up after ~10 attempts when the dev server is briefly unavailable.
  - iOS/Android `VVideo` now fires `play`/`pause` events on playback state changes (previously accepted but never emitted).
  - Android event/module payloads are always serialized as valid JSON (removed a raw `toString()` concatenation that was a latent JS-injection sink).

## 0.14.0

### Minor Changes

- 1a834f1: **Runtime:**

  - New `useAccessibility()` composable: `announce(message)` makes the screen reader (VoiceOver/TalkBack) speak a status message without moving focus, and `setFocus(target)` moves accessibility focus to a view (WCAG 4.1.3 / 2.4.3). Backed by a native `Accessibility` module on iOS/Android/macOS (ships with the tag).
  - `createTheme`'s `ThemeProvider` accepts a `followSystem` prop that syncs the color scheme with the system appearance (via `useColorScheme`) and updates automatically when the OS switches light/dark mode.
  - `useBackHandler` no longer calls the Android-only `BackHandler.exitApp` on iOS/macOS (avoids a guaranteed failure when the back event is dispatched programmatically there).

  **CLI:**

  - Fixed `vue-native run ios` selecting the wrong app from DerivedData: projects are now sorted by modification time (most recent first) instead of reversed alphabetical order.
  - `vue-native dev --port` now validates the port (integer in 1–65535) and fails with a clear error instead of crashing obscurely.

## 0.13.0

### Minor Changes

- 0f1863f: List virtualization and native-driven gestures.

  - **`VList` virtualization:** large lists now render only the visible window plus a buffer (`windowSize` prop, default 10) with spacer views preserving scroll content size, reducing memory from O(n) to O(window). Small lists render everything as before.
  - **Native-driven pan gestures:** `useGesture(ref, { pan: { nativeDrive: true } })` makes the native side apply the pan translation directly to the view's transform on the UI thread (no JS round-trip per frame), for smooth dragging. The `pan` callback still fires for state/`ended` handling. Backed by native gesture handling on iOS/Android/macOS (ships with the tag).

## 0.12.0

### Minor Changes

- 9b21e89: New `VSVG` component for rendering Scalable Vector Graphics natively (vector-crisp at any resolution).

  - `<VSVG :source="{ svg | asset | uri }" />` accepts inline SVG markup, a bundled asset, or a remote URL, with an optional `tintColor` and `load`/`error` events. Exported `SVGSource` type.
  - Backed by SVGKit on iOS/macOS and AndroidSVG on Android (the native factories and dependencies ship with the tag).

## 0.11.0

### Minor Changes

- c021ede: Hot-reload authentication for network-exposed dev servers.

  - The Vite plugin now embeds a persisted hot-reload token into the bundle (`__HOT_RELOAD_TOKEN__`, stored under `node_modules/.vue-native/hot-reload-token`), and the runtime exposes it as a global so the native hot-reload client can present it.
  - `vue-native dev --lan` now requires that token: LAN clients must present a valid `?token=` on the WebSocket connection or they are rejected, so a rogue client on your network cannot inject a bundle. Loopback connections (simulators/emulators) are unaffected and the default localhost-only binding is unchanged.
  - iOS, Android, and macOS read the token from the loaded bundle and include it when connecting/reconnecting (ships with the tag).

## 0.10.0

### Minor Changes

- 37e6420: **Runtime — generic list slots:**

  - `VList` and `VSectionList` are now generic components: the `#item` slot scope infers the item type `T` from `data` (VList) or `sections` (VSectionList), so `item` is no longer `unknown`. `VSectionList`'s section is typed via the exported `VSectionListSection<T>`.

  **Navigation:**

  - `handleURL` now returns a `Promise<boolean>` that settles after guard resolution, and accepts `HandleURLOptions` with a `strategy: 'push' | 'reset'` deep-link strategy (`reset` resets the stack to the matched route instead of pushing).
  - New opt-in `swipeBack` router option: when enabled, the router listens for the native `gesture:swipeBack` event (iOS edge-pan) and pops the stack.
  - Tab and drawer navigators now run `beforeEach`/`beforeResolve` guards on screen transitions (guard redirects are not supported for tab/drawer transitions and block the transition instead).

  **iOS (ships with the tag):**

  - `VInput multiline` is now real: the registered view is a stable container that swaps an internal `UITextField`/`UITextView`, preserving text, traits, delegate, and events across the swap (with a placeholder overlay for multiline and a secure-single-line fallback).
  - Native left-edge swipe-back gesture dispatches `gesture:swipeBack` for the router's `swipeBack` option.

## 0.9.0

## 0.8.0

### Minor Changes

- f0f3c7b: Security hardening, type-safe runtime APIs, and cross-platform parity improvements.

  **Breaking (types):**

  - `NativeBridge.invokeNativeModule` is now generic (`invokeNativeModule<T = unknown>()`) instead of returning `Promise<any>`. Call sites with a typed left-hand side are verified automatically; `.then()` call sites need an explicit type argument.
  - `HttpResponse<T>.data` is now `T | undefined` (204/205 responses have no body).
  - Removed style properties the native renderer never implemented: `borderStyle`, `textDecorationStyle`, `textDecorationColor`, and `overflow: 'scroll'`. `padding`/`margin` are now `number` only (percentage values were never applied). Use `<VScrollView>` for scrolling.

  **Security:**

  - OTA updates are HTTPS-only and routed through certificate pinning on iOS.
  - OTA publisher authentication: `useOTAUpdate(url, { verifyKey })` verifies an ECDSA (P-256) signature over the bundle before applying it (iOS CryptoKit, Android `SHA256withECDSA`). Falls back to SHA-256-only with a warning when no key is configured.
  - `vue-native dev` now binds to localhost by default; pass `--lan` to expose it to the local network for physical-device development.

  **Added:**

  - `selectPlatform()` helper (React Native-style `Platform.select`) and `StyleSheet.hairlineWidth`.
  - 3D transforms: `perspective`, `skewX`, `skewY` (alongside `rotateX/Y/Z`) on iOS/macOS (`CATransform3D`); `rotateX/Y/Z` + `cameraDistance` on Android.
  - Local image assets: `<VImage :source="{ asset: 'logo' }" />` loads bundled images (iOS Asset Catalog, macOS named image, Android `res/drawable`). Exported `ImageSource` type.
  - `VFlatList` is now generic: `renderItem`/`keyExtractor` infer the item type from `data`.
  - The bridge emits a subscribable `bridge:error` global event (and a throttled console error) when the native runtime is not connected, instead of a single buried warning.
  - `invokeNativeModule(..., timeoutMs)` accepts `0` to disable the timeout for long-running operations; `useOTAUpdate.downloadUpdate` uses this so a slow download is no longer cancelled and cleaned up mid-flight.
  - Style props that were implemented natively but missing from the types: `paddingStart`/`paddingEnd`, `marginStart`/`marginEnd`, `elevation` (Android). `accessibilityState` is now a typed interface.

  **Fixed (native parity):**

  - Consistent color parsing across platforms: 8-digit hex is `#RRGGBBAA` (alpha last) everywhere; added `#RGB`/`#RGBA`, `rgb()`/`rgba()` (with alpha), and a shared named-color set. Invalid colors keep the previous style and log a warning instead of rendering transparent (Apple) or being silently dropped (Android).
  - Android: adaptive dark-mode-aware text color, button press feedback, V8 stack traces in the error overlay, `aspectRatio`, throttled list scroll events, input focus affordance.
  - iOS: DEBUG logging for bridge operations dropped on unknown nodes and for unknown component types; lazy list row measurement; `accessibilityRole` preserves reactive traits; Dynamic Type scaling.
  - macOS: `secureTextEntry` now masks input, `VList` uses targeted row insert/remove, `align-items: stretch` no longer overrides a definite cross-axis size, `importantForAccessibility`, `VVideo` play/pause events.
  - Docs: added local search, surfaced previously orphaned pages (`VDrawer`, navigation-components guide, `useTeleport`), and corrected broken examples (`useAnimation`, `VSuspense`, `useTeleport`, `VInput`).

## 0.7.6

### Patch Changes

- 8f8b777: Keep every workspace and generated app on one exact Vue dependency cohort,
  validate physical runtime duplication, and exercise Vue 3.6 compatibility in a
  non-publishing CI lane. Reject unsupported Vapor SFC modes early and keep the
  native renderer isolated from DOM renderer aliases.

## 0.7.5

## 0.7.4

### Patch Changes

- adcb64c: Prevent delayed Android native-module completions from resolving a callback ID reused by a replacement JavaScript bundle after hot reload.
- adcb64c: Keep native WebSocket lifecycle events bound to the socket that created them,
  suppress stale callbacks after same-ID reconnects, and emit terminal events
  exactly once. Apple connections now share a serialized URLSession state
  machine and report `open` only after the WebSocket handshake succeeds. Android
  hot reload now destroys the previous native-module snapshot and registers fresh
  host-owned modules so live sockets cannot survive a replaced JavaScript bundle.
  Application modules returned by `VueNativeActivity.createNativeModules()` are also
  recreated for the replacement JavaScript world.

## 0.7.3

### Patch Changes

- 5d6dfdf: Keep dynamic `VText` children synchronized after edits, moves, and removals on
  iOS, Android, and macOS, and preserve Apple certificate pinning across
  cross-host redirects.

## 0.7.2

### Patch Changes

- 385dd68: Preserve Android Activity context for native views, safely tear down Apple database handles, reject empty SQLite statements without crashing, and ignore async native callbacks from replaced JavaScript hosts.

## 0.7.1

### Patch Changes

- 7f39222: Prevent Android modal teardown from dispatching dismiss events, and publish Android source archives without duplicate Kotlin entries.

  Enforce warning-free iOS Swift linting and move the remaining GitHub Actions to Node 24 runtimes.

## 0.7.0

### Minor Changes

- ba8c07b: Expose macOS runtime component wrappers for toolbar, split view, and outline view usage from Vue.

  Harden renderer and composable lifecycle behavior across remounts, native-node removal, dialogs, device state, geolocation, tab identity, HTTP requests, and event dispatch.

  Improve native parity and cleanup across iOS, Android, and macOS, including host replacement, keyed moves, modal and picker behavior, percentage flex dimensions, back handling, certificate-pinned HTTP/fetch requests, and native-module ownership.

  Make native-block generation deterministic and safe for multi-module SFCs. Generated APIs now use actual bridge dispatch labels and Promise types, Swift registries are platform-specific, and Kotlin modules receive the active host context plus atomic bridge initialization.

  Harden the Vite codegen integration so add/change/unlink events are serialized, last-known-good output survives parse errors, and generation failures stop production builds.

  Make iOS and Android OTA updates usable end to end: require verified version/hash metadata, implement verify and partial-download cleanup methods, keep rollback-safe content-addressed bundles, and load valid applied bundles at production startup with an embedded fallback.

  Make fresh CLI scaffolds self-contained and verifiable: package the native runtimes from cache-safe inputs, regenerate them before every pack, embed the JavaScript bundle in generated iOS apps, copy it into Android assets, validate build modes, and await native subprocess completion without shell-interpolating user input.

  Strengthen release gates with native contract checks, Knip, non-mutating Lefthook hooks, integrated local-tarball scaffold smoke tests, example and editor-tool type checks, least-privilege publish jobs, and post-version validation before publication.

  Require publication to follow a successful CI run for the exact trusted main-branch commit, and reject stale releases if main advances during validation.

  Close additional native parity gaps around image source loading and stale requests, WebView listener isolation and initial JavaScript policy, pre-Android-13 notification permission status, and deterministic Apple view-factory destruction.

  Make video autoplay and programmatic pause state safe across source preparation and replacement on iOS, Android, and macOS, and clean up native media, dialog, modal, toolbar, keyboard, image, and WebView resources during unmount or hot reload. Lay out detached macOS modal content and keep user-close dismissal state exact and reopenable.

  Polish public runtime and navigation behavior across transitions, drawer/tab declarative screens, push errors, accessibility state, modal styling, deep links, and documented examples.

## 0.6.5

## 0.6.3

## 0.5.0

### Minor Changes

- # v0.6.0 - Navigation Components & Teleport

  ## 🎉 New Features

  ### Navigation Components

  - **VTabBar** - Tab bar navigation component with badge support
  - **VDrawer** - Drawer/side menu navigation with sections and items
  - Both components auto-registered and ready to use

  ### Teleport Support

  - **Teleport** component for rendering outside parent hierarchy
  - Perfect for modals, dialogs, tooltips, and overlays
  - Programmatic API via `useTeleport()` composable
  - Full iOS and Android native implementation

  ### v-model Directive

  - Two-way data binding for form inputs
  - Support for modifiers: `.lazy`, `.number`, `.trim`
  - Works with VInput, VSwitch, VSlider, VCheckbox, and more
  - Auto-registered in createApp

  ## 🧪 Testing

  ### E2E Testing

  - Maestro framework integration
  - 4 pre-built test flows (onboarding, login, navigation, settings)
  - CI-ready commands: `bun run test:e2e:ios`, `bun run test:e2e:android`

  ## 📚 Documentation

  ### New Guides

  - **Teleport Guide** - Complete usage guide with patterns and troubleshooting
  - **Forms Guide** - Comprehensive v-model documentation
  - **Navigation Components** - VTabBar and VDrawer usage guide

  ### Examples

  - All 16 example apps now have comprehensive READMEs
  - Includes screenshots, key concepts, and running instructions

  ## 🔧 Infrastructure

  ### Changesets

  - Automated versioning and changelog generation
  - Scripts: `bun run version`, `bun run release`, `bun run version:check`

  ### GitHub Community

  - Issue templates (bug reports, feature requests)
  - Pull request template with checklist
  - Code of Conduct (Contributor Covenant 2.0)
  - Security policy
  - Funding configuration

  ## 📦 Dependencies

  ### Vue Alignment

  - All packages aligned to Vue 3.5.12
  - Peer dependencies properly declared
  - No more version mismatches

  ## 🚀 Breaking Changes

  None - This is a minor release with new features only.

  ## 📝 Migration

  No migration needed - all changes are additive.

  ### Try the new features:

  ```vue
  <!-- Tab Bar -->
  <VTabBar :tabs="tabs" :activeTab="activeTab" />

  <!-- Drawer -->
  <VDrawer v-model:open="drawerOpen">
    <VDrawer.Item icon="🏠" label="Home" />
  </VDrawer>

  <!-- Teleport -->
  <Teleport to="modal">
    <VModal>Content</VModal>
  </Teleport>

  <!-- v-model -->
  <VInput v-model="text" />
  ```

### Patch Changes

- # Changesets Integration

  ## Added

  - Automated versioning with Changesets
  - New scripts: `version`, `release`, `version:check`
  - Fixed versioning for core packages

  ## Changed

  - Updated Changesets config to sync versions across 4 core packages

  ## Fixed

  - Manual versioning errors
  - Version sync issues between packages
