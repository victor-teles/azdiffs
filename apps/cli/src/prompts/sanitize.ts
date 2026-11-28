/** CSI (`ESC [ … final`), OSC (`ESC ] … BEL|ST`), and two-character escape sequences. */
const ESCAPE_SEQUENCE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing terminal escape sequences is the point.
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g

/**
 * Text from Azure DevOps (project names, display names) made safe for a terminal:
 * escape sequences and control characters (including C1 controls, zero-width
 * characters and bidirectional overrides) are removed.
 */
export function sanitizeTerminalText(text: string): string {
  return text.replace(ESCAPE_SEQUENCE, '').replace(CONTROL, '')
}
