import { defineUserConfig } from 'vuepress'
import { defaultTheme } from '@vuepress/theme-default'
import { viteBundler } from '@vuepress/bundler-vite'
import { searchPlugin } from '@vuepress/plugin-search'

export default defineUserConfig({
  lang: 'en-US',
  title: 'Vue Native',
  description: 'Build native iOS, Android, and macOS apps with Vue 3.',

  bundler: viteBundler(),

  plugins: [
    searchPlugin({
      maxSuggestions: 10,
    }),
  ],

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.googleapis.com' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' }],
    [
      'link',
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,400;0,500;0,700;1,400&family=Space+Grotesk:wght@600;700&display=swap',
      },
    ],
  ],

  theme: defaultTheme({
    logo: '/logo.svg',
    repo: 'https://github.com/abdul-hamid-achik/vue-native',
    docsDir: 'docs/src',

    navbar: [
      { text: 'Guide', link: '/guide/' },
      { text: 'Components', link: '/components/' },
      { text: 'Composables', link: '/composables/' },
      { text: 'Navigation', link: '/navigation/' },
      { text: 'Architecture', link: '/architecture/' },
      {
        text: 'Platforms',
        children: [
          { text: 'iOS', link: '/ios/' },
          { text: 'Android', link: '/android/' },
          { text: 'macOS', link: '/macos/' },
        ],
      },
    ],

    sidebar: {
      '/guide/': [
        {
          text: 'Getting Started',
          children: [
            '/guide/README.md',
            '/guide/installation.md',
            '/guide/your-first-app.md',
            '/guide/project-structure.md',
          ],
        },
        {
          text: 'Core Concepts',
          children: [
            '/guide/components.md',
            '/guide/styling.md',
            '/guide/theming.md',
            '/guide/typescript.md',
            '/guide/navigation.md',
            '/guide/navigation-components.md',
            '/guide/native-modules.md',
            '/guide/native-blocks.md',
            '/guide/hot-reload.md',
          ],
        },
        {
          text: 'UI Patterns',
          children: [
            '/guide/forms.md',
            '/guide/shared-transitions.md',
            '/guide/teleport.md',
            '/guide/native-components.md',
          ],
        },
        {
          text: 'Quality & Debugging',
          children: [
            '/guide/testing.md',
            '/guide/debugging.md',
            '/guide/error-handling.md',
          ],
        },
        {
          text: 'Platform Hardening',
          children: [
            '/guide/security.md',
            '/guide/accessibility.md',
            '/guide/performance.md',
          ],
        },
        {
          text: 'Integration Guides',
          children: [
            '/guide/state-management.md',
            '/guide/deep-linking.md',
            '/guide/state-persistence.md',
            '/guide/push-notifications.md',
            '/guide/error-reporting.md',
          ],
        },
        {
          text: 'Tooling',
          children: [
            '/guide/managed-workflow.md',
            '/guide/vscode.md',
            '/guide/neovim.md',
          ],
        },
        {
          text: 'Building & Releasing',
          children: [
            '/guide/build.md',
            '/guide/deployment.md',
          ],
        },
        {
          text: 'Reference',
          children: [
            '/guide/migration.md',
            '/guide/migrating-from-react-native.md',
            '/guide/limitations.md',
            '/guide/troubleshooting.md',
          ],
        },
      ],
      '/components/': [
        {
          text: 'Layout',
          children: [
            '/components/VView.md',
            '/components/VScrollView.md',
            '/components/VSafeArea.md',
            '/components/VKeyboardAvoiding.md',
          ],
        },
        {
          text: 'Text & Input',
          children: [
            '/components/VText.md',
            '/components/VInput.md',
          ],
        },
        {
          text: 'Interactive',
          children: [
            '/components/VButton.md',
            '/components/VPressable.md',
            '/components/VSwitch.md',
            '/components/VSlider.md',
            '/components/VSegmentedControl.md',
            '/components/VCheckbox.md',
            '/components/VRadio.md',
            '/components/VDropdown.md',
            '/components/VRefreshControl.md',
          ],
        },
        {
          text: 'Media',
          children: [
            '/components/VImage.md',
            '/components/VSVG.md',
            '/components/VWebView.md',
            '/components/VVideo.md',
          ],
        },
        {
          text: 'Lists',
          children: [
            '/components/VList.md',
            '/components/VFlatList.md',
            '/components/VSectionList.md',
          ],
        },
        {
          text: 'Feedback',
          children: [
            '/components/VActivityIndicator.md',
            '/components/VProgressBar.md',
            '/components/VAlertDialog.md',
            '/components/VActionSheet.md',
            '/components/VModal.md',
            '/components/VErrorBoundary.md',
          ],
        },
        {
          text: 'Transition & State',
          children: [
            '/components/VTransition.md',
            '/components/KeepAlive.md',
            '/components/VSuspense.md',
          ],
        },
        {
          text: 'Navigation',
          children: [
            '/components/VNavigationBar.md',
            '/components/VTabBar.md',
            '/components/VDrawer.md',
          ],
        },
        {
          text: 'System',
          children: [
            '/components/VStatusBar.md',
            '/components/VPicker.md',
          ],
        },
        {
          text: 'macOS',
          children: [
            '/components/VToolbar.md',
            '/components/VSplitView.md',
            '/components/VOutlineView.md',
          ],
        },
      ],
      '/composables/': [
        {
          text: 'Device & System',
          children: [
            '/composables/useNetwork.md',
            '/composables/useAppState.md',
            '/composables/useColorScheme.md',
            '/composables/useDeviceInfo.md',
            '/composables/useBattery.md',
            '/composables/useDimensions.md',
            '/composables/usePlatform.md',
          ],
        },
        {
          text: 'Storage & Files',
          children: [
            '/composables/useAsyncStorage.md',
            '/composables/useSecureStorage.md',
            '/composables/useFileSystem.md',
            '/composables/useDatabase.md',
          ],
        },
        {
          text: 'Sensors & Hardware',
          children: [
            '/composables/useGeolocation.md',
            '/composables/useBiometry.md',
            '/composables/useHaptics.md',
            '/composables/useSensors.md',
            '/composables/useBluetooth.md',
          ],
        },
        {
          text: 'Media',
          children: [
            '/composables/useCamera.md',
            '/composables/useImagePicker.md',
            '/composables/useAudio.md',
            '/composables/useCalendar.md',
            '/composables/useContacts.md',
          ],
        },
        {
          text: 'Networking',
          children: [
            '/composables/useHttp.md',
            '/composables/useWebSocket.md',
          ],
        },
        {
          text: 'Permissions',
          children: [
            '/composables/usePermissions.md',
          ],
        },
        {
          text: 'Navigation',
          children: [
            '/composables/useBackHandler.md',
            '/composables/useSharedElementTransition.md',
          ],
        },
        {
          text: 'UI',
          children: [
            '/composables/useKeyboard.md',
            '/composables/useClipboard.md',
            '/composables/useAccessibility.md',
            '/composables/useReducedMotion.md',
            '/composables/useShare.md',
            '/composables/useLinking.md',
            '/composables/useAnimation.md',
            '/composables/useGesture.md',
            '/composables/useTeleport.md',
            '/composables/useNotifications.md',
            '/composables/useI18n.md',
            '/composables/usePerformance.md',
            '/composables/useInspector.md',
          ],
        },
        {
          text: 'Authentication',
          children: [
            '/composables/useAppleSignIn.md',
            '/composables/useGoogleSignIn.md',
          ],
        },
        {
          text: 'Monetization & Updates',
          children: [
            '/composables/useIAP.md',
            '/composables/useOTAUpdate.md',
            '/composables/useBackgroundTask.md',
          ],
        },
        {
          text: 'Desktop (macOS)',
          children: [
            '/composables/useWindow.md',
            '/composables/useMenu.md',
            '/composables/useFileDialog.md',
            '/composables/useDragDrop.md',
          ],
        },
      ],
      '/navigation/': [
        '/navigation/README.md',
        '/navigation/stack.md',
        '/navigation/params.md',
        '/navigation/guards.md',
        '/navigation/screen-lifecycle.md',
        '/navigation/tabs.md',
        '/navigation/drawer.md',
        '/navigation/nested.md',
        '/navigation/state-persistence.md',
      ],
      '/ios/': [
        '/ios/README.md',
        '/ios/setup.md',
        '/ios/VueNativeViewController.md',
      ],
      '/android/': [
        '/android/README.md',
        '/android/setup.md',
        '/android/VueNativeActivity.md',
      ],
      '/macos/': [
        '/macos/README.md',
        '/macos/setup.md',
        '/macos/VueNativeWindowController.md',
      ],
      '/architecture/': [
        '/architecture/README.md',
        '/architecture/dual-thread.md',
        '/architecture/layout-engines.md',
      ],
    },
  }),
})
