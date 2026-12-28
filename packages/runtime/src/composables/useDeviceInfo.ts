import { ref, onMounted } from '@vue/runtime-core'
import { NativeBridge } from '../bridge'

export interface DeviceInfo {
  model?: string
  systemVersion?: string
  systemName?: string
  name?: string
  /** Legacy Android key retained for compatibility with older native runtimes. */
  deviceName?: string
  screenWidth?: number
  screenHeight?: number
  scale?: number
  /** Legacy Android key retained for compatibility with older native runtimes. */
  screenScale?: number
  locale?: string
  colorScheme?: 'light' | 'dark'
  /** The app's marketing version (`CFBundleShortVersionString`, `versionName`). */
  appVersion?: string
  /** The app's build number (`CFBundleVersion`, `versionCode`). */
  buildNumber?: string
}

/**
 * Device information composable.
 *
 * Fetches device info once on mount and exposes reactive refs.
 *
 * @example
 * ```ts
 * const { model, screenWidth, screenHeight } = useDeviceInfo()
 * ```
 */
export function useDeviceInfo() {
  const model = ref('')
  const systemVersion = ref('')
  const systemName = ref('')
  const name = ref('')
  const screenWidth = ref(0)
  const screenHeight = ref(0)
  const scale = ref(1)
  const appVersion = ref('')
  const buildNumber = ref('')
  const isLoaded = ref(false)

  async function fetchInfo(): Promise<void> {
    const info = await NativeBridge.invokeNativeModule('DeviceInfo', 'getInfo', []) as DeviceInfo
    model.value = info.model ?? ''
    systemVersion.value = info.systemVersion ?? ''
    systemName.value = info.systemName ?? ''
    // Android shipped `deviceName`/`screenScale` before the public runtime
    // contract settled on `name`/`scale`. Accept both while native runtimes
    // converge so applications do not silently lose device metadata.
    name.value = info.name ?? info.deviceName ?? ''
    screenWidth.value = info.screenWidth ?? 0
    screenHeight.value = info.screenHeight ?? 0
    scale.value = info.scale ?? info.screenScale ?? 1
    appVersion.value = info.appVersion ?? ''
    buildNumber.value = info.buildNumber ?? ''
    isLoaded.value = true
  }

  onMounted(() => {
    // DeviceInfo is optional in test, preview, and partially embedded hosts.
    // Do not turn an unavailable module into an unhandled lifecycle rejection.
    void fetchInfo().catch(() => undefined)
  })

  return {
    model,
    systemVersion,
    systemName,
    name,
    screenWidth,
    screenHeight,
    scale,
    appVersion,
    buildNumber,
    isLoaded,
    fetchInfo,
  }
}
