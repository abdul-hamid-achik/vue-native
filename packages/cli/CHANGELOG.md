# @thelacanians/vue-native-cli

## 0.23.4

### Patch Changes

- de18d95: Audio: interruptions and headphone unplugging pause playback and emit `audio:interrupted` (`useAudio().onInterrupted`); events of a clip that a newer `play()` replaced are ignored; `play()` resolves `true` when the clip started and `false` when it was cancelled; `useAudio().deactivate()` releases the audio session so other apps' audio resumes. Android now takes transient audio focus while a clip plays.

  `useFileSystem().exists()` resolves `false` for a path outside the sandbox instead of rejecting. `v-show` takes hidden views out of the layout. `VTransition` respects Reduce Motion, exposed as `useReducedMotion()`. `VueNativeViewController.loadingBackgroundColor` configures the loading background, `useColorScheme()` is right from the first frame, `useDeviceInfo()` gains `appVersion` and `buildNumber`, and on iOS a relayout no longer resizes a view that has a scale or translate applied.

## 0.23.3

### Patch Changes

- c832160: iOS `Audio.startRecording` is safe on its own: it requests microphone access when the user was never asked (the call waits for the prompt) and rejects with `permission_denied` when access is denied, instead of recording silence. It also rejects, and cleans up, when the recorder fails to prepare or start. `play()` during a recording keeps the `playAndRecord` session so the microphone is not cut mid-take. `useAudio().startRecording` has no bridge timeout (it may wait on the prompt) and sets `error` when it rejects.
- 47490ad: `VTransition` can no longer leave an entering view stuck at its `enterFrom` style (e.g. invisible at opacity 0) when an animation call is lost, rejected or superseded: each element's enter chain carries a token, and a failed or cancelled enter snaps to `enterTo`. On iOS, `timing`/`spring` now apply `translateX`, `translateY`, `scale`, `scaleX` and `scaleY` (they were ignored, only opacity animated) and keep views interactive while animating. iOS audio: `stop()` and a newer `play()` cancel an in-flight remote download (a stopped clip no longer starts late; the superseded call resolves `{ cancelled: true }`), every failed `play()` emits `audio:error` so `isPlaying` resets, and `play(uri, { rate })` sets the playback speed (0.5 to 2.0, iOS only).

## 0.23.2

### Patch Changes

