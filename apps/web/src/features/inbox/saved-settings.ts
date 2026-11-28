// The saved organizations, read from the local server's guarded, read-only
// `POST /api/settings` (names, default projects, sign-in methods; never credentials).
import * as v from 'valibot'
import { readLaunchKey } from '../session/launch-key.ts'

const SETTINGS_ENDPOINT = '/api/settings'
const LAUNCH_KEY_HEADER = 'X-Azdiffs-Key'

export interface SavedOrganization {
  /** Lower-cased, as saved. */
  name: string
  /** The default project, or null for all projects. */
  project: string | null
  method: 'azure-cli' | 'pat'
}

export interface SavedSettings {
  defaultOrganization: string | null
  /** The default first, then by name. */
  organizations: SavedOrganization[]
}

const SettingsSchema = v.object({
  defaultOrganization: v.nullable(v.string()),
  organizations: v.array(
    v.object({
      name: v.pipe(v.string(), v.minLength(1)),
      project: v.nullable(v.string()),
      method: v.picklist(['azure-cli', 'pat']),
    }),
  ),
})

export const NO_SAVED_SETTINGS: SavedSettings = { defaultOrganization: null, organizations: [] }

/**
 * The saved settings. Without a launch key (the page was not opened through the CLI)
 * nothing is requested and nothing is saved as far as the page knows. Any refusal or
 * unreadable answer also reads as "nothing saved": the paste box still works.
 */
export async function fetchSavedSettings(signal?: AbortSignal): Promise<SavedSettings> {
  const key = readLaunchKey()
  if (key === null) return NO_SAVED_SETTINGS
  let response: Response
  try {
    response = await fetch(SETTINGS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [LAUNCH_KEY_HEADER]: key },
      body: '{}',
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    return NO_SAVED_SETTINGS
  }
  if (response.status !== 200) return NO_SAVED_SETTINGS
  const parsed = v.safeParse(SettingsSchema, await response.json().catch(() => null))
  return parsed.success ? parsed.output : NO_SAVED_SETTINGS
}

/** The saved entry for an organization (any case), or null. */
export function findSavedOrganization(
  settings: SavedSettings | undefined,
  organization: string,
): SavedOrganization | null {
  const name = organization.toLowerCase()
  return settings?.organizations.find((entry) => entry.name === name) ?? null
}

/**
 * Whether account-level calls (profile, organization list) are worth making. They need
 * the Azure CLI: when organizations are saved and none uses it, the local server can only
 * refuse the token (`account-unavailable`), so the page does not ask. With nothing saved
 * (or no settings available) the page behaves as before and asks.
 */
export function accountLevelCallsAllowed(settings: SavedSettings): boolean {
  return (
    settings.organizations.length === 0 ||
    settings.organizations.some((organization) => organization.method === 'azure-cli')
  )
}
