/** "Mod" is ⌘ on a Mac and Ctrl elsewhere; other keys are named as in KeyboardEvent.key. */
export type ShortcutKey = 'Mod' | 'Alt' | 'Shift' | 'Enter' | (string & {})

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

export const SYMBOLS: Record<string, string> = isMac
  ? { Mod: '⌘', Alt: '⌥', Shift: '⇧', Enter: '↵' }
  : { Mod: 'Ctrl', Alt: 'Alt', Shift: '⇧', Enter: '↵' }

const ARIA: Record<string, string> = { Mod: isMac ? 'Meta' : 'Control' }

/** The keys as the system writes them: "⌘ K" on a Mac, "Ctrl K" elsewhere. */
export function shortcutLabel(keys: readonly ShortcutKey[]) {
  return keys.map((key) => SYMBOLS[key] ?? key.toUpperCase()).join(' ')
}

/** The value of `aria-keyshortcuts` for these keys: "Control+Enter", "Meta+Enter", "I". */
export function shortcutAria(keys: readonly ShortcutKey[]) {
  return keys.map((key) => ARIA[key] ?? key).join('+')
}