- 83506d4: `useAudio`: `startRecording({ metering: true })` reports the microphone input level on iOS (`recordingLevel` ref, `onRecordingLevel(handler)`, event `audio:recordingLevel`). Recording no longer leaves later playback on the quiet earpiece route: the session uses `defaultToSpeaker` while recording and returns to playback when it stops.
- 2678390: iOS: pending `fetch` promises and `setTimeout`/`setInterval` callbacks are now kept in the JS heap (`JSCallbackRegistry`) instead of `JSManagedValue`s owned by the context, which the garbage collector could free mid-request, so a request never settled or a timer never fired (intermittent hangs, most visible with concurrent requests). `VInput` padding now insets the text and placeholder instead of being ignored.
- 3525d07: iOS: the area behind the safe area (status bar, home indicator) follows a background-only change of the app's root view, e.g. a light/dark theme switch, instead of waiting for the next layout pass.
- 1278130: `useIAP`: iOS transactions now include the App Store–signed `jwsRepresentation` (plus `originalTransactionId`, `appAccountToken` and `environment`) so a server can verify purchases; `purchase(sku, { appAccountToken })` ties a purchase to your user; new `showManageSubscriptions()` opens the system subscription screen (iOS sheet, Play Store on Android); transaction updates carry the same fields and report refunds as `revoked`.
- 2f04976: iOS native fixes: pill corner radii (`borderRadius: 999`) no longer hide the view, the area behind the safe area takes the app's background instead of black, unset accessibility props no longer hide whole subtrees from VoiceOver and UI tests, and `fetch` responses expose a `Headers`-like `response.headers` with `get()` (also on macOS).
- 0abc22f: iOS: `<VSVG>` no longer crashes Debug builds on Apple Silicon simulators and new devices (SVGKit's device table assertion), `VKeyboardAvoiding` scrolls the focused field and what follows it into view, and `VScrollView` applies `contentContainerStyle` (with `flexGrow` filling the viewport).
- b455249: macOS and the shared polyfills: pending `fetch` promises and `setTimeout`/`setInterval` callbacks are now kept in the JS heap (`JSCallbackRegistry`) instead of `JSManagedValue`s owned by the context, which the garbage collector could free mid-request, so a request never settled or a timer never fired.

## 0.23.1

### Patch Changes

- 3c680d2: Android accepts `sha1/` certificate pins again, fixing a 0.23.0 regression.

  0.23.0 started treating `sha1/` pins as malformed on Android, and the same
  release refuses a host whose pins are all malformed, so an app that pinned a
  host only with `sha1/` hashes could no longer connect to it. `sha1/` pins are
  valid again on Android and log a deprecation warning. They have never worked
  on iOS or macOS; move to `sha256/` pins, which every platform accepts.

- f90dc8b: Android projects created with `vue-native create` build again.

  Since 0.21.0 the vendored `:VueNativeCore` module reads its dependency
  versions from `native/android/gradle/libs.versions.toml`, but the generated
  `android/settings.gradle.kts` never registered that catalog, so every
  scaffolded Android build failed with "Unresolved reference: libs". New
  projects register it, and `vue-native upgrade` adds it to existing ones.
  Hosts that do not upgrade can add this inside `dependencyResolutionManagement`:

  ```kotlin
  versionCatalogs {
      create("libs") {
          from(files("../native/android/gradle/libs.versions.toml"))
      }
  }
  ```

- 204f598: `vue-native run ios` and `run macos` no longer hang during the build.

  The CLI started xcodebuild with piped output and read only stderr. Once
  xcodebuild had written about 64 KB to stdout, which a first build does, it
  blocked on the full pipe and the command waited forever with no CPU use.
  Output streams without a reader are now drained.

## 0.23.0

### Minor Changes

- 0aa3ad4: macOS: `useFileSystem()` and `useDatabase()` are confined to per-app folders.

  The macOS scaffold runs without the App Sandbox, so the FileSystem roots
  resolved to `~/Documents`, `~/Library/Caches`, `~/Library/Application Support`
  and the shared `$TMPDIR`. JavaScript could read and write every app's data
  there. On a non-sandboxed host the roots are now
  `~/Library/Application Support/<bundle id>`, `~/Library/Caches/<bundle id>` and
  `$TMPDIR/<bundle id>`, and documents live in
  `<Application Support>/<bundle id>/Documents`. `getDocumentsPath` and
  `getCachesPath` report the new folders, and audio recordings and captured photos
  are written to the per-app temporary folder so their paths stay readable.
  Sandboxed hosts and iOS are unchanged.

  Breaking for existing macOS apps: files written under `~/Documents`, and
  databases in `~/Documents/databases`, are no longer reachable from JavaScript.
  Move them into the new folders, or set
  `FileSystemSandbox.shared.allowsUserDocumentsDirectory = true` from Swift at
  launch to keep using the real `~/Documents` (this also restores the old database
  location).

- 0886a44: OTA: signed release manifests, a monotonic version floor, and strict versions.

  - The publisher can now sign a manifest that binds the version to the bundle:
    the UTF-8 bytes of `vue-native-ota-v1`, the version and the lowercase SHA-256,
    separated by newlines. A signature over the raw bundle bytes still verifies but
    is deprecated, because it lets anyone who can serve bytes replay an old signed
    bundle under a higher version. Hosts can refuse legacy signatures with the
    Info.plist Boolean `VueNativeOTARequireSignedManifest` or the
    `com.vuenative.ota.requireSignedManifest` meta-data.
  - The anti-downgrade floor is now the highest version ever applied, stored
    natively. Rolling back no longer lowers it, so after a rollback ship a higher
    version.
  - Versions must be an optional `v`, one to four dotted numbers, an optional
    `-prerelease` and an ignored `+build`. Anything else is rejected. The old
    comparator ranked `v1.8.0` above `1.9.0`; ordering now follows semver
    precedence on iOS and Android.
  - iOS accepts a base64 signature split across lines, as Android already did,
    so a `base64` that wraps its output no longer fails verification on iOS only.

### Patch Changes

- 38ac9bc: `testID` reaches native views, and VCheckbox speaks on iOS.

  - `testID` was declared on five components and dropped by every platform. It now
    sets `accessibilityIdentifier` on iOS and macOS and the node's
    `viewIdResourceName` on Android, so XCUITest, UiAutomator and Maestro can find
    views.
  - iOS `VCheckbox` is one VoiceOver element with a button trait, its label, a
    checked/unchecked value, and a not-enabled trait while disabled.
  - macOS maps `accessibilityRole: 'adjustable'` to a slider, as iOS and Android do.

- 0ef62ec: `vue-native upgrade` warns outside git and records the version last.

  Outside a git repository, local edits to `native/` cannot be detected, so
  upgrade now says so before overwriting them. The version stamp is written after
  the host patches, so a failed patch is retried on the next run.

- 741f9b5: macOS: aspect-ratio flex items, menu modifiers, and `<VSVG>` loads.

  - A flex item with a definite cross size and an `aspectRatio` uses the ratio as
    its flex basis, so growing siblings no longer overflow the container.
  - A negative menu `modifiers` value no longer crashes the app, and menu
    rebuilds release the item proxies they replace.
  - Remote `<VSVG>` loads honour certificate pinning, and local SVG paths are
    confined to the FileSystem sandbox.

- 4986bd1: Database: raw SQL cannot attach other files, and `VACUUM` works again on Apple.

  On Android, `execute`, `query` and `executeTransaction` refuse `ATTACH`,
  `DETACH` and `VACUUM INTO`, as Apple already did, so raw SQL cannot reach SQLite
  files outside the database name it was given. On iOS and macOS the attach limit
  that enforced this also broke plain `VACUUM`; it is replaced by an authorizer
  that only permits VACUUM's private temporary database. On Android,
  `rowsAffected` is now right for `INSERT OR IGNORE` and multi-row inserts, and
  `REPLACE` reports `insertId`.

- 0aa3ad4: FileSystem: protected trees, redirect checks, and real directory moves on Android.

  `copyFile`, `moveFile` and `downloadFile` refuse to replace or move a sandbox
  root or an ancestor of the OTA store on iOS, macOS and Android. `downloadFile`
  re-checks every redirect, so an https download cannot be redirected to
  cleartext. On Android, copying or moving a directory now carries its contents
  instead of reporting success with an empty target.

- 9716d11: Certificate pinning no longer fails open on a malformed first configuration.

  A host whose first pin list is entirely malformed was left unpinned without an
  error. It is now refused until a valid pin is configured; an empty list still
  unpins the host, and a malformed update keeps the previous valid pins. On
  Android only `sha256/` pins are valid, as on Apple.

- a7d1b2f: SecureStorage: safer `setProtected`, and Android survives an Auto Backup restore.

  `setProtected` validates the value before deleting the existing secret. On
  Android the encrypted store is excluded from backup and device transfer in new
  projects, because its Keystore key does not migrate (existing apps should add
  the same rules, see the useSecureStorage docs). A store that still cannot be
  decrypted is reset instead of disabling the module.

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

### Minor Changes

- 3af2cea: Add `vue-native upgrade`, the migration path that 0.21.0 shipped without.

  Every scaffolded project commits a vendored copy of the whole framework source,
  so after a breaking release the only migration was re-scaffolding by hand or
  editing ~424 files. `upgrade` re-vendors `native/` from the running CLI,
  repoints the published dependencies at its version, and rewrites the
  `native/.vue-native-version` stamp with `upgradedFrom` and `upgradedAt`.

  It refuses without `--force` in the two cases where safe and destructive are
  indistinguishable: a project with no stamp (scaffolded before 0.21.0, where a
  stale tree looks exactly like an edited one) and a `native/` tree with
  uncommitted local modifications in a git repository. `--dry-run` prints the
  plan and writes nothing. Re-vendoring overwrites rather than deleting, so
  files you added inside `native/` survive even under `--force`; files the
  framework renamed upstream do not remove themselves and the command says to
  review `git status` afterwards.

  Upgrading across the `<VSVG>` split also rewires the host: the command adds
  the `VueNativeCoreSVG` / `VueNativeMacOSSVG` product to `ios/project.yml` /
  `macos/project.yml` and the `register()` call to each generated `AppDelegate`
  (before `super` on macOS), because a pre-split host keeps building without the
  new sibling package and `<VSVG>` would otherwise degrade to a logged error and
  a blank view. The edits are additive and idempotent; a host file whose shape
  the command does not recognise is left untouched with a warning.

### Patch Changes

- 0eaf139: Scaffolded apps now link the optional SVG product and bootstrap it at launch.

  `<VSVG>` is the framework's only SVGKit consumer, so on iOS and macOS it moved
  out of the core package into optional add-on products (`VueNativeCoreSVG` /
  `VueNativeMacOSSVG`) — an app that never renders an SVG no longer resolves
  SVGKit or the CocoaLumberjack version pin SVGKit's stale platform floors forced
  on every consumer. `vue-native create` keeps `<VSVG>` working out of the box:
  the generated `project.yml` links the add-on product and the generated
  `AppDelegate` calls `VueNativeCoreSVG.register()` (macOS: before `super` in
  `applicationDidFinishLaunching`). Hosts integrated by hand must add the product
  and the call themselves; without it `<VSVG>` renders nothing and the framework
  logs an error naming the product and the fix. `vue-native upgrade` re-vendors
  the new sibling package like the rest of `native/`.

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

- 03aff46: `vue-native generate` treats parse errors as failures and commits generated files atomically (write, then prune stale output). `vue-native doctor [--json]` reports toolchain and native-project health. Scaffolded apps no longer enable DOM libs, pin Gradle 8.6 to match the bundled wrapper, and include a `macos` config section.
- 03aff46: Add `vue-native inspect [--json]` (project snapshot) and `vue-native capabilities [--json]` (framework component/module/limitation manifest). VSectionList `stickySectionHeaders` now applies at runtime on iOS and Android, matching macOS.

### Patch Changes

- 03aff46: `bun run smoke:app-shell` now probes simulators and physical devices, runs the iOS host-boot fixture on an available Simulator, and records skip reasons when phones are paired but disconnected. `NotificationsModule` no longer crashes XCTest by touching `UNUserNotificationCenter` in the xctest agent. `bun run ios:ensure-simulator` downloads the iOS runtime when it is missing.
- 03aff46: Add a committed app-shell fixture and host-boot smoke. `vue-native` hosts can load `fixtures/app-shell/vue-native-bundle.js` and expose stable accessibility ids (`app-shell-root`, `app-shell-label`). `bun run smoke:app-shell` writes `artifacts/app-shell-smoke.json` with per-platform pass/skip reasons. Physical-device evidence stays separate.
- 03aff46: `vue-native build` and `vue-native run` now fail when the native project or the produced `.app` / APK / AAB / xcarchive is missing, instead of exiting 0 after only the JS bundle. Pass `--bundle-only` to stop after `dist/vue-native-bundle.js`. Apple product lookup is shared, newest-DerivedData-first, and scheme-scoped on iOS and macOS.
- Updated dependencies [03aff46]
  - @thelacanians/vue-native-codegen@0.6.8

## 0.19.0

### Minor Changes

- fce8d47: `skewX`/`skewY` transforms now render on Android. A transform list containing skew is composed into a single native matrix with the exact same composition order and center pivot as iOS's transform engine (parity verified numerically case by case), applied via `setAnimationMatrix` on API 29+ and a static `fillAfter` animation on API 21–28. The common no-skew path is untouched, and native-driven pan now composes with a skewed view (it keeps its skew while dragged). Known limits, both documented: Android hit-testing does not follow skewed geometry, and skew combined with `rotateX`/`rotateY`/`perspective` in the same list still falls back to ignoring the skew with a one-time warning.
- 7755434: Developer-experience and platform-parity round: debug builds with a dev server configured now show a small hot-reload connection badge (orange "Connecting…", red "Disconnected — check `vue-native dev`" after several failed attempts, green "Connected" that auto-hides) on iOS, Android, and macOS; `useCamera().scanQRCode()` works on Android via a CameraX scanning screen backed by ML Kit's bundled barcode model with iOS-matching payloads and `type` strings; `usePermissions()` supports `'contacts'` and `'calendar'` on all platforms (the macOS module also no longer collapses `restricted` into `denied`); `VRefreshControl`'s `style` prop actually reaches the native view; and macOS scroll views finally lay out their document content through the shared layout engine (previously the recursive layout pass never descended past `NSClipView`, leaving scroll content at zero size — `flexGrow` directly inside scroll content remains a documented limitation).

### Patch Changes

- 5f114a5: Toolchain fixes: `run android`/`build android` now work on Windows (the CLI resolves `gradlew.bat` with a shell instead of spawning the POSIX `./gradlew` script); `vue-native dev` fails fast with an actionable message when Bun is missing instead of hanging on "Waiting for app to connect..."; iOS/macOS commands on non-macOS hosts explain that Xcode on macOS is required instead of suggesting `brew install xcodegen`; the `<native>` block validator accepts `NativeModule` anywhere in a class's conformance list (e.g. `class LocationModule: NSObject, NativeModule` — previously rejected with a misleading error); the Vite plugin no longer re-scans nested `node_modules` trees on every hot-reload edit; scaffolded `.gitignore` excludes the XcodeGen-generated `ios/*.xcodeproj`/`*.xcworkspace`; and `run`/`build` warn when `vue-native.config.ts` deployment targets have drifted from the native project files (which are the source of truth after scaffolding).
- e57eb94: macOS `VScrollView` pins overlay scrollers (matching the iOS-style indicators used everywhere else), so layout no longer varies by host input devices — legacy inset scrollers reserved ~15pt of content width when a mouse was plugged in.
- b50d90c: Native runtime fixes across all three platforms (shipped via the CLI's bundled native sources and the republished Android AAR). iOS: `VScrollView` `horizontal` now actually scrolls horizontally (the content view was always laid out width-pinned); `lineHeight`/`letterSpacing`/`textDecorationLine` on `VText` no longer overwrite each other (attributes accumulate per label and survive text/font changes, also fixed on macOS); `forceTouch` fires (its handler view was never added to the hierarchy — same fix applied to macOS pressure and hover tracking); keyframe `scale` animates both axes instead of deforming the view; per-corner border radii apply the last value and reset on removal; `vn_keyWindow` prefers the foreground-active scene; and a missing embedded bundle now shows an actionable DEBUG error overlay instead of a silent black screen. Android: the error overlay is suppressed in non-debuggable (release) host apps — stack traces no longer reach end users; in-flight `fetch()` callbacks can no longer crash the process after the V8 runtime is released; `useBiometry` reports the generic `biometric` type instead of claiming `faceID` on fingerprint devices; the cached FCM push token survives hot reloads; hot reload retries indefinitely with exponential backoff (matching iOS) instead of giving up after ~20s; unsupported `skewX`/`skewY` warn once explicitly; and `useCamera`'s `launchCamera`/`launchImageLibrary`/`captureVideo` are now fully implemented (previously stubs that always errored) with iOS-matching payloads — `scanQRCode` remains iOS-only for now.
- Updated dependencies [5f114a5]
  - @thelacanians/vue-native-codegen@0.6.7

## 0.18.1

## 0.18.0

### Minor Changes

- ac43754: Add interactive prompts and a [@clack/prompts](https://www.npmjs.com/package/@clack/prompts) UI across the CLI:

  - `vue-native create` now prompts for the project name and template when they are omitted, with live validation.
  - `vue-native run` and `vue-native build` prompt for the target platform when it is omitted.
  - All commands render with the clack UI (intro, step/success/warn logs, notes, outro).

  Non-interactive usage is unchanged: when stdin is not a TTY, missing required arguments still produce a clear error instead of waiting for input.

### Patch Changes

- f8b825f: Make Android Gradle failures diagnosable instead of opaque:

  - `vue-native run android` and `vue-native build android` now capture Gradle's stderr and print the `* What went wrong:` block (SDK location not found, wrong Java version, unaccepted SDK licenses, Kotlin compile errors, ...) when the build exits non-zero, instead of only a bare exit code.
  - When the Gradle wrapper exists but cannot be executed (spawn ENOENT — e.g. NixOS hosts without `/usr/bin/env`), the CLI now prints an actionable hint to run it through a shell.

## 0.17.0

## 0.16.0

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

### Patch Changes

- 1a834f1: **Runtime:**

  - New `useAccessibility()` composable: `announce(message)` makes the screen reader (VoiceOver/TalkBack) speak a status message without moving focus, and `setFocus(target)` moves accessibility focus to a view (WCAG 4.1.3 / 2.4.3). Backed by a native `Accessibility` module on iOS/Android/macOS (ships with the tag).
  - `createTheme`'s `ThemeProvider` accepts a `followSystem` prop that syncs the color scheme with the system appearance (via `useColorScheme`) and updates automatically when the OS switches light/dark mode.
  - `useBackHandler` no longer calls the Android-only `BackHandler.exitApp` on iOS/macOS (avoids a guaranteed failure when the back event is dispatched programmatically there).

  **CLI:**

  - Fixed `vue-native run ios` selecting the wrong app from DerivedData: projects are now sorted by modification time (most recent first) instead of reversed alphabetical order.
  - `vue-native dev --port` now validates the port (integer in 1–65535) and fails with a clear error instead of crashing obscurely.

## 0.13.0

## 0.12.0

## 0.11.0

### Minor Changes

- c021ede: Hot-reload authentication for network-exposed dev servers.

  - The Vite plugin now embeds a persisted hot-reload token into the bundle (`__HOT_RELOAD_TOKEN__`, stored under `node_modules/.vue-native/hot-reload-token`), and the runtime exposes it as a global so the native hot-reload client can present it.
  - `vue-native dev --lan` now requires that token: LAN clients must present a valid `?token=` on the WebSocket connection or they are rejected, so a rogue client on your network cannot inject a bundle. Loopback connections (simulators/emulators) are unaffected and the default localhost-only binding is unchanged.
  - iOS, Android, and macOS read the token from the loaded bundle and include it when connecting/reconnecting (ships with the tag).

## 0.10.0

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
- Updated dependencies [8f8b777]
  - @thelacanians/vue-native-sfc-parser@0.6.7

## 0.7.5

### Patch Changes

- edaa4d4: Correct public documentation and examples for platform-targeted development,
  WebSocket and Android host lifecycle APIs, and native-block code generation.
  Package guidance now uses executable commands, current native-module
  signatures, canonical output paths, and collision-free example module names.
- Updated dependencies [edaa4d4]
  - @thelacanians/vue-native-codegen@0.6.6
  - @thelacanians/vue-native-sfc-parser@0.6.6

## 0.7.4

### Patch Changes

- adcb64c: Make the selected iOS, Android, or macOS CLI target authoritative in Vite, including for configs with an existing explicit platform. Validate platform environment values, expose the scaffolded platform constant type, and reject contradictory multi-platform development commands.

## 0.7.3

## 0.7.2

## 0.7.1

## 0.7.0

### Patch Changes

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

- Updated dependencies [ba8c07b]
  - @thelacanians/vue-native-codegen@0.6.5

## 0.6.5

### Patch Changes

- 17ce628: Release pipeline fixes:

  - CLI `prebuild` no longer copies Swift/Gradle build caches into the package (uses `rsync` with targeted excludes; published tarball ~361 KB instead of multi-GB).
  - `vue-native --version` now reads the real version from package.json (was hard-coded to 0.1.0).
  - Android Maven publication and scaffolded SPM/Gradle dep coordinates now derive from `packages/runtime/package.json`, keeping the native artifact version in sync with the JS runtime release.
  - Added a root `Package.swift` so `https://github.com/abdul-hamid-achik/vue-native` resolves cleanly via SPM.
  - Publish workflow builds _after_ `changeset version` so dist artifacts match the version they ship with.

## 0.6.3

### Patch Changes

- 4bdb630: Fix `workspace:*` protocol that caused `npm error Unsupported URL Type "workspace:"` when installing packages globally. Replaced with `^0.0.1` semver ranges for internal dependencies (sfc-parser, codegen) that are bundled into dist at build time.
- Updated dependencies [4bdb630]
  - @thelacanians/vue-native-sfc-parser@0.0.2
  - @thelacanians/vue-native-codegen@0.0.2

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
