/**
 * Tests for the v-show directive.
 * v-show maps to the `display` style, so a hidden view leaves the layout.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { defineComponent, h, ref, withDirectives, type ObjectDirective } from '@vue/runtime-core'
import { installMockBridge, nextTick } from './helpers'

const mockBridge = installMockBridge()

const { NativeBridge } = await import('../bridge')
const { vShow: _vShow } = await import('../directives/vShow')
const { createNativeNode, resetNodeId } = await import('../node')
const { render } = await import('../renderer')

// Cast to ObjectDirective to access lifecycle hooks
const vShow = _vShow as ObjectDirective

describe('vShow directive', () => {
  beforeEach(() => {
    mockBridge.reset()
    NativeBridge.reset()
    resetNodeId()
  })

  const styleOps = () => mockBridge.getOpsByType('updateStyle').map(op => op.args[1])

  describe('beforeMount', () => {
    it.each([false, 0, '', null, undefined])('takes the view out of the layout for %j', async (value) => {
      const el = createNativeNode('VView')
      vShow.beforeMount!(el, { value } as any, null as any, null as any)
      await nextTick()
      expect(mockBridge.getOpsByType('updateStyle').map(op => op.args)).toEqual([[el.id, { display: 'none' }]])
    })

    it.each([true, 1, 'visible'])('leaves a shown view alone for %j', async (value) => {
      const el = createNativeNode('VView')
      vShow.beforeMount!(el, { value } as any, null as any, null as any)
      await nextTick()
      expect(mockBridge.getOpsByType('updateStyle')).toHaveLength(0)
    })
  })

  describe('updated', () => {
    it('hides and then restores the default display', async () => {
      const el = createNativeNode('VView')
      vShow.updated!(el, { value: false, oldValue: true } as any, null as any, null as any)
      vShow.updated!(el, { value: true, oldValue: false } as any, null as any, null as any)
      await nextTick()
      expect(styleOps()).toEqual([{ display: 'none' }, { display: null }])
    })

    it.each([[true, true], [false, false], [1, true], [0, null]])(
      'skips when visibility does not change (%j, %j)',
      async (value, oldValue) => {
        const el = createNativeNode('VView')
        vShow.updated!(el, { value, oldValue } as any, null as any, null as any)
        await nextTick()
        expect(styleOps()).toHaveLength(0)
      },
    )
  })

  describe('with the renderer', () => {
    it('restores the own display value and never reveals a hidden view through a style change', async () => {
      const shown = ref(true)
      const style = ref<Record<string, unknown>>({ display: 'flex', opacity: 1 })
      const App = defineComponent({
        setup: () => () => withDirectives(h('VView', { style: style.value }), [[_vShow, shown.value]]),
      })
      const root = createNativeNode('__ROOT__')
      render(h(App), root)
      await nextTick()

      mockBridge.reset()
      shown.value = false
      await nextTick()
      await nextTick()
      expect(styleOps()).toEqual([{ display: 'none' }])

      // The author's display changes while hidden: only other keys reach native.
      mockBridge.reset()
      style.value = { display: 'none', opacity: 0.5 }
      await nextTick()
      await nextTick()
      style.value = { display: 'flex', opacity: 0.5 }
      await nextTick()
      await nextTick()
      expect(styleOps()).toEqual([{ opacity: 0.5 }])

      mockBridge.reset()
      shown.value = true
      await nextTick()
      await nextTick()
      expect(styleOps()).toEqual([{ display: 'flex' }])

      render(null, root)
    })

    it('keeps a view whose own style is display none hidden when v-show turns on', async () => {
      const shown = ref(false)
      const App = defineComponent({
        setup: () => () => withDirectives(h('VView', { style: { display: 'none' } }), [[_vShow, shown.value]]),
      })
      const root = createNativeNode('__ROOT__')
      render(h(App), root)
      await nextTick()

      mockBridge.reset()
      shown.value = true
      await nextTick()
      await nextTick()
      expect(styleOps()).toEqual([{ display: 'none' }])
      render(null, root)
    })
  })
})
