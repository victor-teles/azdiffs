// Azure DevOps stores a mention as `@<GUID>`; the thread's `identities` name them.
import type { IdentityRef } from '@azdiffs/azure-devops'

const MENTION = /@<([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/gi

/** Markdown punctuation in a display name is escaped so a name cannot add formatting. */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|<>~]/g, (character) => `\\${character}`)
}

/** Replaces known mentions with `@Display Name`; unknown ones stay as they are. */
export function withMentionNames(content: string, identities: readonly IdentityRef[]): string {
  if (identities.length === 0 || !content.includes('@<')) return content
  const names = new Map(identities.map((identity) => [identity.id.toLowerCase(), identity]))
  return content.replace(MENTION, (match, id: string) => {
    const identity = names.get(id.toLowerCase())
    return identity === undefined ? match : `**@${escapeMarkdown(identity.displayName)}**`
  })
}
