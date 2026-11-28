import { parsePullRequestUrl, staysInAzureDevOps, toAppPath } from '@azdiffs/azure-devops/url'

/** Azure DevOps names a pull request's tab in `?_a=`; azdiffs puts it in the path. */
const TAB_PATHS: Readonly<Record<string, string>> = {
  files: '/files',
  commits: '/commits',
}

export type AzureLink =
  | { kind: 'pull-request'; key: string; appPath: string }
  /** A pull request link azdiffs marked to open in Azure DevOps. */
  | { kind: 'stay'; key: string }
  | { kind: 'other' }

/**
 * Reads an Azure DevOps URL. `key` names the pull request regardless of tab or query, so
 * a tab that should stay in Azure DevOps keeps doing so while the user moves around it.
 */
export function readAzureLink(input: string): AzureLink {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { kind: 'other' }
  }
  const ref = parsePullRequestUrl(url.toString())
  if (ref === null) return { kind: 'other' }

  const base = toAppPath(ref)
  const key = base.toLowerCase()
  if (staysInAzureDevOps(url)) return { kind: 'stay', key }

  const tab = TAB_PATHS[url.searchParams.get('_a')?.toLowerCase() ?? '']
  return { kind: 'pull-request', key, appPath: `${base}${tab ?? ''}` }
}

/** The azdiffs page for an app path on the given server origin. */
export function azdiffsUrl(serverOrigin: string, appPath: string): string {
  return `${serverOrigin}${appPath}`
}
