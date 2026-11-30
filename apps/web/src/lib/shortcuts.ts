/** "Mod" is ⌘ on a Mac and Ctrl elsewhere; other keys are named as in KeyboardEvent.key. */
export type ShortcutKey = 'Mod' | 'Alt' | 'Shift' | 'Enter' | (string & {})

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

export const SYMBOLS: Record<string, string> = isMac
  ? { Mod: '⌘', Alt: '⌥', Shift: '⇧', Enter: '↵', Delete: '⌫' }
  : { Mod: 'Ctrl', Alt: 'Alt', Shift: '⇧', Enter: '↵', Delete: 'Suppr' }

const ARIA: Record<string, string> = { Mod: isMac ? 'Meta' : 'Control' }

/** One key as the system writes it: a letter in capitals, a named key as is. */
export function keyLabel(key: string) {
  return SYMBOLS[key] ?? (key.length === 1 ? key.toUpperCase() : key)
}

/** The keys as the system writes them: "⌘ K" on a Mac, "Ctrl K" elsewhere. */
export function shortcutLabel(keys: readonly ShortcutKey[]) {
  return keys.map(keyLabel).join(' ')
}

/** The value of `aria-keyshortcuts` for these keys: "Control+Enter", "Meta+Enter", "I". */
export function shortcutAria(keys: readonly ShortcutKey[]) {
  return keys.map((key) => ARIA[key] ?? key).join('+')
}
