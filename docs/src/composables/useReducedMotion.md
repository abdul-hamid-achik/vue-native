# useReducedMotion

Whether the user asked the system for less motion: **Reduce motion** on iOS and macOS, **Remove animations** on Android.

## Usage

```vue
<script setup>
import { useReducedMotion, useAnimation, ref } from '@thelacanians/vue-native-runtime'

const { reduceMotion } = useReducedMotion()
const { timing } = useAnimation()
const card = ref()

function open() {
  timing(card, { translateY: 0, opacity: 1 }, { duration: reduceMotion.value ? 0 : 300 })
}
</script>
```

## API

```ts
useReducedMotion(): { reduceMotion: Ref<boolean> }
```

`reduceMotion` is `false` until the native side has answered, and follows the setting while the component is mounted.

[`VTransition`](../components/VTransition.md) already respects the setting. `useAnimation` does not: it runs what you ask for.

## Platform Support

| Platform | Source |
|----------|--------|
| iOS | `UIAccessibility.isReduceMotionEnabled` |
| Android | Animator duration scale is 0 (Settings > Accessibility > Remove animations) |
| macOS | `NSWorkspace.accessibilityDisplayShouldReduceMotion` |
