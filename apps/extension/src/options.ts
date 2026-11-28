// The popup and the options page: one page that shows whether azdiffs is running and edits
// the settings the background reads on every navigation.

import { extensionApi } from './browser-api.ts'
import { checkServer } from './health.ts'
import { createIndicator } from './indicator.ts'
import {
  DEFAULT_SERVER_URL,
  LOOPBACK_ORIGINS,
  loadSettings,
  normalizeServerUrl,
  type Settings,
  saveSettings,
} from './settings.ts'

const api = extensionApi()

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (found === null) throw new Error(`Missing #${id}`)
  return found as T
}

const status = element<HTMLParagraphElement>('status')
const access = element<HTMLElement>('access')
const grant = element<HTMLButtonElement>('grant')
const enabled = element<HTMLInputElement>('enabled')
const notify = element<HTMLInputElement>('notify')
const form = element<HTMLFormElement>('server-form')
const serverUrl = element<HTMLInputElement>('server-url')
const message = element<HTMLParagraphElement>('server-message')
const reset = element<HTMLButtonElement>('reset')

const permissions = { origins: [...LOOPBACK_ORIGINS] }
let settings: Settings

// The popup's own check updates the toolbar badge too, so it never shows a stale state.
const indicator = createIndicator({
  action: api.action,
  notifications: api.notifications,
  session: api.storage.session,
  now: () => Date.now(),
})

function showMessage(text: string, tone: 'error' | 'saved'): void {
  message.textContent = text
  message.dataset.tone = tone
  message.hidden = false
  serverUrl.setAttribute('aria-invalid', String(tone === 'error'))
}

function clearMessage(): void {
  message.hidden = true
  message.textContent = ''
  serverUrl.removeAttribute('aria-invalid')
}

/** Firefox may install the extension without its host permissions; Chrome grants them. */
async function refreshAccess(): Promise<boolean> {
  const granted = await api.permissions.contains(permissions)
  access.hidden = granted
  return granted
}

async function refreshStatus(): Promise<void> {
  status.dataset.state = 'checking'
  status.textContent = 'Looking for azdiffs…'
  if (!(await refreshAccess())) {
    status.dataset.state = 'blocked'
    status.textContent = 'Links open in Azure DevOps until you allow access below.'
    if (settings.enabled) await indicator.blocked()
    return
  }
  const result = await checkServer(settings.serverUrl, (input, init) => fetch(input, init))
  if (result.running) {
    status.dataset.state = 'running'
    status.textContent = `azdiffs ${result.version} is running at ${settings.serverUrl}.`
  } else {
    status.dataset.state = 'stopped'
    status.textContent = `azdiffs is not running at ${settings.serverUrl}, so links open in Azure DevOps. Start it with npx azdiffs.`
  }
  // No notification from here: the popup already says it.
  if (result.running || !settings.enabled) await indicator.clear()
  else await indicator.stopped(settings.serverUrl, { notify: false })
}

async function update(next: Settings): Promise<void> {
  settings = next
  await saveSettings(api.storage.local, next)
}

enabled.addEventListener('change', () => {
  void update({ ...settings, enabled: enabled.checked }).then(() => refreshStatus())
})

notify.addEventListener('change', () => {
  void update({ ...settings, notify: notify.checked })
})

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const result = normalizeServerUrl(serverUrl.value)
  if (!result.ok) {
    showMessage(result.reason, 'error')
    return
  }
  serverUrl.value = result.origin
  void update({ ...settings, serverUrl: result.origin }).then(() => {
    showMessage('Saved.', 'saved')
    return refreshStatus()
  })
})

serverUrl.addEventListener('input', clearMessage)

reset.addEventListener('click', () => {
  serverUrl.value = DEFAULT_SERVER_URL
  form.requestSubmit()
})

grant.addEventListener('click', () => {
  // Called straight from the click: browsers only show the prompt for a user gesture.
  void api.permissions.request(permissions).then(() => refreshStatus())
})

void loadSettings(api.storage.local).then((loaded) => {
  settings = loaded
  enabled.checked = loaded.enabled
  notify.checked = loaded.notify
  serverUrl.value = loaded.serverUrl
  return refreshStatus()
})
