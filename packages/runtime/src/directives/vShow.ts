import type { Directive } from '@vue/runtime-core'
import type { NativeNode } from '../node'
import { NativeBridge } from '../bridge'

/**
 * Hiding sets `display: 'none'`, so the view gives up its space in the layout
 * (as `v-show` does on the web). Showing restores the `display` from the node's
 * own style, or resets it to the default.
 */
function setShown(el: NativeNode, shown: boolean): void {
  el.vShowHidden = !shown
  NativeBridge.updateStyles(el.id, { display: shown ? (el.styleDisplay ?? null) : 'none' })
}

/**
 * v-show directive for Vue Native.
 */
export const vShow: Directive<NativeNode> = {
  beforeMount(el, { value }) {
    try {
      // A shown view needs no operation: its own style already applies.
      if (!value) setShown(el, false)
    } catch (err) {
      console.error('[VueNative] v-show beforeMount error:', err)
    }
  },
  updated(el, { value, oldValue }) {
    if (!value === !oldValue) return
    try {
      setShown(el, !!value)
    } catch (err) {
      console.error('[VueNative] v-show updated error:', err)
    }
  },
}
