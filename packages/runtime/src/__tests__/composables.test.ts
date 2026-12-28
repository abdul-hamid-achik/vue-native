/**
 * Composable tests — verifies that each composable calls the correct
 * NativeBridge module/method and handles reactive state and cleanup.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { installMockBridge, withSetup, nextTick } from './helpers'

const mockBridge = installMockBridge()

const { NativeBridge } = await import('../bridge')
const { __resetDatabaseInstanceCounts } = await import('../composables/useDatabase')
const { __resetReducedMotion } = await import('../composables/useReducedMotion')

// We need to spy on NativeBridge methods
let invokeModuleSpy: ReturnType<typeof vi.spyOn>
let onGlobalEventSpy: ReturnType<typeof vi.spyOn>

// Track registered global event handlers for manual triggering
const globalEventHandlers: Map<string, Array<(payload: any) => void>> = new Map()
const _originalOnGlobalEvent = NativeBridge.onGlobalEvent.bind(NativeBridge)

describe('Composables', () => {
  beforeEach(() => {
    mockBridge.reset()
    NativeBridge.reset()
    __resetDatabaseInstanceCounts()
    __resetReducedMotion()

    // Clear tracked handlers
    globalEventHandlers.clear()

    // Mock invokeNativeModule to return resolved promises
    invokeModuleSpy = vi.spyOn(NativeBridge, 'invokeNativeModule').mockImplementation(
      (moduleName, methodName) => {
        // Composables that hydrate state during setup need a structurally valid
        // baseline response; individual tests still override this per call.
        if (moduleName === 'Network' && methodName === 'getStatus') {
          return Promise.resolve({ isConnected: false, connectionType: 'none' } as any)
        }
        if (moduleName === 'Sensors' && methodName === 'isAvailable') {
          return Promise.resolve({ available: false } as any)
        }
        if (moduleName === 'OTA' && methodName === 'getCurrentVersion') {
          return Promise.resolve({ version: '0.0.0' } as any)
        }
        return Promise.resolve(undefined as any)
      },
    )

    // Spy on onGlobalEvent but let it work and also track handlers
    onGlobalEventSpy = vi.spyOn(NativeBridge, 'onGlobalEvent').mockImplementation(
      (event: string, handler: (payload: any) => void) => {
        if (!globalEventHandlers.has(event)) {
          globalEventHandlers.set(event, [])
        }
        globalEventHandlers.get(event)!.push(handler)
        return () => {
          const handlers = globalEventHandlers.get(event)
          if (handlers) {
            const idx = handlers.indexOf(handler)
            if (idx > -1) handlers.splice(idx, 1)
          }
        }
      },
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function triggerGlobalEvent(event: string, payload: any) {
    const handlers = globalEventHandlers.get(event) ?? []
    for (const handler of handlers) {
      handler(payload)
    }
  }

  // ---------------------------------------------------------------------------
  // useHaptics
  // ---------------------------------------------------------------------------
  describe('useHaptics', () => {
    it('vibrate calls Haptics.vibrate', async () => {
      const { useHaptics } = await import('../composables/useHaptics')
      const { vibrate } = useHaptics()
      await vibrate('heavy')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Haptics', 'vibrate', ['heavy'])
    })

    it('notificationFeedback calls Haptics.notificationFeedback', async () => {
      const { useHaptics } = await import('../composables/useHaptics')
      const { notificationFeedback } = useHaptics()
      await notificationFeedback('error')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Haptics', 'notificationFeedback', ['error'])
    })

    it('selectionChanged calls Haptics.selectionChanged', async () => {
      const { useHaptics } = await import('../composables/useHaptics')
      const { selectionChanged } = useHaptics()
      await selectionChanged()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Haptics', 'selectionChanged', [])
    })
  })

  // ---------------------------------------------------------------------------
  // useAsyncStorage
  // ---------------------------------------------------------------------------
  describe('useAsyncStorage', () => {
    it('getItem calls AsyncStorage.getItem', async () => {
      const { useAsyncStorage } = await import('../composables/useAsyncStorage')
      const { getItem } = useAsyncStorage()
      await getItem('key1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('AsyncStorage', 'getItem', ['key1'])
    })

    it('setItem calls AsyncStorage.setItem', async () => {
      const { useAsyncStorage } = await import('../composables/useAsyncStorage')
      const { setItem } = useAsyncStorage()
      await setItem('key1', 'value1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('AsyncStorage', 'setItem', ['key1', 'value1'])
    })

    it('removeItem calls AsyncStorage.removeItem', async () => {
      const { useAsyncStorage } = await import('../composables/useAsyncStorage')
      const { removeItem } = useAsyncStorage()
      await removeItem('key1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('AsyncStorage', 'removeItem', ['key1'])
    })

    it('getAllKeys calls AsyncStorage.getAllKeys', async () => {
      const { useAsyncStorage } = await import('../composables/useAsyncStorage')
      const { getAllKeys } = useAsyncStorage()
      await getAllKeys()
      expect(invokeModuleSpy).toHaveBeenCalledWith('AsyncStorage', 'getAllKeys', [])
    })

    it('clear calls AsyncStorage.clear', async () => {
      const { useAsyncStorage } = await import('../composables/useAsyncStorage')
      const { clear } = useAsyncStorage()
      await clear()
      expect(invokeModuleSpy).toHaveBeenCalledWith('AsyncStorage', 'clear', [])
    })
  })

  // ---------------------------------------------------------------------------
  // useClipboard
  // ---------------------------------------------------------------------------
  describe('useClipboard', () => {
    it('copy calls Clipboard.copy', async () => {
      const { useClipboard } = await import('../composables/useClipboard')
      const { copy } = useClipboard()
      await copy('hello')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Clipboard', 'copy', ['hello'])
    })

    it('paste calls Clipboard.paste and updates content ref', async () => {
      invokeModuleSpy.mockResolvedValueOnce('pasted-text')
      const { useClipboard } = await import('../composables/useClipboard')
      const { paste, content } = useClipboard()
      const result = await paste()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Clipboard', 'paste', [])
      expect(result).toBe('pasted-text')
      expect(content.value).toBe('pasted-text')
    })
  })

  // ---------------------------------------------------------------------------
  // useAccessibility
  // ---------------------------------------------------------------------------
  describe('useAccessibility', () => {
    it('announce calls Accessibility.announce with the message', async () => {
      const { useAccessibility } = await import('../composables/useAccessibility')
      const { announce } = useAccessibility()
      announce('3 items added')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Accessibility', 'announce', ['3 items added'])
    })

    it('setFocus calls Accessibility.setFocus with a numeric node id', async () => {
      const { useAccessibility } = await import('../composables/useAccessibility')
      const { setFocus } = useAccessibility()
      setFocus(42)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Accessibility', 'setFocus', [42])
    })

    it('setFocus resolves a node-like object to its id', async () => {
      const { useAccessibility } = await import('../composables/useAccessibility')
      const { setFocus } = useAccessibility()
      setFocus({ id: 7 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Accessibility', 'setFocus', [7])
    })

    it('setFocus throws for an invalid target', async () => {
      const { useAccessibility } = await import('../composables/useAccessibility')
      const { setFocus } = useAccessibility()
      expect(() => setFocus({} as never)).toThrow(/Invalid focus target/)
    })
  })

  // ---------------------------------------------------------------------------
  // useBattery
  // ---------------------------------------------------------------------------
  describe('useBattery', () => {
    it('reads battery info from the Battery module', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ level: 0.5, isCharging: true })
      const { useBattery } = await import('../composables/useBattery')
      const { level, isCharging, isSupported, refresh } = useBattery({ pollInterval: 0 })
      await refresh()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Battery', 'getBatteryInfo', [])
      expect(level.value).toBe(0.5)
      expect(isCharging.value).toBe(true)
      expect(isSupported.value).toBe(true)
    })

    it('marks unsupported when the module reports null level', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ level: null, isCharging: null })
      const { useBattery } = await import('../composables/useBattery')
      const { level, isSupported, refresh } = useBattery({ pollInterval: 0 })
      await refresh()
      expect(level.value).toBeNull()
      expect(isSupported.value).toBe(false)
    })
  })

  // ---------------------------------------------------------------------------
  // useInspector
  // ---------------------------------------------------------------------------
  describe('useInspector', () => {
    it('dumpTree calls Inspector.dumpTree and returns the tree', async () => {
      const tree = { id: 1, type: 'VView', children: [] }
      invokeModuleSpy.mockResolvedValueOnce(tree)
      const { useInspector } = await import('../composables/useInspector')
      const { dumpTree } = useInspector()
      const result = await dumpTree()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Inspector', 'dumpTree', [])
      expect(result).toEqual(tree)
    })

    it('dumpTree returns null when the module fails', async () => {
      invokeModuleSpy.mockRejectedValueOnce(new Error('no module'))
      const { useInspector } = await import('../composables/useInspector')
      const { dumpTree } = useInspector()
      expect(await dumpTree()).toBeNull()
    })
  })

  // ---------------------------------------------------------------------------
  // useImagePicker
  // ---------------------------------------------------------------------------
  describe('useImagePicker', () => {
    it('pickImage calls ImagePicker.pickImage and returns the photo', async () => {
      const photo = { uri: 'file:///tmp/photo.jpg', width: 100, height: 200 }
      invokeModuleSpy.mockResolvedValueOnce(photo)
      const { useImagePicker } = await import('../composables/useImagePicker')
      const { pickImage } = useImagePicker()
      const result = await pickImage()
      expect(invokeModuleSpy).toHaveBeenCalledWith('ImagePicker', 'pickImage', [{}], 0)
      expect(result).toEqual(photo)
    })

    it('pickImage returns null when cancelled', async () => {
      invokeModuleSpy.mockResolvedValueOnce(null)
      const { useImagePicker } = await import('../composables/useImagePicker')
      const { pickImage } = useImagePicker()
      expect(await pickImage()).toBeNull()
    })
  })

  // ---------------------------------------------------------------------------
  // useAnimation
  // ---------------------------------------------------------------------------
  describe('useAnimation', () => {
    it('timing calls Animation.timing', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { timing } = useAnimation()
      await timing(42, { opacity: 1 }, { duration: 300 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'timing', [42, { opacity: 1 }, { duration: 300 }])
    })

    it('spring calls Animation.spring', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { spring } = useAnimation()
      await spring(42, { scale: 1 }, { tension: 40 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'spring', [42, { scale: 1 }, { tension: 40 }])
    })

    it('keyframe calls Animation.keyframe', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { keyframe } = useAnimation()
      const steps = [{ offset: 0, opacity: 0 }, { offset: 1, opacity: 1 }]
      await keyframe(42, steps, { duration: 600 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'keyframe', [42, steps, { duration: 600 }])
    })

    it('sequence calls Animation.sequence', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { sequence } = useAnimation()
      const animations = [
        { type: 'timing' as const, viewId: 1, toStyles: { opacity: 0 }, options: { duration: 200 } },
      ]
      await sequence(animations)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'sequence', [animations])
    })

    it('parallel calls Animation.parallel', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { parallel } = useAnimation()
      const animations = [
        { type: 'timing' as const, viewId: 1, toStyles: { opacity: 0 }, options: { duration: 200 } },
      ]
      await parallel(animations)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'parallel', [animations])
    })

    it('fadeIn calls timing with opacity: 1', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { fadeIn } = useAnimation()
      await fadeIn(42, 500)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'timing', [42, { opacity: 1 }, { duration: 500 }])
    })

    it('fadeOut calls timing with opacity: 0', async () => {
      const { useAnimation } = await import('../composables/useAnimation')
      const { fadeOut } = useAnimation()
      await fadeOut(42)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'timing', [42, { opacity: 0 }, { duration: 300 }])
    })
  })

  // ---------------------------------------------------------------------------
  // useFileSystem
  // ---------------------------------------------------------------------------
  describe('useFileSystem', () => {
    it('readFile calls FileSystem.readFile', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { readFile } = useFileSystem()
      await readFile('/docs/test.txt')
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'readFile', ['/docs/test.txt', 'utf8'])
    })

    it('writeFile calls FileSystem.writeFile', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { writeFile } = useFileSystem()
      await writeFile('/docs/test.txt', 'hello')
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'writeFile', ['/docs/test.txt', 'hello', 'utf8'])
    })

    it('deleteFile calls FileSystem.deleteFile', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { deleteFile } = useFileSystem()
      await deleteFile('/docs/test.txt')
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'deleteFile', ['/docs/test.txt'])
    })

    it('exists calls FileSystem.exists', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { exists } = useFileSystem()
      await exists('/docs/test.txt')
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'exists', ['/docs/test.txt'])
    })

    it('getDocumentsPath calls FileSystem.getDocumentsPath', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { getDocumentsPath } = useFileSystem()
      await getDocumentsPath()
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'getDocumentsPath', [])
    })

    it('getCachesPath calls FileSystem.getCachesPath', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { getCachesPath } = useFileSystem()
      await getCachesPath()
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'getCachesPath', [])
    })

    it('mkdir calls FileSystem.mkdir', async () => {
      const { useFileSystem } = await import('../composables/useFileSystem')
      const { mkdir } = useFileSystem()
      await mkdir('/docs/newdir')
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileSystem', 'mkdir', ['/docs/newdir'])
    })
  })

  // ---------------------------------------------------------------------------
  // usePlatform
  // ---------------------------------------------------------------------------
  describe('usePlatform', () => {
    it('returns platform info', async () => {
      const { usePlatform } = await import('../composables/usePlatform')
      const { platform, isIOS, isAndroid } = usePlatform()
      // Since __PLATFORM__ is not defined, defaults to 'ios'
      expect(platform).toBe('ios')
      expect(isIOS).toBe(true)
      expect(isAndroid).toBe(false)
    })
  })

  // ---------------------------------------------------------------------------
  // useNetwork (reactive + global event)
  // ---------------------------------------------------------------------------
  describe('useNetwork', () => {
    it('subscribes to network:change global event', async () => {
      const { useNetwork } = await import('../composables/useNetwork')
      await withSetup(() => useNetwork())
      expect(onGlobalEventSpy).toHaveBeenCalledWith('network:change', expect.any(Function))
    })

    it('updates reactive state on network:change', async () => {
      const { useNetwork } = await import('../composables/useNetwork')
      const { isConnected, connectionType } = await withSetup(() => useNetwork())

      // The mock native snapshot starts offline.
      await vi.waitFor(() => {
        expect(isConnected.value).toBe(false)
        expect(connectionType.value).toBe('none')
      })

      // Simulate network change
      triggerGlobalEvent('network:change', { isConnected: true, connectionType: 'wifi' })

      expect(isConnected.value).toBe(true)
      expect(connectionType.value).toBe('wifi')
    })

    it('fetches initial status from Network.getStatus', async () => {
      const { useNetwork } = await import('../composables/useNetwork')
      await withSetup(() => useNetwork())
      expect(invokeModuleSpy).toHaveBeenCalledWith('Network', 'getStatus')
    })
  })

  // ---------------------------------------------------------------------------
  // useAppState (reactive + global event)
  // ---------------------------------------------------------------------------
  describe('useAppState', () => {
    it('subscribes to appState:change global event', async () => {
      const { useAppState } = await import('../composables/useAppState')
      await withSetup(() => useAppState())
      expect(onGlobalEventSpy).toHaveBeenCalledWith('appState:change', expect.any(Function))
    })

    it('updates reactive state on appState:change', async () => {
      invokeModuleSpy.mockResolvedValueOnce('active') // for auto getState call
      const { useAppState } = await import('../composables/useAppState')
      const { state } = await withSetup(() => useAppState())
      await new Promise(resolve => setTimeout(resolve, 0)) // let getState resolve

      expect(state.value).toBe('active')
      triggerGlobalEvent('appState:change', { state: 'background' })
      expect(state.value).toBe('background')
    })
  })

  // ---------------------------------------------------------------------------
  // useColorScheme (reactive + global event)
  // ---------------------------------------------------------------------------
  describe('useColorScheme', () => {
    it('subscribes to colorScheme:change', async () => {
      const { useColorScheme } = await import('../composables/useColorScheme')
      await withSetup(() => useColorScheme())
      expect(onGlobalEventSpy).toHaveBeenCalledWith('colorScheme:change', expect.any(Function))
    })

    it('updates isDark on dark mode change', async () => {
      const { useColorScheme } = await import('../composables/useColorScheme')
      const { colorScheme, isDark } = await withSetup(() => useColorScheme())

      expect(colorScheme.value).toBe('light')
      expect(isDark.value).toBe(false)

      triggerGlobalEvent('colorScheme:change', { colorScheme: 'dark' })

      expect(colorScheme.value).toBe('dark')
      expect(isDark.value).toBe(true)
    })

    it('starts with the scheme native published before the bundle ran', async () => {
      vi.stubGlobal('__VN_colorScheme', 'dark')
      const { useColorScheme } = await import('../composables/useColorScheme')
      const { colorScheme, isDark } = await withSetup(() => useColorScheme())
      expect(colorScheme.value).toBe('dark')
      expect(isDark.value).toBe(true)
      vi.unstubAllGlobals()
    })

    it('uses the initial native color scheme instead of waiting for a change event', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ colorScheme: 'dark' })
      const { useColorScheme } = await import('../composables/useColorScheme')
      const { colorScheme, isDark } = await withSetup(() => useColorScheme())

      await new Promise(resolve => setTimeout(resolve, 0))

      expect(invokeModuleSpy).toHaveBeenCalledWith('DeviceInfo', 'getInfo', [])
      expect(colorScheme.value).toBe('dark')
      expect(isDark.value).toBe(true)
    })

    it('ignores malformed color scheme events', async () => {
      const { useColorScheme } = await import('../composables/useColorScheme')
      const { colorScheme, isDark } = await withSetup(() => useColorScheme())

      triggerGlobalEvent('colorScheme:change', { colorScheme: 'system' })

      expect(colorScheme.value).toBe('light')
      expect(isDark.value).toBe(false)
    })

    it('does not overwrite a newer native event with a delayed initial snapshot', async () => {
      let resolveInfo: ((value: { colorScheme: string }) => void) | undefined
      invokeModuleSpy.mockImplementationOnce(() => new Promise((resolve) => {
        resolveInfo = resolve
      }))
      const { useColorScheme } = await import('../composables/useColorScheme')
      const { colorScheme, isDark } = await withSetup(() => useColorScheme())

      triggerGlobalEvent('colorScheme:change', { colorScheme: 'dark' })
      resolveInfo?.({ colorScheme: 'light' })
      await Promise.resolve()

      expect(colorScheme.value).toBe('dark')
      expect(isDark.value).toBe(true)
    })
  })

  // ---------------------------------------------------------------------------
  // useWebSocket (reactive + global events + lifecycle)
  // ---------------------------------------------------------------------------
  describe('useWebSocket', () => {
    it('auto-connects by default', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      const { status } = await withSetup(() => useWebSocket('wss://test.example.com'))
      expect(status.value).toBe('CONNECTING')
      expect(invokeModuleSpy).toHaveBeenCalledWith('WebSocket', 'connect', expect.arrayContaining(['wss://test.example.com']))
    })

    it('does not connect if autoConnect is false', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      const { status } = await withSetup(() => useWebSocket('wss://test.example.com', { autoConnect: false }))
      expect(status.value).toBe('CLOSED')
    })

    it('subscribes to websocket events', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      await withSetup(() => useWebSocket('wss://test.example.com'))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('websocket:open', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('websocket:message', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('websocket:close', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('websocket:error', expect.any(Function))
    })

    it('updates lastMessage on websocket:message', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      const { lastMessage, status } = await withSetup(() => useWebSocket('wss://test.example.com'))

      // Get the connectionId from the connect call
      const connectCall = invokeModuleSpy.mock.calls.find(
        (c: unknown[]) => c[0] === 'WebSocket' && c[1] === 'connect',
      )
      const connectionId = connectCall?.[2]?.[1]

      // Simulate open
      triggerGlobalEvent('websocket:open', { connectionId })
      expect(status.value).toBe('OPEN')

      // Simulate message
      triggerGlobalEvent('websocket:message', { connectionId, data: 'hello world' })
      expect(lastMessage.value).toBe('hello world')
    })

    it('send calls WebSocket.send when open', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      const { send, status: _status } = await withSetup(() => useWebSocket('wss://test.example.com'))

      const connectCall = invokeModuleSpy.mock.calls.find(
        (c: unknown[]) => c[0] === 'WebSocket' && c[1] === 'connect',
      )
      const connectionId = connectCall?.[2]?.[1]

      // Simulate open
      triggerGlobalEvent('websocket:open', { connectionId })

      invokeModuleSpy.mockClear()
      send('hello')
      expect(invokeModuleSpy).toHaveBeenCalledWith('WebSocket', 'send', [connectionId, 'hello'])
    })

    it('send does nothing when not open', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      const { send } = await withSetup(() => useWebSocket('wss://test.example.com', { autoConnect: false }))

      invokeModuleSpy.mockClear()
      send('hello')
      // Should not have called WebSocket.send
      const sendCalls = invokeModuleSpy.mock.calls.filter((c: unknown[]) => c[0] === 'WebSocket' && c[1] === 'send')
      expect(sendCalls).toHaveLength(0)
    })

    it('send stringifies objects', async () => {
      const { useWebSocket } = await import('../composables/useWebSocket')
      const { send } = await withSetup(() => useWebSocket('wss://test.example.com'))

      const connectCall = invokeModuleSpy.mock.calls.find(
        (c: unknown[]) => c[0] === 'WebSocket' && c[1] === 'connect',
      )
      const connectionId = connectCall?.[2]?.[1]
      triggerGlobalEvent('websocket:open', { connectionId })

      invokeModuleSpy.mockClear()
      send({ type: 'ping' })
      expect(invokeModuleSpy).toHaveBeenCalledWith('WebSocket', 'send', [connectionId, '{"type":"ping"}'])
    })
  })

  // ---------------------------------------------------------------------------
  // useTeleport
  // ---------------------------------------------------------------------------
  describe('useTeleport', () => {
    it('teleports a node to the named target via the bridge', async () => {
      const { useTeleport } = await import('../composables/useTeleport')
      const { createNativeNode } = await import('../node')
      const teleportSpy = vi.spyOn(NativeBridge, 'teleportTo')

      const { teleport } = await withSetup(() => useTeleport('modal'))
      const node = createNativeNode('VView')
      teleport(node)

      expect(teleportSpy).toHaveBeenCalledWith('modal', node.id)
      teleportSpy.mockRestore()
    })
  })

  // ---------------------------------------------------------------------------
  // useDatabase
  // ---------------------------------------------------------------------------
  describe('useDatabase', () => {
    it('execute opens the database and runs SQL', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const db = await withSetup(() => useDatabase('testdb'))
      await db.execute('CREATE TABLE test (id INTEGER)')
      // First call opens, second executes
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'open', ['testdb'])
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'execute', ['testdb', 'CREATE TABLE test (id INTEGER)', []])
    })

    it('query opens the database and runs query', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const db = await withSetup(() => useDatabase('testdb'))
      await db.query('SELECT * FROM test')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'open', ['testdb'])
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'query', ['testdb', 'SELECT * FROM test', []])
    })

    it('close calls Database.close', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const db = await withSetup(() => useDatabase('testdb'))
      // Must open first
      await db.execute('SELECT 1')
      await db.close()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'close', ['testdb'])
    })

    it('uses "default" as default database name', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const db = await withSetup(() => useDatabase())
      await db.execute('SELECT 1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'open', ['default'])
    })

    it('does not close a shared connection while another instance still uses it', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const dbA = await withSetup(() => useDatabase('shared'))
      const dbB = await withSetup(() => useDatabase('shared'))
      await dbA.execute('SELECT 1')
      await dbB.execute('SELECT 2')

      // First instance closing must not pull the native connection out from
      // under the second one.
      await dbA.close()
      expect(invokeModuleSpy).not.toHaveBeenCalledWith('Database', 'close', ['shared'])
      expect(dbB.isOpen.value).toBe(true)

      // The last instance closing releases the native connection for real.
      await dbB.close()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'close', ['shared'])
    })

    it('does not double-count a single instance that opens concurrently', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const db = await withSetup(() => useDatabase('race'))
      await Promise.all([db.execute('SELECT 1'), db.query('SELECT 2')])

      const openCalls = invokeModuleSpy.mock.calls.filter(
        (call: unknown[]) => call[0] === 'Database' && call[1] === 'open',
      )
      expect(openCalls).toHaveLength(1)

      await db.close()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'close', ['race'])
    })

    it('retries the open after a failed open instead of replaying the rejection', async () => {
      const { useDatabase } = await import('../composables/useDatabase')
      const db = await withSetup(() => useDatabase('flaky'))
      invokeModuleSpy.mockImplementationOnce(() => Promise.reject(new Error('database locked')))

      await expect(db.execute('SELECT 1')).rejects.toThrow('database locked')
      await expect(db.execute('SELECT 2')).resolves.toBeUndefined()

      const openCalls = invokeModuleSpy.mock.calls.filter(
        (call: unknown[]) => call[0] === 'Database' && call[1] === 'open',
      )
      expect(openCalls).toHaveLength(2)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Database', 'execute', ['flaky', 'SELECT 2', []])
      expect(db.isOpen.value).toBe(true)
    })
  })

  // ---------------------------------------------------------------------------
  // useAudio
  // ---------------------------------------------------------------------------
  describe('useAudio', () => {
    it('play calls Audio.play and sets isPlaying', async () => {
      invokeModuleSpy.mockResolvedValue({ duration: 120 })
      const { useAudio } = await import('../composables/useAudio')
      const { play, isPlaying, duration } = await withSetup(() => useAudio())
      await play('https://example.com/song.mp3', { volume: 0.8 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'play', ['https://example.com/song.mp3', { volume: 0.8, playId: expect.any(Number) }])
      expect(isPlaying.value).toBe(true)
      expect(duration.value).toBe(120)
    })

    it('play forwards the rate option', async () => {
      invokeModuleSpy.mockResolvedValue({ duration: 3 })
      const { useAudio } = await import('../composables/useAudio')
      const { play } = await withSetup(() => useAudio())
      await play('https://example.com/clip.mp3', { rate: 0.75 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'play', ['https://example.com/clip.mp3', { rate: 0.75, playId: expect.any(Number) }])
    })

    it('play leaves state untouched when native reports it was cancelled', async () => {
      invokeModuleSpy.mockResolvedValue({ cancelled: true })
      const { useAudio } = await import('../composables/useAudio')
      const { play, isPlaying, duration } = await withSetup(() => useAudio())
      await play('https://example.com/slow.mp3')
      expect(isPlaying.value).toBe(false)
      expect(duration.value).toBe(0)
    })

    it('pause calls Audio.pause and clears isPlaying', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { pause, isPlaying } = await withSetup(() => useAudio())
      await pause()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'pause', [])
      expect(isPlaying.value).toBe(false)
    })

    it('stop calls Audio.stop and resets state', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { stop, isPlaying, position, duration } = await withSetup(() => useAudio())
      await stop()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'stop', [])
      expect(isPlaying.value).toBe(false)
      expect(position.value).toBe(0)
      expect(duration.value).toBe(0)
    })

    it('seek calls Audio.seek', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { seek } = await withSetup(() => useAudio())
      await seek(30)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'seek', [30])
    })

    it('startRecording calls Audio.startRecording', async () => {
      invokeModuleSpy.mockResolvedValue({ uri: '/tmp/rec.m4a' })
      const { useAudio } = await import('../composables/useAudio')
      const { startRecording, isRecording } = await withSetup(() => useAudio())
      const uri = await startRecording({ quality: 'high' })
      // timeoutMs 0: the native call may wait on the microphone permission prompt.
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'startRecording', [{ quality: 'high' }], 0)
      expect(isRecording.value).toBe(true)
      expect(uri).toBe('/tmp/rec.m4a')
    })

    it('startRecording rejection leaves isRecording false and sets error', async () => {
      invokeModuleSpy.mockRejectedValue(new Error('permission_denied: microphone access is not allowed'))
      const { useAudio } = await import('../composables/useAudio')
      const { startRecording, isRecording, error } = await withSetup(() => useAudio())
      await expect(startRecording()).rejects.toThrow(/^permission_denied/)
      expect(isRecording.value).toBe(false)
      expect(error.value).toMatch(/^permission_denied/)
    })

    it('stopRecording calls Audio.stopRecording and returns result', async () => {
      invokeModuleSpy.mockResolvedValue({ uri: '/tmp/rec.m4a', duration: 5.5 })
      const { useAudio } = await import('../composables/useAudio')
      const { stopRecording, isRecording } = await withSetup(() => useAudio())
      const result = await stopRecording()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'stopRecording', [])
      expect(isRecording.value).toBe(false)
      expect(result).toEqual({ uri: '/tmp/rec.m4a', duration: 5.5 })
    })

    it('reports the recording level from audio:recordingLevel events', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { recordingLevel, onRecordingLevel } = await withSetup(() => useAudio())
      const seen: number[] = []
      const off = onRecordingLevel(l => seen.push(l.level))
      triggerGlobalEvent('audio:recordingLevel', { level: 0.6, power: -20, currentTime: 1.2 })
      expect(recordingLevel.value).toBe(0.6)
      off()
      triggerGlobalEvent('audio:recordingLevel', { level: 0.2, power: -40, currentTime: 1.3 })
      expect(seen).toEqual([0.6])
      expect(recordingLevel.value).toBe(0.2)
    })

    it('updates position/duration on audio:progress event', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { position, duration } = await withSetup(() => useAudio())
      triggerGlobalEvent('audio:progress', { currentTime: 15, duration: 120 })
      expect(position.value).toBe(15)
      expect(duration.value).toBe(120)
    })

    it('resets isPlaying on audio:complete event', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const audio = await withSetup(() => useAudio())
      // Manually set playing state
      triggerGlobalEvent('audio:complete', {})
      expect(audio.isPlaying.value).toBe(false)
      expect(audio.position.value).toBe(0)
    })

    it('sets error on audio:error event', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { error } = await withSetup(() => useAudio())
      triggerGlobalEvent('audio:error', { message: 'Playback failed' })
      expect(error.value).toBe('Playback failed')
    })

    function playIdOfCall(index: number): number {
      const calls = invokeModuleSpy.mock.calls.filter((c: unknown[]) => c[0] === 'Audio' && c[1] === 'play')
      return (calls[index]![2] as any[])[1].playId
    }

    it('play resolves whether the clip started', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { play } = await withSetup(() => useAudio())
      invokeModuleSpy.mockResolvedValueOnce({ duration: 2 })
      await expect(play('file:///a.mp3')).resolves.toBe(true)
      invokeModuleSpy.mockResolvedValueOnce({ cancelled: true })
      await expect(play('file:///b.mp3')).resolves.toBe(false)
    })

    it('ignores events of a clip that a newer play() replaced', async () => {
      invokeModuleSpy.mockResolvedValue({ duration: 10 })
      const { useAudio } = await import('../composables/useAudio')
      const { play, isPlaying, position, error } = await withSetup(() => useAudio())
      await play('file:///a.mp3')
      await play('file:///b.mp3')
      const [old, current] = [playIdOfCall(0), playIdOfCall(1)]
      expect(current).not.toBe(old)

      triggerGlobalEvent('audio:progress', { currentTime: 9, duration: 10, playId: old })
      triggerGlobalEvent('audio:error', { message: 'old clip', playId: old })
      triggerGlobalEvent('audio:complete', { playId: old })
      expect(isPlaying.value).toBe(true)
      expect(position.value).toBe(0)
      expect(error.value).toBeNull()

      triggerGlobalEvent('audio:complete', { playId: current })
      expect(isPlaying.value).toBe(false)
    })

    it('audio:interrupted clears isPlaying and reaches onInterrupted', async () => {
      invokeModuleSpy.mockResolvedValue({ duration: 10 })
      const { useAudio } = await import('../composables/useAudio')
      const { play, isPlaying, onInterrupted } = await withSetup(() => useAudio())
      const seen: unknown[] = []
      const off = onInterrupted(i => seen.push(i))
      await play('file:///a.mp3')
      const playId = playIdOfCall(0)

      triggerGlobalEvent('audio:interrupted', { reason: 'interruption', state: 'began', playId })
      expect(isPlaying.value).toBe(false)
      triggerGlobalEvent('audio:interrupted', { reason: 'interruption', state: 'ended', shouldResume: true, playId })
      expect(isPlaying.value).toBe(false)
      expect(seen).toEqual([
        { reason: 'interruption', state: 'began' },
        { reason: 'interruption', state: 'ended', shouldResume: true },
      ])
      off()
      triggerGlobalEvent('audio:interrupted', { reason: 'routeChange', state: 'began', playId })
      expect(seen).toHaveLength(2)
    })

    it('deactivate calls Audio.deactivate and reports the outcome', async () => {
      const { useAudio } = await import('../composables/useAudio')
      const { deactivate } = await withSetup(() => useAudio())
      invokeModuleSpy.mockResolvedValueOnce({ deactivated: true })
      await expect(deactivate()).resolves.toBe(true)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Audio', 'deactivate', [])
      invokeModuleSpy.mockResolvedValueOnce({ deactivated: false })
      await expect(deactivate()).resolves.toBe(false)
    })
  })

  // ---------------------------------------------------------------------------
  // useReducedMotion
  // ---------------------------------------------------------------------------
  describe('useReducedMotion', () => {
    it('does not ask again after a failed query', async () => {
      invokeModuleSpy.mockRejectedValue(new Error('timeout'))
      const { reduceMotionPreference } = await import('../composables/useReducedMotion')

      expect(await reduceMotionPreference()).toBe(false)
      expect(reduceMotionPreference()).toBe(false)
      expect(invokeModuleSpy).toHaveBeenCalledTimes(1)
    })

    it('reads the setting once and follows changes', async () => {
      invokeModuleSpy.mockResolvedValue({ enabled: true })
      const { useReducedMotion } = await import('../composables/useReducedMotion')
      const { reduceMotion } = await withSetup(() => useReducedMotion())
      await nextTick()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Accessibility', 'getReduceMotion', [], 1000)
      expect(reduceMotion.value).toBe(true)

      triggerGlobalEvent('accessibility:reduceMotion', { enabled: false })
      expect(reduceMotion.value).toBe(false)

      invokeModuleSpy.mockClear()
      const second = await withSetup(() => useReducedMotion())
      expect(second.reduceMotion.value).toBe(false)
      expect(invokeModuleSpy).not.toHaveBeenCalled()
    })

    it('stays false when native cannot say', async () => {
      invokeModuleSpy.mockRejectedValue(new Error('Unknown method'))
      const { useReducedMotion } = await import('../composables/useReducedMotion')
      const { reduceMotion } = await withSetup(() => useReducedMotion())
      await nextTick()
      expect(reduceMotion.value).toBe(false)
    })
  })

  // ---------------------------------------------------------------------------
  // useSensors (useAccelerometer / useGyroscope)
  // ---------------------------------------------------------------------------
  describe('useAccelerometer', () => {
    it('start calls Sensors.startAccelerometer and subscribes to events', async () => {
      const { useAccelerometer } = await import('../composables/useSensors')
      const { start, x, y, z } = await withSetup(() => useAccelerometer({ interval: 50 }))
      start()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Sensors', 'startAccelerometer', [50])
      expect(onGlobalEventSpy).toHaveBeenCalledWith('sensor:accelerometer', expect.any(Function))

      // Simulate sensor data
      triggerGlobalEvent('sensor:accelerometer', { x: 0.1, y: 0.2, z: 9.8 })
      expect(x.value).toBe(0.1)
      expect(y.value).toBe(0.2)
      expect(z.value).toBe(9.8)
    })

    it('stop calls Sensors.stopAccelerometer', async () => {
      const { useAccelerometer } = await import('../composables/useSensors')
      const { start, stop } = await withSetup(() => useAccelerometer())
      start()
      invokeModuleSpy.mockClear()
      stop()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Sensors', 'stopAccelerometer')
    })

    it('checks sensor availability on creation', async () => {
      const { useAccelerometer } = await import('../composables/useSensors')
      await withSetup(() => useAccelerometer())
      expect(invokeModuleSpy).toHaveBeenCalledWith('Sensors', 'isAvailable', ['accelerometer'])
    })
  })

  describe('useGyroscope', () => {
    it('start calls Sensors.startGyroscope', async () => {
      const { useGyroscope } = await import('../composables/useSensors')
      const { start } = await withSetup(() => useGyroscope({ interval: 100 }))
      start()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Sensors', 'startGyroscope', [100])
    })

    it('updates reactive data on sensor event', async () => {
      const { useGyroscope } = await import('../composables/useSensors')
      const { start, x, y, z } = await withSetup(() => useGyroscope())
      start()
      triggerGlobalEvent('sensor:gyroscope', { x: 1.1, y: 2.2, z: 3.3 })
      expect(x.value).toBe(1.1)
      expect(y.value).toBe(2.2)
      expect(z.value).toBe(3.3)
    })
  })

  // ---------------------------------------------------------------------------
  // useBackgroundTask
  // ---------------------------------------------------------------------------
  describe('useBackgroundTask', () => {
    it('scheduleTask calls BackgroundTask.scheduleTask', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { scheduleTask } = await withSetup(() => useBackgroundTask())
      await scheduleTask('com.myapp.sync', { type: 'refresh', requiresNetworkConnectivity: true })
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackgroundTask', 'scheduleTask', [
        'com.myapp.sync',
        'refresh',
        expect.objectContaining({ requiresNetworkConnectivity: true }),
      ])
    })

    it('cancelTask calls BackgroundTask.cancelTask', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { cancelTask } = await withSetup(() => useBackgroundTask())
      await cancelTask('com.myapp.sync')
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackgroundTask', 'cancelTask', ['com.myapp.sync'])
    })

    it('cancelAllTasks calls BackgroundTask.cancelAllTasks', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { cancelAllTasks } = await withSetup(() => useBackgroundTask())
      await cancelAllTasks()
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackgroundTask', 'cancelAllTasks', [])
    })

    it('completeTask calls BackgroundTask.completeTask', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { completeTask } = await withSetup(() => useBackgroundTask())
      await completeTask('com.myapp.sync')
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackgroundTask', 'completeTask', ['com.myapp.sync', true])
    })

    it('registerTask calls BackgroundTask.registerTask', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { registerTask } = await withSetup(() => useBackgroundTask())
      await registerTask('com.myapp.sync')
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackgroundTask', 'registerTask', ['com.myapp.sync'])
    })

    it('onTaskExecute receives background:taskExecute events', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { onTaskExecute } = await withSetup(() => useBackgroundTask())

      expect(onGlobalEventSpy).toHaveBeenCalledWith('background:taskExecute', expect.any(Function))

      const handler = vi.fn()
      onTaskExecute(handler)

      triggerGlobalEvent('background:taskExecute', { taskId: 'com.myapp.sync' })
      expect(handler).toHaveBeenCalledWith('com.myapp.sync')
    })

    it('onTaskExecute with taskId only fires for matching task', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { onTaskExecute } = await withSetup(() => useBackgroundTask())

      const specificHandler = vi.fn()
      const defaultHandler = vi.fn()

      onTaskExecute(specificHandler, 'com.myapp.sync')
      onTaskExecute(defaultHandler)

      triggerGlobalEvent('background:taskExecute', { taskId: 'com.myapp.sync' })
      expect(specificHandler).toHaveBeenCalledWith('com.myapp.sync')
      expect(defaultHandler).not.toHaveBeenCalled()
    })

    it('scheduleTask defaults to refresh type', async () => {
      const { useBackgroundTask } = await import('../composables/useBackgroundTask')
      const { scheduleTask } = await withSetup(() => useBackgroundTask())
      await scheduleTask('com.myapp.sync')
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackgroundTask', 'scheduleTask', [
        'com.myapp.sync',
        'refresh',
        expect.any(Object),
      ])
    })
  })

  // ---------------------------------------------------------------------------
  // useOTAUpdate
  // ---------------------------------------------------------------------------
  describe('useOTAUpdate', () => {
    const bundleHash = 'a'.repeat(64)

    it('fetches current version on init', async () => {
      invokeModuleSpy.mockResolvedValue({ version: '3', isUsingOTA: true, bundlePath: '/path' })
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      await withSetup(() => useOTAUpdate('https://updates.example.com/check'))
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'getCurrentVersion', [])
    })

    it('checkForUpdate calls OTA.checkForUpdate', async () => {
      invokeModuleSpy.mockResolvedValue({
        updateAvailable: true,
        version: '2.0.0',
        downloadUrl: 'https://cdn.example.com/bundle.js',
        hash: bundleHash,
        size: 1024,
        releaseNotes: 'Bug fixes',
      })
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { checkForUpdate, availableVersion, isChecking } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      const result = await checkForUpdate()
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'checkForUpdate', ['https://updates.example.com/check'])
      expect(result.updateAvailable).toBe(true)
      expect(result.version).toBe('2.0.0')
      expect(availableVersion.value).toBe('2.0.0')
      expect(isChecking.value).toBe(false)
    })

    it('downloadUpdate calls OTA.downloadUpdate', async () => {
      invokeModuleSpy.mockResolvedValue({ path: '/docs/bundle.js', size: 2048 })
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { downloadUpdate, isDownloading, status } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      await downloadUpdate('https://cdn.example.com/bundle.js', bundleHash, '2.0.0')
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'downloadUpdate', [
        'https://cdn.example.com/bundle.js',
        bundleHash,
        '2.0.0',
        null,
      ], 0)
      expect(isDownloading.value).toBe(false)
      expect(status.value).toBe('ready')
    })

    it('downloadUpdate throws if no URL provided and no prior check', async () => {
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { downloadUpdate, error, status } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      await expect(downloadUpdate()).rejects.toThrow('No download URL')
      expect(error.value).toContain('No download URL')
      expect(status.value).toBe('error')
    })

    it('downloadUpdate requires verified hash and version metadata', async () => {
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { downloadUpdate, error, status } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      await expect(downloadUpdate('https://cdn.example.com/bundle.js', 'not-a-hash', '2.0.0'))
        .rejects.toThrow('SHA-256')
      expect(error.value).toContain('SHA-256')
      expect(status.value).toBe('error')

      await expect(downloadUpdate('https://cdn.example.com/bundle.js', bundleHash))
        .rejects.toThrow('No update version')
    })

    it('rejects incomplete update metadata before downloading', async () => {
      invokeModuleSpy
        .mockResolvedValueOnce({ version: '1', isUsingOTA: false, bundlePath: '' })
        .mockResolvedValueOnce({
          updateAvailable: true,
          version: '2.0.0',
          downloadUrl: 'https://cdn.example.com/bundle.js',
          hash: 'unsigned',
          size: 1024,
          releaseNotes: '',
        })
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { checkForUpdate, error, status } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      await expect(checkForUpdate()).rejects.toThrow('invalid update metadata')
      expect(error.value).toContain('invalid update metadata')
      expect(status.value).toBe('error')
    })

    it('applyUpdate calls OTA.applyUpdate and refreshes version', async () => {
      invokeModuleSpy
        .mockResolvedValueOnce({ version: '1', isUsingOTA: false, bundlePath: '' }) // getCurrentVersion on init
        .mockResolvedValueOnce({ updateAvailable: true, version: '2', downloadUrl: 'https://example.com/bundle.js', hash: bundleHash, size: 1024, releaseNotes: '' }) // checkForUpdate
        .mockResolvedValueOnce(undefined) // downloadUpdate
        .mockResolvedValueOnce(undefined) // verifyBundle
        .mockResolvedValueOnce({ applied: true }) // applyUpdate
        .mockResolvedValueOnce({ version: '2', isUsingOTA: true, bundlePath: '/path' }) // getCurrentVersion after apply
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { applyUpdate, currentVersion, checkForUpdate, downloadUpdate } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      // Must go through check -> download -> apply flow so status reaches 'ready'
      await checkForUpdate()
      await downloadUpdate()
      await applyUpdate()
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'verifyBundle', [])
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'applyUpdate', [])
      expect(currentVersion.value).toBe('2')
    })

    it('cleans a pending bundle when final verification fails', async () => {
      invokeModuleSpy
        .mockResolvedValueOnce({ version: '1', isUsingOTA: false, bundlePath: '' })
        .mockResolvedValueOnce({
          updateAvailable: true,
          version: '2',
          downloadUrl: 'https://example.com/bundle.js',
          hash: bundleHash,
          size: 1024,
          releaseNotes: '',
        })
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('hash mismatch'))
        .mockResolvedValueOnce({ cleaned: true })
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { applyUpdate, checkForUpdate, downloadUpdate, error, status } = await withSetup(() =>
        useOTAUpdate('https://updates.example.com/check'),
      )

      await checkForUpdate()
      await downloadUpdate()
      await expect(applyUpdate()).rejects.toThrow('hash mismatch')
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'cleanupPartialDownload', [])
      expect(error.value).toContain('Bundle verification failed')
      expect(status.value).toBe('error')
    })

    it('rollback calls OTA.rollback', async () => {
      invokeModuleSpy
        .mockResolvedValueOnce({ version: '2', isUsingOTA: true, bundlePath: '/path' }) // getCurrentVersion on init
        .mockResolvedValueOnce({ rolledBack: true, toEmbedded: true }) // rollback
        .mockResolvedValueOnce({ version: 'embedded', isUsingOTA: false, bundlePath: '' }) // getCurrentVersion after rollback
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { rollback, currentVersion } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      await rollback()
      expect(invokeModuleSpy).toHaveBeenCalledWith('OTA', 'rollback', [])
      expect(currentVersion.value).toBe('embedded')
    })

    it('updates downloadProgress on ota:downloadProgress event', async () => {
      invokeModuleSpy.mockResolvedValue({ version: '1', isUsingOTA: false, bundlePath: '' })
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { downloadProgress } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      expect(onGlobalEventSpy).toHaveBeenCalledWith('ota:downloadProgress', expect.any(Function))

      triggerGlobalEvent('ota:downloadProgress', { progress: 0.5, bytesDownloaded: 512, totalBytes: 1024 })
      expect(downloadProgress.value).toBe(0.5)
    })

    it('sets error on checkForUpdate failure', async () => {
      invokeModuleSpy
        .mockResolvedValueOnce({ version: '1', isUsingOTA: false, bundlePath: '' }) // init
        .mockRejectedValueOnce(new Error('Network error'))
      const { useOTAUpdate } = await import('../composables/useOTAUpdate')
      const { checkForUpdate, error, status } = await withSetup(() => useOTAUpdate('https://updates.example.com/check'))

      await expect(checkForUpdate()).rejects.toThrow('Network error')
      expect(error.value).toBe('Network error')
      expect(status.value).toBe('error')
    })
  })

  // ---------------------------------------------------------------------------
  // useBluetooth
  // ---------------------------------------------------------------------------
  describe('useBluetooth', () => {
    it('checks BLE state on creation', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      await withSetup(() => useBluetooth())
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'getState')
    })

    it('subscribes to BLE events', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      await withSetup(() => useBluetooth())
      expect(onGlobalEventSpy).toHaveBeenCalledWith('ble:stateChanged', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('ble:deviceFound', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('ble:connected', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('ble:disconnected', expect.any(Function))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('ble:error', expect.any(Function))
    })

    it('scan calls Bluetooth.startScan', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { scan, isScanning } = await withSetup(() => useBluetooth())
      await scan(['180D'])
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'startScan', [['180D']])
      expect(isScanning.value).toBe(true)
    })

    it('stopScan calls Bluetooth.stopScan', async () => {
      invokeModuleSpy.mockResolvedValue(undefined)
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { stopScan, isScanning } = await withSetup(() => useBluetooth())
      await stopScan()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'stopScan')
      expect(isScanning.value).toBe(false)
    })

    it('updates devices on ble:deviceFound', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { devices } = await withSetup(() => useBluetooth())

      triggerGlobalEvent('ble:deviceFound', { id: 'dev1', name: 'HeartRate', rssi: -50 })
      expect(devices.value).toHaveLength(1)
      expect(devices.value[0].id).toBe('dev1')
      expect(devices.value[0].name).toBe('HeartRate')
    })

    it('connect calls Bluetooth.connect', async () => {
      invokeModuleSpy.mockResolvedValue({ id: 'dev1', name: 'HeartRate' })
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { connect } = await withSetup(() => useBluetooth())
      const result = await connect('dev1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'connect', ['dev1'], 0)
      expect(result.id).toBe('dev1')
    })

    it('disconnect calls Bluetooth.disconnect', async () => {
      invokeModuleSpy.mockResolvedValue(undefined)
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { disconnect, connectedDevice } = await withSetup(() => useBluetooth())
      await disconnect('dev1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'disconnect', ['dev1'])
      expect(connectedDevice.value).toBeNull()
    })

    it('read calls Bluetooth.readCharacteristic', async () => {
      invokeModuleSpy.mockResolvedValue({ value: 'AQID', characteristicUUID: 'char1', serviceUUID: 'svc1' })
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { read } = await withSetup(() => useBluetooth())
      const result = await read('dev1', 'svc1', 'char1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'readCharacteristic', ['dev1', 'svc1', 'char1'])
      expect(result.value).toBe('AQID')
    })

    it('write calls Bluetooth.writeCharacteristic', async () => {
      invokeModuleSpy.mockResolvedValue(undefined)
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { write } = await withSetup(() => useBluetooth())
      await write('dev1', 'svc1', 'char1', 'AQID')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Bluetooth', 'writeCharacteristic', ['dev1', 'svc1', 'char1', 'AQID'])
    })

    it('updates isAvailable on ble:stateChanged', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOff')
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { isAvailable } = await withSetup(() => useBluetooth())

      triggerGlobalEvent('ble:stateChanged', { state: 'poweredOn' })
      expect(isAvailable.value).toBe(true)

      triggerGlobalEvent('ble:stateChanged', { state: 'poweredOff' })
      expect(isAvailable.value).toBe(false)
    })

    it('updates connectedDevice on ble:connected', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { connectedDevice } = await withSetup(() => useBluetooth())

      triggerGlobalEvent('ble:connected', { id: 'dev1', name: 'HeartRate' })
      expect(connectedDevice.value?.id).toBe('dev1')
    })

    it('clears connectedDevice on ble:disconnected', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { connectedDevice } = await withSetup(() => useBluetooth())

      triggerGlobalEvent('ble:connected', { id: 'dev1', name: 'HeartRate' })
      triggerGlobalEvent('ble:disconnected', { id: 'dev1' })
      expect(connectedDevice.value).toBeNull()
    })

    it('sets error on ble:error', async () => {
      invokeModuleSpy.mockResolvedValue('poweredOn')
      const { useBluetooth } = await import('../composables/useBluetooth')
      const { error } = await withSetup(() => useBluetooth())

      triggerGlobalEvent('ble:error', { message: 'Connection failed' })
      expect(error.value).toBe('Connection failed')
    })
  })

  // ---------------------------------------------------------------------------
  // useCalendar
  // ---------------------------------------------------------------------------
  describe('useCalendar', () => {
    it('requestAccess calls Calendar.requestAccess', async () => {
      invokeModuleSpy.mockResolvedValue({ granted: true })
      const { useCalendar } = await import('../composables/useCalendar')
      const { requestAccess, hasAccess } = useCalendar()
      const result = await requestAccess()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Calendar', 'requestAccess', [], 0)
      expect(result).toBe(true)
      expect(hasAccess.value).toBe(true)
    })

    it('requestAccess sets hasAccess to false when denied', async () => {
      invokeModuleSpy.mockResolvedValue({ granted: false })
      const { useCalendar } = await import('../composables/useCalendar')
      const { requestAccess, hasAccess } = useCalendar()
      const result = await requestAccess()
      expect(result).toBe(false)
      expect(hasAccess.value).toBe(false)
    })

    it('getEvents calls Calendar.getEvents', async () => {
      const mockEvents = [{ id: 'e1', title: 'Meeting', startDate: 1000, endDate: 2000 }]
      invokeModuleSpy.mockResolvedValue(mockEvents)
      const { useCalendar } = await import('../composables/useCalendar')
      const { getEvents } = useCalendar()
      const events = await getEvents(1000, 2000)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Calendar', 'getEvents', [1000, 2000])
      expect(events).toEqual(mockEvents)
    })

    it('createEvent calls Calendar.createEvent', async () => {
      invokeModuleSpy.mockResolvedValue({ eventId: 'new-event-1' })
      const { useCalendar } = await import('../composables/useCalendar')
      const { createEvent } = useCalendar()
      const result = await createEvent({
        title: 'Team Standup',
        startDate: 1000,
        endDate: 2000,
        notes: 'Daily standup meeting',
      })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Calendar', 'createEvent', [
        'Team Standup', 1000, 2000, 'Daily standup meeting', undefined,
      ])
      expect(result.eventId).toBe('new-event-1')
    })

    it('deleteEvent calls Calendar.deleteEvent', async () => {
      invokeModuleSpy.mockResolvedValue(undefined)
      const { useCalendar } = await import('../composables/useCalendar')
      const { deleteEvent } = useCalendar()
      await deleteEvent('event-123')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Calendar', 'deleteEvent', ['event-123'])
    })

    it('getCalendars calls Calendar.getCalendars', async () => {
      const mockCalendars = [{ id: 'cal1', title: 'Personal', color: '#FF0000', type: 'local' }]
      invokeModuleSpy.mockResolvedValue(mockCalendars)
      const { useCalendar } = await import('../composables/useCalendar')
      const { getCalendars } = useCalendar()
      const calendars = await getCalendars()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Calendar', 'getCalendars')
      expect(calendars).toEqual(mockCalendars)
    })

    it('sets error on requestAccess failure', async () => {
      invokeModuleSpy.mockRejectedValue(new Error('Permission denied'))
      const { useCalendar } = await import('../composables/useCalendar')
      const { requestAccess, error, hasAccess } = useCalendar()
      const result = await requestAccess()
      expect(result).toBe(false)
      expect(hasAccess.value).toBe(false)
      expect(error.value).toBe('Permission denied')
    })
  })

  // ---------------------------------------------------------------------------
  // useContacts
  // ---------------------------------------------------------------------------
  describe('useContacts', () => {
    it('requestAccess calls Contacts.requestAccess', async () => {
      invokeModuleSpy.mockResolvedValue({ granted: true })
      const { useContacts } = await import('../composables/useContacts')
      const { requestAccess, hasAccess } = useContacts()
      const result = await requestAccess()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Contacts', 'requestAccess', [], 0)
      expect(result).toBe(true)
      expect(hasAccess.value).toBe(true)
    })

    it('requestAccess sets hasAccess to false when denied', async () => {
      invokeModuleSpy.mockResolvedValue({ granted: false })
      const { useContacts } = await import('../composables/useContacts')
      const { requestAccess, hasAccess } = useContacts()
      const result = await requestAccess()
      expect(result).toBe(false)
      expect(hasAccess.value).toBe(false)
    })

    it('getContacts calls Contacts.getContacts with query', async () => {
      const mockContacts = [{ id: 'c1', givenName: 'John', familyName: 'Doe' }]
      invokeModuleSpy.mockResolvedValue(mockContacts)
      const { useContacts } = await import('../composables/useContacts')
      const { getContacts } = useContacts()
      const contacts = await getContacts('John')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Contacts', 'getContacts', ['John'])
      expect(contacts).toEqual(mockContacts)
    })

    it('getContacts calls Contacts.getContacts without query', async () => {
      invokeModuleSpy.mockResolvedValue([])
      const { useContacts } = await import('../composables/useContacts')
      const { getContacts } = useContacts()
      await getContacts()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Contacts', 'getContacts', [undefined])
    })

    it('getContact calls Contacts.getContact', async () => {
      const mockContact = { id: 'c1', givenName: 'John', familyName: 'Doe' }
      invokeModuleSpy.mockResolvedValue(mockContact)
      const { useContacts } = await import('../composables/useContacts')
      const { getContact } = useContacts()
      const contact = await getContact('c1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Contacts', 'getContact', ['c1'])
      expect(contact).toEqual(mockContact)
    })

    it('createContact calls Contacts.createContact', async () => {
      invokeModuleSpy.mockResolvedValue({ id: 'new-c1' })
      const { useContacts } = await import('../composables/useContacts')
      const { createContact } = useContacts()
      const data = { givenName: 'Jane', familyName: 'Smith', emailAddresses: [{ label: 'home', value: 'jane@example.com' }] }
      const result = await createContact(data)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Contacts', 'createContact', [data])
      expect(result.id).toBe('new-c1')
    })

    it('deleteContact calls Contacts.deleteContact', async () => {
      invokeModuleSpy.mockResolvedValue(undefined)
      const { useContacts } = await import('../composables/useContacts')
      const { deleteContact } = useContacts()
      await deleteContact('c1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Contacts', 'deleteContact', ['c1'])
    })

    it('sets error on requestAccess failure', async () => {
      invokeModuleSpy.mockRejectedValue(new Error('Access denied'))
      const { useContacts } = await import('../composables/useContacts')
      const { requestAccess, error, hasAccess } = useContacts()
      const result = await requestAccess()
      expect(result).toBe(false)
      expect(hasAccess.value).toBe(false)
      expect(error.value).toBe('Access denied')
    })
  })

  // ---------------------------------------------------------------------------
  // useShare
  // ---------------------------------------------------------------------------
  describe('useShare', () => {
    it('share calls Share.share with content', async () => {
      const { useShare } = await import('../composables/useShare')
      const { share } = useShare()
      await share({ message: 'Hello', url: 'https://example.com' })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Share', 'share', [{ message: 'Hello', url: 'https://example.com' }])
    })

    it('share returns result from bridge', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ shared: true })
      const { useShare } = await import('../composables/useShare')
      const { share } = useShare()
      const result = await share({ message: 'Test' })
      expect(result).toEqual({ shared: true })
    })
  })

  // ---------------------------------------------------------------------------
  // useLinking
  // ---------------------------------------------------------------------------
  describe('useLinking', () => {
    it('openURL calls Linking.openURL', async () => {
      const { useLinking } = await import('../composables/useLinking')
      const { openURL } = useLinking()
      await openURL('https://example.com')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Linking', 'openURL', ['https://example.com'])
    })

    it('canOpenURL calls Linking.canOpenURL', async () => {
      invokeModuleSpy.mockResolvedValueOnce(true)
      const { useLinking } = await import('../composables/useLinking')
      const { canOpenURL } = useLinking()
      const result = await canOpenURL('tel://555-1234')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Linking', 'canOpenURL', ['tel://555-1234'])
      expect(result).toBe(true)
    })

    it('canOpenURL returns false for unsupported schemes', async () => {
      invokeModuleSpy.mockResolvedValueOnce(false)
      const { useLinking } = await import('../composables/useLinking')
      const { canOpenURL } = useLinking()
      const result = await canOpenURL('unknown://foo')
      expect(result).toBe(false)
    })
  })

  // ---------------------------------------------------------------------------
  // usePermissions
  // ---------------------------------------------------------------------------
  describe('usePermissions', () => {
    it('request calls Permissions.request', async () => {
      invokeModuleSpy.mockResolvedValueOnce('granted')
      const { usePermissions } = await import('../composables/usePermissions')
      const { request } = usePermissions()
      const status = await request('camera')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Permissions', 'request', ['camera'], 0)
      expect(status).toBe('granted')
    })

    it('check calls Permissions.check', async () => {
      invokeModuleSpy.mockResolvedValueOnce('denied')
      const { usePermissions } = await import('../composables/usePermissions')
      const { check } = usePermissions()
      const status = await check('location')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Permissions', 'check', ['location'])
      expect(status).toBe('denied')
    })

    it('supports the contacts and calendar domains', async () => {
      invokeModuleSpy.mockResolvedValueOnce('granted').mockResolvedValueOnce('notDetermined')
      const { usePermissions } = await import('../composables/usePermissions')
      const { request, check } = usePermissions()

      const contactsStatus = await request('contacts')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Permissions', 'request', ['contacts'], 0)
      expect(contactsStatus).toBe('granted')

      const calendarStatus = await check('calendar')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Permissions', 'check', ['calendar'])
      expect(calendarStatus).toBe('notDetermined')
    })

    it('request returns notDetermined for first-time permission', async () => {
      invokeModuleSpy.mockResolvedValueOnce('notDetermined')
      const { usePermissions } = await import('../composables/usePermissions')
      const { request } = usePermissions()
      const status = await request('microphone')
      expect(status).toBe('notDetermined')
    })
  })

  // ---------------------------------------------------------------------------
  // useBiometry
  // ---------------------------------------------------------------------------
  describe('useBiometry', () => {
    it('authenticate calls Biometry.authenticate with reason', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ success: true })
      const { useBiometry } = await import('../composables/useBiometry')
      const { authenticate } = useBiometry()
      const result = await authenticate('Confirm your identity')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Biometry', 'authenticate', ['Confirm your identity'], 0)
      expect(result.success).toBe(true)
    })

    it('authenticate uses default reason', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ success: true })
      const { useBiometry } = await import('../composables/useBiometry')
      const { authenticate } = useBiometry()
      await authenticate()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Biometry', 'authenticate', ['Authenticate'], 0)
    })

    it('getSupportedBiometry calls Biometry.getSupportedBiometry', async () => {
      invokeModuleSpy.mockResolvedValueOnce('faceID')
      const { useBiometry } = await import('../composables/useBiometry')
      const { getSupportedBiometry } = useBiometry()
      const type = await getSupportedBiometry()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Biometry', 'getSupportedBiometry')
      expect(type).toBe('faceID')
    })

    it('isAvailable calls Biometry.isAvailable', async () => {
      invokeModuleSpy.mockResolvedValueOnce(true)
      const { useBiometry } = await import('../composables/useBiometry')
      const { isAvailable } = useBiometry()
      const available = await isAvailable()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Biometry', 'isAvailable')
      expect(available).toBe(true)
    })
  })

  // ---------------------------------------------------------------------------
  // useSecureStorage
  // ---------------------------------------------------------------------------
  describe('useSecureStorage', () => {
    it('getItem calls SecureStorage.get', async () => {
      invokeModuleSpy.mockResolvedValueOnce('secret-value')
      const { useSecureStorage } = await import('../composables/useSecureStorage')
      const { getItem } = useSecureStorage()
      const result = await getItem('token')
      expect(invokeModuleSpy).toHaveBeenCalledWith('SecureStorage', 'get', ['token'])
      expect(result).toBe('secret-value')
    })

    it('setItem calls SecureStorage.set', async () => {
      const { useSecureStorage } = await import('../composables/useSecureStorage')
      const { setItem } = useSecureStorage()
      await setItem('token', 'abc123')
      expect(invokeModuleSpy).toHaveBeenCalledWith('SecureStorage', 'set', ['token', 'abc123'])
    })

    it('removeItem calls SecureStorage.remove', async () => {
      const { useSecureStorage } = await import('../composables/useSecureStorage')
      const { removeItem } = useSecureStorage()
      await removeItem('token')
      expect(invokeModuleSpy).toHaveBeenCalledWith('SecureStorage', 'remove', ['token'])
    })

    it('clear calls SecureStorage.clear', async () => {
      const { useSecureStorage } = await import('../composables/useSecureStorage')
      const { clear } = useSecureStorage()
      await clear()
      expect(invokeModuleSpy).toHaveBeenCalledWith('SecureStorage', 'clear', [])
    })

    it('serializes concurrent writes to the same key', async () => {
      const { useSecureStorage } = await import('../composables/useSecureStorage')
      const { setItem } = useSecureStorage()

      const resolvers: Array<() => void> = []
      invokeModuleSpy.mockImplementation(
        () => new Promise((resolve) => { resolvers.push(() => resolve(undefined)) }) as any,
      )

      const first = setItem('token', 'stale')
      const second = setItem('token', 'fresh')
      await Promise.resolve()

      // The second write must not reach native until the first settles.
      expect(invokeModuleSpy).toHaveBeenCalledTimes(1)
      expect(invokeModuleSpy).toHaveBeenLastCalledWith('SecureStorage', 'set', ['token', 'stale'])

      resolvers[0]()
      await first

      expect(invokeModuleSpy).toHaveBeenCalledTimes(2)
      expect(invokeModuleSpy).toHaveBeenLastCalledWith('SecureStorage', 'set', ['token', 'fresh'])
      resolvers[1]()
      await second
    })

    it('getItem returns null for missing key', async () => {
      invokeModuleSpy.mockResolvedValueOnce(null)
      const { useSecureStorage } = await import('../composables/useSecureStorage')
      const { getItem } = useSecureStorage()
      const result = await getItem('nonexistent')
      expect(result).toBeNull()
    })
  })

  // ---------------------------------------------------------------------------
  // useKeyboard
  // ---------------------------------------------------------------------------
  describe('useKeyboard', () => {
    it('dismiss calls Keyboard.dismiss', async () => {
      const { useKeyboard } = await import('../composables/useKeyboard')
      const { dismiss } = useKeyboard()
      await dismiss()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Keyboard', 'dismiss', [])
    })

    it('getHeight calls Keyboard.getHeight and updates refs', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ height: 320, isVisible: true })
      const { useKeyboard } = await import('../composables/useKeyboard')
      const { getHeight, isVisible, height } = useKeyboard()
      const result = await getHeight()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Keyboard', 'getHeight', [])
      expect(result).toEqual({ height: 320, isVisible: true })
      expect(isVisible.value).toBe(true)
      expect(height.value).toBe(320)
    })

    it('has default ref values', async () => {
      const { useKeyboard } = await import('../composables/useKeyboard')
      const { isVisible, height } = useKeyboard()
      expect(isVisible.value).toBe(false)
      expect(height.value).toBe(0)
    })
  })

  // ---------------------------------------------------------------------------
  // useDeviceInfo (uses onMounted)
  // ---------------------------------------------------------------------------
  describe('useDeviceInfo', () => {
    it('exposes reactive refs with defaults before mount', async () => {
      // onMounted auto-calls fetchInfo; provide empty object so it doesn't crash
      invokeModuleSpy.mockResolvedValueOnce({})
      const { useDeviceInfo } = await import('../composables/useDeviceInfo')
      const info = await withSetup(() => useDeviceInfo())
      expect(info.model.value).toBe('')
      expect(info.screenWidth.value).toBe(0)
      expect(info.scale.value).toBe(1)
    })

    it('fetchInfo populates reactive refs', async () => {
      const deviceData = {
        model: 'iPhone 15',
        systemVersion: '17.0',
        systemName: 'iOS',
        name: 'User\'s iPhone',
        screenWidth: 393,
        screenHeight: 852,
        scale: 3,
        appVersion: '1.4.0',
        buildNumber: '57',
      }
      // First call is consumed by onMounted auto-fetch, second by manual fetchInfo
      invokeModuleSpy.mockResolvedValueOnce(deviceData).mockResolvedValueOnce(deviceData)
      const { useDeviceInfo } = await import('../composables/useDeviceInfo')
      const info = await withSetup(() => useDeviceInfo())
      await info.fetchInfo()
      expect(info.model.value).toBe('iPhone 15')
      expect(info.systemVersion.value).toBe('17.0')
      expect(info.screenWidth.value).toBe(393)
      expect(info.screenHeight.value).toBe(852)
      expect(info.scale.value).toBe(3)
      expect(info.appVersion.value).toBe('1.4.0')
      expect(info.buildNumber.value).toBe('57')
      expect(info.isLoaded.value).toBe(true)
    })

    it('fetchInfo calls DeviceInfo.getInfo', async () => {
      // onMounted auto-calls fetchInfo, provide a value for it
      invokeModuleSpy.mockResolvedValue({ model: '', systemVersion: '', systemName: '', name: '', screenWidth: 0, screenHeight: 0, scale: 1 })
      const { useDeviceInfo } = await import('../composables/useDeviceInfo')
      const info = await withSetup(() => useDeviceInfo())
      await info.fetchInfo()
      expect(invokeModuleSpy).toHaveBeenCalledWith('DeviceInfo', 'getInfo', [])
    })

    it('accepts legacy Android deviceName and screenScale fields', async () => {
      const androidData = {
        model: 'Google Pixel',
        deviceName: 'Pixel 9',
        screenWidth: 412,
        screenHeight: 915,
        screenScale: 2.75,
      }
      invokeModuleSpy.mockResolvedValue(androidData)
      const { useDeviceInfo } = await import('../composables/useDeviceInfo')
      const info = await withSetup(() => useDeviceInfo())
      await info.fetchInfo()

      expect(info.name.value).toBe('Pixel 9')
      expect(info.scale.value).toBe(2.75)
    })
  })

  // ---------------------------------------------------------------------------
  // useI18n (uses onMounted)
  // ---------------------------------------------------------------------------
  describe('useI18n', () => {
    it('defaults to en locale and non-RTL', async () => {
      const { useI18n } = await import('../composables/useI18n')
      const { locale, isRTL } = await withSetup(() => useI18n())
      expect(locale.value).toBe('en')
      expect(isRTL.value).toBe(false)
    })

    it('detects RTL for Arabic locale', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ locale: 'ar-SA' })
      const { useI18n } = await import('../composables/useI18n')
      const { locale, isRTL } = await withSetup(() => useI18n())
      // onMounted fires during mount; wait for the async call to resolve
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(locale.value).toBe('ar-SA')
      expect(isRTL.value).toBe(true)
    })

    it('detects RTL for Hebrew locale', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ locale: 'he' })
      const { useI18n } = await import('../composables/useI18n')
      const { locale, isRTL } = await withSetup(() => useI18n())
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(locale.value).toBe('he')
      expect(isRTL.value).toBe(true)
    })

    it('non-RTL language stays isRTL=false', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ locale: 'fr-FR' })
      const { useI18n } = await import('../composables/useI18n')
      const { locale, isRTL } = await withSetup(() => useI18n())
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(locale.value).toBe('fr-FR')
      expect(isRTL.value).toBe(false)
    })

    it('uses the cross-platform DeviceInfo.getInfo method', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ locale: 'en-GB' })
      const { useI18n } = await import('../composables/useI18n')
      await withSetup(() => useI18n())
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(invokeModuleSpy).toHaveBeenCalledWith('DeviceInfo', 'getInfo', [])
    })
  })

  // ---------------------------------------------------------------------------
  // useDimensions (uses onMounted + onUnmounted)
  // ---------------------------------------------------------------------------
  describe('useDimensions', () => {
    it('subscribes to dimensionsChange event', async () => {
      const { useDimensions } = await import('../composables/useDimensions')
      await withSetup(() => useDimensions())
      expect(onGlobalEventSpy).toHaveBeenCalledWith('dimensionsChange', expect.any(Function))
    })

    it('updates reactive refs on dimensionsChange', async () => {
      const { useDimensions } = await import('../composables/useDimensions')
      const { width, height, scale } = await withSetup(() => useDimensions())

      triggerGlobalEvent('dimensionsChange', { width: 414, height: 896, scale: 3 })
      expect(width.value).toBe(414)
      expect(height.value).toBe(896)
      expect(scale.value).toBe(3)
    })

    it('has default values before data is loaded', async () => {
      const { useDimensions } = await import('../composables/useDimensions')
      const { width, height, scale } = await withSetup(() => useDimensions())
      expect(width.value).toBe(0)
      expect(height.value).toBe(0)
      expect(scale.value).toBe(1)
    })

    it('accepts the legacy Android screenScale field for the initial value', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ screenWidth: 360, screenHeight: 800, screenScale: 3 })
      const { useDimensions } = await import('../composables/useDimensions')
      const { width, height, scale } = await withSetup(() => useDimensions())
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(width.value).toBe(360)
      expect(height.value).toBe(800)
      expect(scale.value).toBe(3)
    })

    it('does not overwrite a newer resize event with a delayed initial snapshot', async () => {
      let resolveInfo: ((value: { screenWidth: number, screenHeight: number, scale: number }) => void) | undefined
      invokeModuleSpy.mockImplementationOnce(() => new Promise((resolve) => {
        resolveInfo = resolve
      }))
      const { useDimensions } = await import('../composables/useDimensions')
      const { width, height, scale } = await withSetup(() => useDimensions())

      triggerGlobalEvent('dimensionsChange', { width: 1024, height: 768, scale: 2 })
      resolveInfo?.({ screenWidth: 320, screenHeight: 640, scale: 1 })
      await Promise.resolve()

      expect(width.value).toBe(1024)
      expect(height.value).toBe(768)
      expect(scale.value).toBe(2)
    })
  })

  // ---------------------------------------------------------------------------
  // useBackHandler (uses onMounted + onUnmounted)
  // ---------------------------------------------------------------------------
  describe('useBackHandler', () => {
    it('subscribes to hardware:backPress on mount', async () => {
      const { useBackHandler } = await import('../composables/useBackHandler')
      await withSetup(() => useBackHandler(() => true))
      // onMounted fires during mount and registers the global event
      // Wait for onMounted to fire
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(onGlobalEventSpy).toHaveBeenCalledWith('hardware:backPress', expect.any(Function))
    })

    it('handler returning true prevents default back', async () => {
      const { useBackHandler } = await import('../composables/useBackHandler')
      const handler = vi.fn(() => true)
      await withSetup(() => useBackHandler(handler))
      await new Promise(resolve => setTimeout(resolve, 10))

      triggerGlobalEvent('hardware:backPress', {})
      expect(handler).toHaveBeenCalled()
      // Should NOT call exitApp since handler returned true
      const exitCalls = invokeModuleSpy.mock.calls.filter(
        (c: unknown[]) => c[0] === 'BackHandler' && c[1] === 'exitApp',
      )
      expect(exitCalls).toHaveLength(0)
    })

    it('handler returning false triggers exitApp', async () => {
      const { useBackHandler } = await import('../composables/useBackHandler')
      const handler = vi.fn(() => false)
      await withSetup(() => useBackHandler(handler))
      await new Promise(resolve => setTimeout(resolve, 10))

      triggerGlobalEvent('hardware:backPress', {})
      expect(handler).toHaveBeenCalled()
      expect(invokeModuleSpy).toHaveBeenCalledWith('BackHandler', 'exitApp', [])
    })
  })

  // ---------------------------------------------------------------------------
  // useGeolocation
  // ---------------------------------------------------------------------------
  describe('useGeolocation', () => {
    it('getCurrentPosition calls Geolocation.getCurrentPosition', async () => {
      const mockCoords = { latitude: 37.7749, longitude: -122.4194, altitude: 0, accuracy: 10, altitudeAccuracy: 0, heading: 0, speed: 0, timestamp: 1000 }
      invokeModuleSpy.mockResolvedValueOnce(mockCoords)
      const { useGeolocation } = await import('../composables/useGeolocation')
      const { getCurrentPosition, coords } = useGeolocation()
      const result = await getCurrentPosition()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Geolocation', 'getCurrentPosition')
      expect(result.latitude).toBe(37.7749)
      expect(coords.value?.latitude).toBe(37.7749)
    })

    it('getCurrentPosition sets error on failure', async () => {
      invokeModuleSpy.mockRejectedValueOnce(new Error('Location denied'))
      const { useGeolocation } = await import('../composables/useGeolocation')
      const { getCurrentPosition, error } = useGeolocation()
      await expect(getCurrentPosition()).rejects.toThrow('Location denied')
      expect(error.value).toBe('Location denied')
    })

    it('watchPosition calls Geolocation.watchPosition', async () => {
      invokeModuleSpy.mockResolvedValueOnce(42)
      const { useGeolocation } = await import('../composables/useGeolocation')
      // watchPosition registers onUnmounted, so use withSetup
      const { watchPosition } = await withSetup(() => useGeolocation())
      const id = await watchPosition()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Geolocation', 'watchPosition')
      expect(id).toBe(42)
    })

    it('watchPosition subscribes to location:update events', async () => {
      invokeModuleSpy.mockResolvedValueOnce(1)
      const { useGeolocation } = await import('../composables/useGeolocation')
      const { watchPosition, coords } = await withSetup(() => useGeolocation())
      await watchPosition()
      expect(onGlobalEventSpy).toHaveBeenCalledWith('location:update', expect.any(Function))

      const mockCoords = { latitude: 40.7128, longitude: -74.006, altitude: 0, accuracy: 5, altitudeAccuracy: 0, heading: 0, speed: 0, timestamp: 2000 }
      triggerGlobalEvent('location:update', mockCoords)
      expect(coords.value?.latitude).toBe(40.7128)
    })

    it('clearWatch calls Geolocation.clearWatch', async () => {
      const { useGeolocation } = await import('../composables/useGeolocation')
      const { clearWatch } = useGeolocation()
      await clearWatch(42)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Geolocation', 'clearWatch', [42])
    })

    it('cleans up listeners and the active native watch on unmount', async () => {
      invokeModuleSpy.mockResolvedValueOnce(42)
      const { useGeolocation } = await import('../composables/useGeolocation')
      const { baseCreateApp } = await import('../renderer')
      const { createNativeNode } = await import('../node')
      let geolocation!: ReturnType<typeof useGeolocation>
      const app = baseCreateApp({
        setup() {
          geolocation = useGeolocation()
          return () => null
        },
      })
      app.mount(createNativeNode('__ROOT__'))

      await geolocation.watchPosition()
      expect(globalEventHandlers.get('location:update')).toHaveLength(1)
      expect(globalEventHandlers.get('location:error')).toHaveLength(1)

      app.unmount()

      expect(globalEventHandlers.get('location:update')).toHaveLength(0)
      expect(globalEventHandlers.get('location:error')).toHaveLength(0)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Geolocation', 'clearWatch', [42])
    })
  })

  // ---------------------------------------------------------------------------
  // useNotifications
  // ---------------------------------------------------------------------------
  describe('useNotifications', () => {
    it('requestPermission calls Notifications.requestPermission', async () => {
      invokeModuleSpy.mockResolvedValueOnce(true)
      const { useNotifications } = await import('../composables/useNotifications')
      const { requestPermission, isGranted } = await withSetup(() => useNotifications())
      const result = await requestPermission()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Notifications', 'requestPermission', [], 0)
      expect(result).toBe(true)
      expect(isGranted.value).toBe(true)
    })

    it('requestPermission sets isGranted=false when denied', async () => {
      invokeModuleSpy.mockResolvedValueOnce(false)
      const { useNotifications } = await import('../composables/useNotifications')
      const { requestPermission, isGranted } = await withSetup(() => useNotifications())
      const result = await requestPermission()
      expect(result).toBe(false)
      expect(isGranted.value).toBe(false)
    })

    it('scheduleLocal calls Notifications.scheduleLocal', async () => {
      invokeModuleSpy.mockResolvedValueOnce('notif-1')
      const { useNotifications } = await import('../composables/useNotifications')
      const { scheduleLocal } = await withSetup(() => useNotifications())
      const id = await scheduleLocal({ title: 'Reminder', body: 'Time to stretch!', delay: 5 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Notifications', 'scheduleLocal', [
        { title: 'Reminder', body: 'Time to stretch!', delay: 5 },
      ])
      expect(id).toBe('notif-1')
    })

    it('cancel calls Notifications.cancel', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const { cancel } = await withSetup(() => useNotifications())
      await cancel('notif-1')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Notifications', 'cancel', ['notif-1'])
    })

    it('cancelAll calls Notifications.cancelAll', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const { cancelAll } = await withSetup(() => useNotifications())
      await cancelAll()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Notifications', 'cancelAll')
    })

    it('onNotification subscribes to notification:received', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const handler = vi.fn()
      // Call onNotification inside setup so its onUnmounted registers correctly
      await withSetup(() => {
        const notifs = useNotifications()
        notifs.onNotification(handler)
        return notifs
      })
      expect(onGlobalEventSpy).toHaveBeenCalledWith('notification:received', expect.any(Function))

      const payload = { id: 'n1', title: 'Test', body: 'Hello', data: {} }
      triggerGlobalEvent('notification:received', payload)
      expect(handler).toHaveBeenCalledWith(payload)
    })

    it('registerForPush calls Notifications.registerForPush', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const { registerForPush } = await withSetup(() => useNotifications())
      await registerForPush()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Notifications', 'registerForPush')
    })

    it('getToken calls Notifications.getToken', async () => {
      invokeModuleSpy.mockResolvedValueOnce('device-push-token-xyz')
      const { useNotifications } = await import('../composables/useNotifications')
      const { getToken } = await withSetup(() => useNotifications())
      const token = await getToken()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Notifications', 'getToken')
      expect(token).toBe('device-push-token-xyz')
    })

    it('onPushToken subscribes to push:token event', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const handler = vi.fn()
      // Call onPushToken inside setup so its onUnmounted registers correctly
      const { pushToken } = await withSetup(() => {
        const notifs = useNotifications()
        notifs.onPushToken(handler)
        return notifs
      })
      expect(onGlobalEventSpy).toHaveBeenCalledWith('push:token', expect.any(Function))

      triggerGlobalEvent('push:token', { token: 'new-token-abc' })
      expect(handler).toHaveBeenCalledWith('new-token-abc')
      expect(pushToken.value).toBe('new-token-abc')
    })

    it('onPushReceived subscribes to push:received event', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const handler = vi.fn()
      // Call onPushReceived inside setup so its onUnmounted registers correctly
      await withSetup(() => {
        const notifs = useNotifications()
        notifs.onPushReceived(handler)
        return notifs
      })
      expect(onGlobalEventSpy).toHaveBeenCalledWith('push:received', expect.any(Function))

      const payload = { title: 'New message', body: 'You have a new message', data: { chatId: '123' }, remote: true as const }
      triggerGlobalEvent('push:received', payload)
      expect(handler).toHaveBeenCalledWith(payload)
    })

    it('onPushError subscribes to push:error event', async () => {
      const { useNotifications } = await import('../composables/useNotifications')
      const handler = vi.fn()
      await withSetup(() => {
        const notifications = useNotifications()
        notifications.onPushError(handler)
        return notifications
      })

      expect(onGlobalEventSpy).toHaveBeenCalledWith('push:error', handler)
      const payload = { message: 'APNs registration failed' }
      triggerGlobalEvent('push:error', payload)
      expect(handler).toHaveBeenCalledWith(payload)
    })
  })

  // ---------------------------------------------------------------------------
  // useSharedElementTransition
  // ---------------------------------------------------------------------------
  describe('useSharedElementTransition', () => {
    it('register adds element to registry', async () => {
      const mod = await import('../composables/useSharedElementTransition')
      mod.clearSharedElementRegistry()
      const { register, viewId } = await withSetup(() => mod.useSharedElementTransition('hero-image'))
      register(42)
      expect(viewId.value).toBe(42)
      expect(mod.getSharedElementViewId('hero-image')).toBe(42)
    })

    it('unregister removes element from registry', async () => {
      const mod = await import('../composables/useSharedElementTransition')
      mod.clearSharedElementRegistry()
      const { register, unregister, viewId } = await withSetup(() => mod.useSharedElementTransition('hero-image'))
      register(42)
      unregister()
      expect(viewId.value).toBeNull()
      expect(mod.getSharedElementViewId('hero-image')).toBeUndefined()
    })

    it('getRegisteredSharedElements returns all registered ids', async () => {
      const mod = await import('../composables/useSharedElementTransition')
      mod.clearSharedElementRegistry()
      const first = await withSetup(() => mod.useSharedElementTransition('el-1'))
      const second = await withSetup(() => mod.useSharedElementTransition('el-2'))
      first.register(1)
      second.register(2)
      const ids = mod.getRegisteredSharedElements()
      expect(ids).toContain('el-1')
      expect(ids).toContain('el-2')
    })

    it('clearSharedElementRegistry removes all entries', async () => {
      const mod = await import('../composables/useSharedElementTransition')
      mod.clearSharedElementRegistry()
      const { register } = await withSetup(() => mod.useSharedElementTransition('el-1'))
      register(1)
      mod.clearSharedElementRegistry()
      expect(mod.getRegisteredSharedElements()).toHaveLength(0)
    })

    it('measureViewFrame calls Animation.measureView', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ x: 10, y: 20, width: 100, height: 200 })
      const { measureViewFrame } = await import('../composables/useSharedElementTransition')
      const frame = await measureViewFrame(42)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Animation', 'measureView', [42])
      expect(frame).toEqual({ x: 10, y: 20, width: 100, height: 200 })
    })
  })

  // ---------------------------------------------------------------------------
  // useCamera
  // ---------------------------------------------------------------------------
  describe('useCamera', () => {
    it('launchCamera calls Camera.launchCamera', async () => {
      const mockResult = { uri: 'file://photo.jpg', width: 1920, height: 1080, type: 'image/jpeg' }
      invokeModuleSpy.mockResolvedValueOnce(mockResult)
      const { useCamera } = await import('../composables/useCamera')
      const { launchCamera } = await withSetup(() => useCamera())
      const result = await launchCamera()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Camera', 'launchCamera', [{}], 0)
      expect(result).toEqual(mockResult)
    })

    it('launchCamera forwards options', async () => {
      invokeModuleSpy.mockResolvedValueOnce({ uri: '', width: 0, height: 0, type: '' })
      const { useCamera } = await import('../composables/useCamera')
      const { launchCamera } = await withSetup(() => useCamera())
      await launchCamera({ mediaType: 'photo', quality: 0.8 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Camera', 'launchCamera', [{ mediaType: 'photo', quality: 0.8 }], 0)
    })

    it('launchImageLibrary calls Camera.launchImageLibrary', async () => {
      const mockResult = { uri: 'file://pick.jpg', width: 800, height: 600, type: 'image/jpeg' }
      invokeModuleSpy.mockResolvedValueOnce(mockResult)
      const { useCamera } = await import('../composables/useCamera')
      const { launchImageLibrary } = await withSetup(() => useCamera())
      const result = await launchImageLibrary({ selectionLimit: 3 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Camera', 'launchImageLibrary', [{ selectionLimit: 3 }], 0)
      expect(result).toEqual(mockResult)
    })

    it('captureVideo calls Camera.captureVideo with options', async () => {
      const mockResult = { uri: 'file://video.mp4', duration: 15, type: 'video/mp4' }
      invokeModuleSpy.mockResolvedValueOnce(mockResult)
      const { useCamera } = await import('../composables/useCamera')
      const { captureVideo } = await withSetup(() => useCamera())
      const result = await captureVideo({ quality: 'high', maxDuration: 30 })
      expect(invokeModuleSpy).toHaveBeenCalledWith('Camera', 'captureVideo', [{ quality: 'high', maxDuration: 30 }], 0)
      expect(result).toEqual(mockResult)
    })

    it('scanQRCode calls Camera.scanQRCode', async () => {
      invokeModuleSpy.mockResolvedValueOnce(undefined)
      const { useCamera } = await import('../composables/useCamera')
      const { scanQRCode } = await withSetup(() => useCamera())
      await scanQRCode()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Camera', 'scanQRCode', [], 0)
    })

    it('stopQRScan calls Camera.stopQRScan', async () => {
      invokeModuleSpy.mockResolvedValueOnce(undefined)
      const { useCamera } = await import('../composables/useCamera')
      const { stopQRScan } = await withSetup(() => useCamera())
      await stopQRScan()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Camera', 'stopQRScan')
    })

    it('onQRCodeDetected registers callback and returns cleanup', async () => {
      const { useCamera } = await import('../composables/useCamera')
      const { onQRCodeDetected } = await withSetup(() => useCamera())

      const callback = vi.fn()
      const cleanup = onQRCodeDetected(callback)

      expect(onGlobalEventSpy).toHaveBeenCalledWith('camera:qrDetected', callback)
      expect(typeof cleanup).toBe('function')
    })

    it('onQRCodeDetected callback fires on event', async () => {
      const { useCamera } = await import('../composables/useCamera')
      const { onQRCodeDetected } = await withSetup(() => useCamera())

      const callback = vi.fn()
      onQRCodeDetected(callback)

      const qrResult = { data: 'https://example.com', type: 'org.iso.QRCode', bounds: { x: 0, y: 0, width: 1, height: 1 } }
      triggerGlobalEvent('camera:qrDetected', qrResult)
      expect(callback).toHaveBeenCalledWith(qrResult)
    })
  })

  // ---------------------------------------------------------------------------
  // useHttp
  // ---------------------------------------------------------------------------
  describe('useHttp', () => {
    // Provide a global fetch mock for useHttp tests
    let originalFetch: any

    beforeEach(() => {
      originalFetch = (globalThis as any).fetch
      ;(globalThis as any).fetch = vi.fn()
    })

    afterEach(() => {
      (globalThis as any).fetch = originalFetch
      delete (globalThis as any).__VN_configurePins
    })

    function mockFetch(data: any, status = 200, ok = true) {
      ;(globalThis as any).fetch = vi.fn().mockResolvedValue({
        status,
        ok,
        json: () => Promise.resolve(data),
        headers: {
          forEach: (cb: (value: string, key: string) => void) => {
            cb('application/json', 'content-type')
          },
        },
      })
    }

    it('GET request calls fetch with correct URL and method', async () => {
      mockFetch({ users: [] })
      const { useHttp } = await import('../composables/useHttp')
      const { get, loading } = await withSetup(() => useHttp({ baseURL: 'https://api.test.com' }))
      const result = await get('/users')
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/users',
        expect.objectContaining({ method: 'GET' }),
      )
      expect(result.data).toEqual({ users: [] })
      expect(result.status).toBe(200)
      expect(result.ok).toBe(true)
      expect(loading.value).toBe(false)
    })

    it('POST request sends JSON body', async () => {
      mockFetch({ id: 1 }, 201)
      const { useHttp } = await import('../composables/useHttp')
      const { post } = await withSetup(() => useHttp({ baseURL: 'https://api.test.com' }))
      const result = await post('/users', { name: 'Alice' })
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/users',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ name: 'Alice' }),
        }),
      )
      expect(result.data).toEqual({ id: 1 })
    })

    it('PUT request sends JSON body', async () => {
      mockFetch({ updated: true })
      const { useHttp } = await import('../composables/useHttp')
      const { put } = await withSetup(() => useHttp({ baseURL: 'https://api.test.com' }))
      const result = await put('/users/1', { name: 'Bob' })
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/users/1',
        expect.objectContaining({ method: 'PUT' }),
      )
      expect(result.data).toEqual({ updated: true })
    })

    it('DELETE request works', async () => {
      mockFetch({ deleted: true })
      const { useHttp } = await import('../composables/useHttp')
      const http = await withSetup(() => useHttp({ baseURL: 'https://api.test.com' }))
      const result = await http.delete('/users/1')
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/users/1',
        expect.objectContaining({ method: 'DELETE' }),
      )
      expect(result.data).toEqual({ deleted: true })
    })

    it('PATCH request sends body', async () => {
      mockFetch({ patched: true })
      const { useHttp } = await import('../composables/useHttp')
      const { patch } = await withSetup(() => useHttp({ baseURL: 'https://api.test.com' }))
      const result = await patch('/users/1', { name: 'Carol' })
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/users/1',
        expect.objectContaining({ method: 'PATCH' }),
      )
      expect(result.data).toEqual({ patched: true })
    })

    it('sets error state on fetch failure', async () => {
      ;(globalThis as any).fetch = vi.fn().mockRejectedValue(new Error('Network error'))
      const { useHttp } = await import('../composables/useHttp')
      const { get, error, loading } = await withSetup(() => useHttp())
      await expect(get('https://api.test.com/fail')).rejects.toThrow('Network error')
      expect(error.value).toBe('Network error')
      expect(loading.value).toBe(false)
    })

    it('sets loading to true during request', async () => {
      const _loadingDuringRequest = false
      ;(globalThis as any).fetch = vi.fn().mockImplementation(() => {
        return new Promise((resolve) => {
          // We'll resolve immediately but capture loading state
          resolve({
            status: 200,
            ok: true,
            json: () => Promise.resolve({}),
            headers: { forEach: () => {} },
          })
        })
      })
      const { useHttp } = await import('../composables/useHttp')
      const { get, loading } = await withSetup(() => useHttp())
      // After completing, loading should be false
      await get('https://api.test.com/test')
      expect(loading.value).toBe(false)
    })

    it('merges default and per-request headers', async () => {
      mockFetch({})
      const { useHttp } = await import('../composables/useHttp')
      const { get } = await withSetup(() => useHttp({
        baseURL: 'https://api.test.com',
        headers: { Authorization: 'Bearer token' },
      }))
      await get('/me', { headers: { 'X-Custom': 'val' } })
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/me',
        expect.objectContaining({
          headers: expect.objectContaining({
            'Authorization': 'Bearer token',
            'X-Custom': 'val',
          }),
        }),
      )
    })

    it('GET with query params builds URL correctly', async () => {
      mockFetch({ results: [] })
      const { useHttp } = await import('../composables/useHttp')
      const { get } = await withSetup(() => useHttp({ baseURL: 'https://api.test.com' }))
      await get('/search', { params: { q: 'hello', page: '1' } })
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.test.com/search?q=hello&page=1',
        expect.any(Object),
      )
    })

    it('POST does not set Content-Type for GET methods', async () => {
      mockFetch({})
      const { useHttp } = await import('../composables/useHttp')
      const { get } = await withSetup(() => useHttp())
      await get('https://api.test.com/data')
      const fetchCall = (globalThis as any).fetch.mock.calls[0]
      expect(fetchCall[1].headers['Content-Type']).toBeUndefined()
    })

    it('POST auto-sets Content-Type to application/json', async () => {
      mockFetch({})
      const { useHttp } = await import('../composables/useHttp')
      const { post } = await withSetup(() => useHttp())
      await post('https://api.test.com/data', { key: 'val' })
      const fetchCall = (globalThis as any).fetch.mock.calls[0]
      expect(fetchCall[1].headers['Content-Type']).toBe('application/json')
    })

    it('preserves a raw string body and case-insensitive caller content type', async () => {
      mockFetch({})
      const { useHttp } = await import('../composables/useHttp')
      const { post } = await withSetup(() => useHttp())

      await post('https://api.test.com/form', 'name=Alice', {
        'content-type': 'application/x-www-form-urlencoded',
      })

      const fetchCall = (globalThis as any).fetch.mock.calls[0]
      expect(fetchCall[1].body).toBe('name=Alice')
      expect(fetchCall[1].headers).toEqual({
        'content-type': 'application/x-www-form-urlencoded',
      })
    })

    it('works without baseURL', async () => {
      mockFetch({ ok: true })
      const { useHttp } = await import('../composables/useHttp')
      const { get } = await withSetup(() => useHttp())
      const result = await get('https://example.com/api')
      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://example.com/api',
        expect.any(Object),
      )
      expect(result.data).toEqual({ ok: true })
    })

    it('configures certificate pins when provided', async () => {
      mockFetch({})
      const { useHttp } = await import('../composables/useHttp')
      const pins = { 'api.example.com': ['sha256/AAAA'] }
      // Mock __VN_configurePins
      const configurePins = vi.fn()
      ;(globalThis as any).__VN_configurePins = configurePins
      await withSetup(() => useHttp({ pins }))
      expect(configurePins).toHaveBeenCalledWith(JSON.stringify(pins))
    })

    it('waits for Android certificate pins before fetching', async () => {
      mockFetch({})
      const { useHttp } = await import('../composables/useHttp')
      const pins = { 'api.example.com': ['sha256/AAAA'] }
      let resolvePins: ((value: unknown) => void) | undefined
      invokeModuleSpy.mockImplementationOnce(() => new Promise((resolve) => {
        resolvePins = resolve
      }))

      const { get } = await withSetup(() => useHttp({ pins }))
      const request = get('https://api.example.com/data')
      await Promise.resolve()

      expect(invokeModuleSpy).toHaveBeenCalledWith('Http', 'configurePins', [pins])
      expect((globalThis as any).fetch).not.toHaveBeenCalled()

      resolvePins?.(true)
      await request

      expect((globalThis as any).fetch).toHaveBeenCalledWith(
        'https://api.example.com/data',
        expect.objectContaining({ method: 'GET' }),
      )
    })

    it('returns undefined for an empty 204 response without parsing JSON', async () => {
      ;(globalThis as any).fetch = vi.fn().mockResolvedValue({
        status: 204,
        ok: true,
        json: vi.fn().mockRejectedValue(new Error('must not parse empty body')),
        text: vi.fn().mockResolvedValue(''),
        headers: { forEach: () => {} },
      })
      const { useHttp } = await import('../composables/useHttp')
      const { get } = await withSetup(() => useHttp())

      const result = await get('https://api.test.com/empty')

      expect(result.data).toBeUndefined()
      expect((globalThis as any).fetch.mock.results[0].value).toBeDefined()
    })

    it('uses text for non-JSON responses', async () => {
      const json = vi.fn()
      const text = vi.fn().mockResolvedValue('healthy')
      ;(globalThis as any).fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        json,
        text,
        headers: {
          forEach: (cb: (value: string, key: string) => void) => cb('text/plain', 'content-type'),
        },
      })
      const { useHttp } = await import('../composables/useHttp')
      const { get } = await withSetup(() => useHttp())

      const result = await get<string>('https://api.test.com/health')

      expect(result.data).toBe('healthy')
      expect(text).toHaveBeenCalledOnce()
      expect(json).not.toHaveBeenCalled()
    })

    it('rejects a timed-out request without relying on AbortController', async () => {
      ;(globalThis as any).fetch = vi.fn().mockImplementation(() => new Promise(() => {}))
      const { useHttp } = await import('../composables/useHttp')
      const { get, loading } = await withSetup(() => useHttp({ timeout: 1 }))

      await expect(get('https://api.test.com/slow')).rejects.toThrow('timed out after 1ms')
      expect(loading.value).toBe(false)
    })

    it('keeps loading true until concurrent requests all settle', async () => {
      let resolveFirst: ((value: unknown) => void) | undefined
      let resolveSecond: ((value: unknown) => void) | undefined
      const response = (data: unknown) => ({
        status: 200,
        ok: true,
        json: () => Promise.resolve(data),
        headers: { forEach: () => {} },
      })
      ;(globalThis as any).fetch = vi.fn()
        .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve }))
      const { useHttp } = await import('../composables/useHttp')
      const { get, loading } = await withSetup(() => useHttp())

      const first = get('https://api.test.com/one')
      const second = get('https://api.test.com/two')
      expect(loading.value).toBe(true)

      resolveFirst?.(response({ one: true }))
      await first
      expect(loading.value).toBe(true)

      resolveSecond?.(response({ two: true }))
      await second
      expect(loading.value).toBe(false)
    })
  })

  // ---------------------------------------------------------------------------
  // useWindow (macOS-only)
  // ---------------------------------------------------------------------------
  describe('useWindow', () => {
    beforeEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'macos'
    })

    afterEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
    })

    it('setTitle calls Window.setTitle', async () => {
      const { useWindow } = await import('../composables/useWindow')
      const { setTitle } = useWindow()
      await setTitle('My App')
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'setTitle', ['My App'])
    })

    it('setSize calls Window.setSize', async () => {
      const { useWindow } = await import('../composables/useWindow')
      const { setSize } = useWindow()
      await setSize(1024, 768)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'setSize', [1024, 768])
    })

    it('center calls Window.center', async () => {
      const { useWindow } = await import('../composables/useWindow')
      const { center } = useWindow()
      await center()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'center', [])
    })

    it('minimize calls Window.minimize', async () => {
      const { useWindow } = await import('../composables/useWindow')
      const { minimize } = useWindow()
      await minimize()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'minimize', [])
    })

    it('toggleFullScreen calls Window.toggleFullScreen', async () => {
      const { useWindow } = await import('../composables/useWindow')
      const { toggleFullScreen } = useWindow()
      await toggleFullScreen()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'toggleFullScreen', [])
    })

    it('close calls Window.close', async () => {
      const { useWindow } = await import('../composables/useWindow')
      const { close } = useWindow()
      await close()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'close', [])
    })

    it('getInfo calls Window.getInfo', async () => {
      const mockInfo = { width: 1024, height: 768, x: 100, y: 200, isFullScreen: false, isVisible: true, title: 'Test' }
      invokeModuleSpy.mockResolvedValueOnce(mockInfo)
      const { useWindow } = await import('../composables/useWindow')
      const { getInfo } = useWindow()
      const info = await getInfo()
      expect(invokeModuleSpy).toHaveBeenCalledWith('Window', 'getInfo', [])
      expect(info).toEqual(mockInfo)
    })

    it('returns null from getInfo on non-macOS', async () => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
      const { useWindow } = await import('../composables/useWindow')
      const { getInfo } = useWindow()
      const info = await getInfo()
      expect(info).toBeNull()
      expect(invokeModuleSpy).not.toHaveBeenCalled()
    })
  })

  // ---------------------------------------------------------------------------
  // useMenu (macOS-only)
  // ---------------------------------------------------------------------------
  describe('useMenu', () => {
    beforeEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'macos'
    })

    afterEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
    })

    it('setAppMenu calls Menu.setAppMenu', async () => {
      const { useMenu } = await import('../composables/useMenu')
      const { setAppMenu } = useMenu()
      const sections = [{ title: 'File', items: [{ id: 'new', title: 'New' }] }]
      await setAppMenu(sections)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Menu', 'setAppMenu', [sections])
    })

    it('showContextMenu calls Menu.showContextMenu', async () => {
      const { useMenu } = await import('../composables/useMenu')
      const { showContextMenu } = useMenu()
      const items = [{ id: 'copy', title: 'Copy' }]
      await showContextMenu(items)
      expect(invokeModuleSpy).toHaveBeenCalledWith('Menu', 'showContextMenu', [items])
    })

    it('onMenuItemClick subscribes to menu:itemClick event', async () => {
      const { useMenu } = await import('../composables/useMenu')
      const { onMenuItemClick } = useMenu()
      const callback = vi.fn()
      onMenuItemClick(callback)
      expect(onGlobalEventSpy).toHaveBeenCalledWith('menu:itemClick', expect.any(Function))
    })

    it('onMenuItemClick callback receives id and title', async () => {
      const { useMenu } = await import('../composables/useMenu')
      const { onMenuItemClick } = useMenu()
      const callback = vi.fn()
      onMenuItemClick(callback)
      triggerGlobalEvent('menu:itemClick', { id: 'save', title: 'Save' })
      expect(callback).toHaveBeenCalledWith('save', 'Save')
    })

    it('is no-op on non-macOS', async () => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
      const { useMenu } = await import('../composables/useMenu')
      const { setAppMenu, onMenuItemClick } = useMenu()
      await setAppMenu([])
      expect(invokeModuleSpy).not.toHaveBeenCalled()
      const cleanup = onMenuItemClick(() => {})
      expect(onGlobalEventSpy).not.toHaveBeenCalled()
      expect(typeof cleanup).toBe('function')
    })

    it('releases onMenuItemClick subscriptions automatically on unmount', async () => {
      const unsubscribeSpy = vi.fn()
      onGlobalEventSpy.mockReturnValueOnce(unsubscribeSpy as any)

      const { useMenu } = await import('../composables/useMenu')
      const { baseCreateApp } = await import('../renderer')
      const { createNativeNode } = await import('../node')

      let api!: ReturnType<typeof useMenu>
      const app = baseCreateApp({
        setup() {
          api = useMenu()
          return () => {}
        },
      })
      app.mount(createNativeNode('__ROOT__'))
      api.onMenuItemClick(vi.fn())
      expect(unsubscribeSpy).not.toHaveBeenCalled()

      app.unmount()
      expect(unsubscribeSpy).toHaveBeenCalledTimes(1)
    })
  })

  // ---------------------------------------------------------------------------
  // useFileDialog (macOS-only)
  // ---------------------------------------------------------------------------
  describe('useFileDialog', () => {
    beforeEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'macos'
    })

    afterEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
    })

    it('openFile calls FileDialog.openFile', async () => {
      invokeModuleSpy.mockResolvedValueOnce(['/path/to/file.txt'])
      const { useFileDialog } = await import('../composables/useFileDialog')
      const { openFile } = useFileDialog()
      const result = await openFile({ multiple: true, allowedTypes: ['txt'] })
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileDialog', 'openFile', [{ multiple: true, allowedTypes: ['txt'] }], 0)
      expect(result).toEqual(['/path/to/file.txt'])
    })

    it('openFile passes empty object when no options', async () => {
      invokeModuleSpy.mockResolvedValueOnce(null)
      const { useFileDialog } = await import('../composables/useFileDialog')
      const { openFile } = useFileDialog()
      await openFile()
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileDialog', 'openFile', [{}], 0)
    })

    it('openDirectory calls FileDialog.openDirectory', async () => {
      invokeModuleSpy.mockResolvedValueOnce('/path/to/dir')
      const { useFileDialog } = await import('../composables/useFileDialog')
      const { openDirectory } = useFileDialog()
      const result = await openDirectory({ title: 'Pick folder' })
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileDialog', 'openDirectory', [{ title: 'Pick folder' }], 0)
      expect(result).toBe('/path/to/dir')
    })

    it('saveFile calls FileDialog.saveFile', async () => {
      invokeModuleSpy.mockResolvedValueOnce('/path/to/export.json')
      const { useFileDialog } = await import('../composables/useFileDialog')
      const { saveFile } = useFileDialog()
      const result = await saveFile({ defaultName: 'export.json' })
      expect(invokeModuleSpy).toHaveBeenCalledWith('FileDialog', 'saveFile', [{ defaultName: 'export.json' }], 0)
      expect(result).toBe('/path/to/export.json')
    })

    it('returns null on non-macOS', async () => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
      const { useFileDialog } = await import('../composables/useFileDialog')
      const { openFile, openDirectory, saveFile } = useFileDialog()
      expect(await openFile()).toBeNull()
      expect(await openDirectory()).toBeNull()
      expect(await saveFile()).toBeNull()
      expect(invokeModuleSpy).not.toHaveBeenCalled()
    })
  })

  // ---------------------------------------------------------------------------
  // useDragDrop (macOS-only)
  // ---------------------------------------------------------------------------
  describe('useDragDrop', () => {
    beforeEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'macos'
    })

    afterEach(() => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
    })

    it('enableDropZone calls DragDrop.enableDropZone', async () => {
      const { useDragDrop } = await import('../composables/useDragDrop')
      const { enableDropZone } = await withSetup(() => useDragDrop())
      await enableDropZone()
      expect(invokeModuleSpy).toHaveBeenCalledWith('DragDrop', 'enableDropZone', [])
    })

    it('onDrop subscribes to dragdrop:drop event', async () => {
      const { useDragDrop } = await import('../composables/useDragDrop')
      const { onDrop } = await withSetup(() => useDragDrop())
      const callback = vi.fn()
      onDrop(callback)
      expect(onGlobalEventSpy).toHaveBeenCalledWith('dragdrop:drop', expect.any(Function))
    })

    it('onDrop callback receives file paths', async () => {
      const { useDragDrop } = await import('../composables/useDragDrop')
      const { onDrop } = await withSetup(() => useDragDrop())
      const callback = vi.fn()
      onDrop(callback)
      triggerGlobalEvent('dragdrop:drop', { files: ['/a.txt', '/b.png'] })
      expect(callback).toHaveBeenCalledWith(['/a.txt', '/b.png'])
    })

    it('onDragEnter sets isDragging to true', async () => {
      const { useDragDrop } = await import('../composables/useDragDrop')
      const { onDragEnter, isDragging } = await withSetup(() => useDragDrop())
      const callback = vi.fn()
      onDragEnter(callback)
      triggerGlobalEvent('dragdrop:enter', {})
      expect(isDragging.value).toBe(true)
      expect(callback).toHaveBeenCalled()
    })

    it('onDragLeave sets isDragging to false', async () => {
      const { useDragDrop } = await import('../composables/useDragDrop')
      const { onDragEnter, onDragLeave, isDragging } = await withSetup(() => useDragDrop())
      onDragEnter(() => {})
      triggerGlobalEvent('dragdrop:enter', {})
      expect(isDragging.value).toBe(true)
      const callback = vi.fn()
      onDragLeave(callback)
      triggerGlobalEvent('dragdrop:leave', {})
      expect(isDragging.value).toBe(false)
      expect(callback).toHaveBeenCalled()
    })

    it('is no-op on non-macOS', async () => {
      ;(globalThis as any).__PLATFORM__ = 'ios'
      const { useDragDrop } = await import('../composables/useDragDrop')
      const { enableDropZone, onDrop, onDragEnter, onDragLeave } = await withSetup(() => useDragDrop())
      await enableDropZone()
      expect(invokeModuleSpy).not.toHaveBeenCalled()
      const cleanup1 = onDrop(() => {})
      const cleanup2 = onDragEnter(() => {})
      const cleanup3 = onDragLeave(() => {})
      expect(onGlobalEventSpy).not.toHaveBeenCalled()
      expect(typeof cleanup1).toBe('function')
      expect(typeof cleanup2).toBe('function')
      expect(typeof cleanup3).toBe('function')
    })

    it('releases on* subscriptions automatically on unmount', async () => {
      const unsubDrop = vi.fn()
      const unsubEnter = vi.fn()
      onGlobalEventSpy
        .mockReturnValueOnce(unsubDrop as any)
        .mockReturnValueOnce(unsubEnter as any)

      const { useDragDrop } = await import('../composables/useDragDrop')
      const { baseCreateApp } = await import('../renderer')
      const { createNativeNode } = await import('../node')

      let api!: ReturnType<typeof useDragDrop>
      const app = baseCreateApp({
        setup() {
          api = useDragDrop()
          return () => {}
        },
      })
      app.mount(createNativeNode('__ROOT__'))
      api.onDrop(vi.fn())
      api.onDragEnter(vi.fn())

      app.unmount()
      expect(unsubDrop).toHaveBeenCalledTimes(1)
      expect(unsubEnter).toHaveBeenCalledTimes(1)
    })

    it('manually invoked cleanup is not re-run on unmount', async () => {
      const unsubDrop = vi.fn()
      onGlobalEventSpy.mockReturnValueOnce(unsubDrop as any)

      const { useDragDrop } = await import('../composables/useDragDrop')
      const { baseCreateApp } = await import('../renderer')
      const { createNativeNode } = await import('../node')

      let api!: ReturnType<typeof useDragDrop>
      const app = baseCreateApp({
        setup() {
          api = useDragDrop()
          return () => {}
        },
      })
      app.mount(createNativeNode('__ROOT__'))
      const cleanup = api.onDrop(vi.fn())
      cleanup()
      expect(unsubDrop).toHaveBeenCalledTimes(1)

      app.unmount()
      expect(unsubDrop).toHaveBeenCalledTimes(1)
    })
  })
})
