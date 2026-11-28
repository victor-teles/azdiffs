import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import { listOf, parseResponse } from './parse.ts'

export interface CallOptions {
  signal?: AbortSignal
}

/** The signed-in user as one organization sees them (from `connectionData`). */
export interface AuthenticatedUser {
  /** The identity id: the reviewer id and creator id later calls use. */
  id: string
  displayName: string
  /** Usually the sign-in name (email). */
  uniqueName?: string
}

/** The signed-in user's Azure DevOps profile (account level, Entra tokens only). */
export interface Profile {
  id: string
  displayName: string
  emailAddress?: string
}

const ConnectionDataSchema = v.object({
  authenticatedUser: v.object({
    id: v.string(),
    descriptor: v.optional(v.string()),
    providerDisplayName: v.optional(v.string()),
    customDisplayName: v.optional(v.string()),
    properties: v.optional(
      v.record(v.string(), v.optional(v.object({ $value: v.optional(v.unknown()) }))),
    ),
  }),
})

type ConnectionUser = v.InferOutput<typeof ConnectionDataSchema>['authenticatedUser']

const ANONYMOUS_ID = /^0{8}-0{4}-0{4}-0{4}-0{12}$/
/** Well-known security identifier of the anonymous identity. */
const ANONYMOUS_SID = 'S-1-0-0'

/**
 * Azure DevOps answers `connectionData` with 200 for anonymous callers too, so a 200
 * alone does not prove the credential works. These markers identify that identity.
 */
export function isAnonymousIdentity(user: ConnectionUser): boolean {
  const descriptor = user.descriptor ?? ''
  return (
    ANONYMOUS_ID.test(user.id) ||
    descriptor.includes('UnauthenticatedIdentity') ||
    descriptor.endsWith(`;${ANONYMOUS_SID}`) ||
    user.providerDisplayName?.toLowerCase() === 'anonymous'
  )
}

/** The current user in the client's organization. An anonymous identity is `unauthorized`. */
export async function getAuthenticatedUser(
  client: AzureDevOpsClient,
  options: CallOptions = {},
): Promise<AuthenticatedUser> {
  const response = await client.json({
    path: ['_apis', 'connectionData'],
    apiVersion: '7.1-preview.1',
    ...options,
  })
  const { authenticatedUser: user } = parseResponse(
    ConnectionDataSchema,
    response.data,
    'connection data',
  )
  if (isAnonymousIdentity(user)) {
    throw new AzureDevOpsError(
      'unauthorized',
      'Azure DevOps treated this request as anonymous',
      response.status,
    )
  }
  const account = user.properties?.Account?.$value
  const displayName = user.customDisplayName ?? user.providerDisplayName ?? ''
  return {
    id: user.id,
    displayName:
      displayName.length > 0 ? displayName : typeof account === 'string' ? account : user.id,
    ...(typeof account === 'string' && account.length > 0 ? { uniqueName: account } : {}),
  }
}

const ProfileSchema = v.object({
  id: v.string(),
  displayName: v.string(),
  emailAddress: v.optional(v.nullable(v.string())),
})

export async function getProfile(
  client: AzureDevOpsClient,
  options: CallOptions = {},
): Promise<Profile> {
  const response = await client.json({
    base: 'account',
    path: ['_apis', 'profile', 'profiles', 'me'],
    ...options,
  })
  const profile = parseResponse(ProfileSchema, response.data, 'profile')
  return {
    id: profile.id,
    displayName: profile.displayName,
    ...(typeof profile.emailAddress === 'string' && profile.emailAddress.length > 0
      ? { emailAddress: profile.emailAddress }
      : {}),
  }
}

const AccountsSchema = listOf(v.object({ accountName: v.string(), accountId: v.string() }))

/** Names of the organizations the profile belongs to, sorted case-insensitively. */
export async function listOrganizations(
  client: AzureDevOpsClient,
  profileId: string,
  options: CallOptions = {},
): Promise<string[]> {
  const response = await client.json({
    base: 'account',
    path: ['_apis', 'accounts'],
    query: { memberId: profileId },
    ...options,
  })
  const accounts = parseResponse(AccountsSchema, response.data, 'organization list')
  return accounts
    .map((account) => account.accountName)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}
