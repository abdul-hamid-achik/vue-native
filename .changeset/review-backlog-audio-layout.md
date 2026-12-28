---
"@thelacanians/vue-native-cli": patch
"@thelacanians/vue-native-runtime": patch
---

Audio: interruptions and headphone unplugging pause playback and emit `audio:interrupted` (`useAudio().onInterrupted`); events of a clip that a newer `play()` replaced are ignored; `play()` resolves `true` when the clip started and `false` when it was cancelled; `useAudio().deactivate()` releases the audio session so other apps' audio resumes. Android now takes transient audio focus while a clip plays.

`useFileSystem().exists()` resolves `false` for a path outside the sandbox instead of rejecting. `v-show` takes hidden views out of the layout. `VTransition` respects Reduce Motion, exposed as `useReducedMotion()`. `VueNativeViewController.loadingBackgroundColor` configures the loading background, `useColorScheme()` is right from the first frame, `useDeviceInfo()` gains `appVersion` and `buildNumber`, and on iOS a relayout no longer resizes a view that has a scale or translate applied.
