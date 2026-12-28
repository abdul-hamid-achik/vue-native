import { ref, onUnmounted } from '@vue/runtime-core'
import { NativeBridge, registerBridgeStateReset } from '../bridge'

const CHANGE_EVENT = 'accessibility:reduceMotion'
/** A native layer that never answers must not stall a transition. */
const QUERY_TIMEOUT_MS = 1000

let known: boolean | undefined
let pending: Promise<boolean> | undefined
let watching = false

/** Forget the cached setting (teardown, hot reload, tests). @internal */
export function __resetReducedMotion(): void {
  known = undefined
  pending = undefined
  watching = false
}

registerBridgeStateReset(__resetReducedMotion)

/**
 * The system's Reduce Motion setting: a boolean once it is known, otherwise a
 * promise of it. Resolves `false` when the native side cannot say.
 *
 * @internal
 */
export function reduceMotionPreference(): boolean | Promise<boolean> {
  if (!watching) {
    watching = true
    NativeBridge.onGlobalEvent<{ enabled?: boolean }>(CHANGE_EVENT, (payload) => {
      known = payload.enabled === true
    })
  }
  if (known !== undefined) return known
  pending ??= NativeBridge.invokeNativeModule<{ enabled?: boolean } | undefined>(
    'Accessibility', 'getReduceMotion', [], QUERY_TIMEOUT_MS,
  ).then(
    result => (known ??= result?.enabled === true),
    // Remembered: asking again would hold up every leave by the timeout.
    () => (known ??= false),
  ).finally(() => {
    pending = undefined
  })
  return pending
}

/**
 * Reactive Reduce Motion setting (iOS and macOS "Reduce motion", Android
 * "Remove animations"). `false` until the native side has answered.
 *
 * @example
 * ```ts
 * const { reduceMotion } = useReducedMotion()
 * const duration = computed(() => (reduceMotion.value ? 0 : 300))
 * ```
 */
export function useReducedMotion() {
  const preference = reduceMotionPreference()
  const reduceMotion = ref(preference === true)
  if (typeof preference !== 'boolean') {
    preference.then((enabled) => {
      reduceMotion.value = enabled
    })
  }

  const unsubscribe = NativeBridge.onGlobalEvent<{ enabled?: boolean }>(CHANGE_EVENT, (payload) => {
    reduceMotion.value = payload.enabled === true
  })
  onUnmounted(unsubscribe)

  return { reduceMotion }
}
