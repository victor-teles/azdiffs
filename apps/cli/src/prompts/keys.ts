export type NamedKey =
  | 'enter'
  | 'backspace'
  | 'delete'
  | 'escape'
  | 'ctrl-c'
  | 'ctrl-d'
  | 'ctrl-u'
  | 'tab'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'home'
  | 'end'
  | 'page-up'
  | 'page-down'

/** One key press; `char` carries typed or pasted text (several characters at once). */
export type Key = { name: 'char'; text: string } | { name: NamedKey }

const CSI: Readonly<Record<string, NamedKey>> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  '1~': 'home',
  '7~': 'home',
  '4~': 'end',
  '8~': 'end',
  '3~': 'delete',
  '5~': 'page-up',
  '6~': 'page-down',
}

const CONTROL_KEYS: Readonly<Record<string, NamedKey>> = {
  '\r': 'enter',
  '\n': 'enter',
  '\u007f': 'backspace',
  '\b': 'backspace',
  '\u0003': 'ctrl-c',
  '\u0004': 'ctrl-d',
  '\u0015': 'ctrl-u',
  '\t': 'tab',
  '\u0001': 'home',
  '\u0005': 'end',
}

/**
 * Splits raw terminal input into keys. A chunk may hold several keys (fast typing or
 * a paste). Unknown escape sequences and other control characters are dropped.
 */
export function parseKeys(input: string): Key[] {
  const keys: Key[] = []
  let index = 0
  while (index < input.length) {
    const char = input[index] as string
    if (char === '\u001b') {
      const next = input[index + 1]
      if (next === '[' || next === 'O') {
        // CSI / SS3: parameters, then a final byte in @–~.
        let end = index + 2
        while (end < input.length && !/[@-~]/.test(input[end] as string)) end++
        const body = input.slice(index + 2, end + 1)
        // `1;5A` (with modifiers) → `A`; `3;5~` → `3~`.
        const normalized = body.endsWith('~')
          ? body.replace(/^(\d+)(?:;\d+)*~$/, '$1~')
          : body.replace(/^[0-9;]*/, '')
        const name = CSI[normalized]
        if (name !== undefined) keys.push({ name })
        index = end + 1
        continue
      }
      // A lone escape (or Alt+key, treated as escape).
      keys.push({ name: 'escape' })
      index += next === undefined ? 1 : 2
      continue
    }
    if (char === '\r' && input[index + 1] === '\n') {
      keys.push({ name: 'enter' })
      index += 2
      continue
    }
    const control = CONTROL_KEYS[char]
    if (control !== undefined) {
      keys.push({ name: control })
      index++
      continue
    }
    const code = char.codePointAt(0) ?? 0
    const text = String.fromCodePoint(code)
    if (code >= 0x20 && !(code >= 0x7f && code <= 0x9f)) {
      const last = keys.at(-1)
      if (last?.name === 'char') last.text += text
      else keys.push({ name: 'char', text })
    }
    index += text.length
  }
  return keys
}
