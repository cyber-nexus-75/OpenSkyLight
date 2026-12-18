import { useEffect, useId, useRef, useState } from 'react'
import { create } from 'zustand'
import Keyboard from 'react-simple-keyboard'
import 'react-simple-keyboard/build/css/index.css'
import { insertAtSelection, singleLine } from '@shared/clipboardText'
import { copyText, readClipboardText } from '../lib/clipboard'
import { useToasts } from '../stores/toastStore'

interface OskTarget {
  id: string
  get: () => string
  set: (value: string) => void
}

interface OskState {
  target: OskTarget | null
  /** bumped when the focused input's value changes from physical typing */
  echo: number
  open(target: OskTarget): void
  close(): void
  /** close only if `id` is still the active target (used by input blur) */
  closeIf(id: string): void
  bump(): void
}

export const useOsk = create<OskState>((set) => ({
  target: null,
  echo: 0,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
  closeIf: (id) => set((s) => (s.target?.id === id ? { target: null } : {})),
  bump: () => set((s) => ({ echo: s.echo + 1 }))
}))

export function OskInput({
  value,
  onChange,
  placeholder,
  autoFocus,
  className = ''
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoFocus?: boolean
  className?: string
}) {
  const id = useId()
  const valRef = useRef(value)
  const cbRef = useRef(onChange)
  valRef.current = value
  cbRef.current = onChange
  const { open, bump, target } = useOsk()

  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onFocus={(e) => {
        open({ id, get: () => valRef.current, set: (v) => cbRef.current(v) })
        e.target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }}
      onBlur={() => {
        // keyboard keys preventDefault on mousedown, so blur means a real tap elsewhere
        window.setTimeout(() => useOsk.getState().closeIf(id), 150)
      }}
      onChange={(e) => {
        onChange(e.target.value)
        if (target?.id === id) bump()
      }}
      className={`min-h-14 w-full rounded-2xl border-2 border-line bg-card px-4 text-xl font-semibold text-ink placeholder:text-ink-faint focus:border-ember focus:outline-none ${className}`}
    />
  )
}

const LAYOUTS = {
  default: [
    'q w e r t y u i o p',
    'a s d f g h j k l',
    "{shift} z x c v b n m ' {bksp}",
    '{numbers} {copy} {paste} {space} {done}'
  ],
  shift: [
    'Q W E R T Y U I O P',
    'A S D F G H J K L',
    '{shift} Z X C V B N M ! {bksp}',
    '{numbers} {copy} {paste} {space} {done}'
  ],
  numbers: ['1 2 3 4 5 6 7 8 9 0', '- / : ; ( ) $ & @ "', '{shift} . , ? ! # % + {bksp}', '{abc} {copy} {paste} {space} {done}']
}

const DISPLAY = {
  '{bksp}': '⌫',
  '{shift}': '⇧',
  '{space}': ' ',
  '{done}': 'Done',
  '{numbers}': '123',
  '{abc}': 'ABC',
  '{copy}': 'Copy',
  '{paste}': 'Paste'
}

/** Bottom-anchored on-screen keyboard, shown whenever an OskInput has focus. */
export function OskTray() {
  const { target, close, echo } = useOsk()
  const keyboardRef = useRef<{ setInput: (v: string) => void } | null>(null)
  const [layout, setLayout] = useState<'default' | 'shift' | 'numbers'>('default')
  const pushToast = useToasts((s) => s.push)

  useEffect(() => {
    if (target) keyboardRef.current?.setInput(target.get())
    setLayout('default')
  }, [target?.id, echo, target])

  // Any tap that is neither on the keyboard nor on a text input dismisses the
  // tray. Listen to `click` (not pointerdown): closing earlier would reflow the
  // dialog mid-gesture and the tap would land on the moved layout.
  useEffect(() => {
    if (!target) return
    const onClick = (e: MouseEvent): void => {
      const el = e.target as HTMLElement | null
      if (el?.closest('.osl-osk-tray') || el?.tagName === 'INPUT') return
      close()
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [target, close])

  /**
   * Copy and paste for a wall that has no keyboard: without these two keys a
   * pasted webhook URL or API key has to be typed out character by character on
   * the touchscreen, which is the reason the fields never got filled in.
   */
  const copyField = (): void => {
    const text = target?.get() ?? ''
    if (!text) {
      pushToast('Nothing to copy')
      return
    }
    void copyText(text)
      .then(() => pushToast('Copied'))
      .catch(() => pushToast('Could not reach the clipboard'))
  }

  const pasteField = (): void => {
    if (!target) return
    void readClipboardText()
      .then((raw) => {
        // a URL or a token arrives from an email or a phone: one line, no indent
        const text = singleLine(raw)
        if (!text) {
          pushToast('The clipboard is empty')
          return
        }
        const el = document.activeElement
        const caret = el instanceof HTMLInputElement ? el.selectionStart : null
        const caretEnd = el instanceof HTMLInputElement ? el.selectionEnd : null
        const next = insertAtSelection(target.get(), text, caret, caretEnd)
        target.set(next)
        keyboardRef.current?.setInput(next)
        pushToast('Pasted')
      })
      .catch(() => pushToast('Could not read the clipboard'))
  }

  if (!target) return null

  return (
    <div className="osl-osk-tray fixed inset-x-0 bottom-0 z-[60] border-t border-line bg-paper/95 px-3 pt-3 pb-4 shadow-float backdrop-blur-md">
      <div className="mx-auto max-w-4xl">
        <Keyboard
          keyboardRef={(r) => (keyboardRef.current = r)}
          theme="hg-theme-default osl-keyboard"
          layout={LAYOUTS}
          layoutName={layout}
          display={DISPLAY}
          preventMouseDownDefault
          stopMouseDownPropagation
          onChange={(input: string) => target.set(input)}
          onKeyPress={(button: string) => {
            if (button === '{shift}') setLayout((l) => (l === 'shift' ? 'default' : 'shift'))
            else if (button === '{numbers}') setLayout('numbers')
            else if (button === '{abc}') setLayout('default')
            else if (button === '{copy}') copyField()
            else if (button === '{paste}') pasteField()
            else if (button === '{done}') {
              ;(document.activeElement as HTMLElement | null)?.blur()
              close()
            } else if (layout === 'shift') setLayout('default')
          }}
        />
      </div>
    </div>
  )
}
