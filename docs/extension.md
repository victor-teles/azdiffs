# Browser extension: open Azure DevOps links in azdiffs

The browser extension in `apps/extension` (Chrome, Edge, and other Chromium browsers;
Firefox 140 and later) sends pull request links to azdiffs. It works for links you click in
Azure DevOps, Slack, email, or anywhere else:

- `https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}` and the older
  `https://{org}.visualstudio.com/[DefaultCollection/]…` form open the same path on azdiffs.
  `?_a=files` and `?_a=commits` open the Files and Commits tabs.
- It sends the link only while azdiffs is running. Before each redirect it asks
  `GET /api/health` and expects `{ "name": "azdiffs" }`. When azdiffs is stopped, when
  something else uses the port, or when there is no answer within 1.5 seconds, the link opens
  in Azure DevOps as usual.
- When a link stays in Azure DevOps because azdiffs is stopped, the toolbar button shows an
  `off` badge, and a notification says so (at most once every 10 minutes; the popup has a
  switch to turn it off). The badge goes away at the next link that reaches azdiffs, or when
  the popup finds it running. A `!` badge means Firefox has not granted access yet.
- "Open in Azure DevOps" in azdiffs adds `?azdiffs=stay` to its link. The extension leaves
  that tab on that pull request in Azure DevOps, also after Azure DevOps rewrites the URL.
  Another pull request in the same tab goes to azdiffs again.
- The toolbar button shows whether azdiffs is running. It also turns the redirect on and off
  and sets the server address. The default address is `http://127.0.0.1:4747`. You can enter
  another port on `127.0.0.1` or `localhost`. Other hosts are refused, because azdiffs only
  listens on loopback and its token endpoint refuses any other `Host`.
- Permissions: `webNavigation`, to read the URLs of pages as they load; `storage`, for the
  settings; `notifications`, for the warning above; and `http://127.0.0.1/*` and
  `http://localhost/*`, for the health check. The
  extension never reads page contents and sends nothing anywhere else.

The redirected page has no `#key=…`, so it uses the launch key that an earlier
CLI-opened page stored for that origin. If you have never opened azdiffs from the terminal
on that address, the page asks you to do it once.

Each [GitHub release](https://github.com/victor-teles/azdiffs/releases) has
`azdiffs-chrome-<version>.zip` and `azdiffs-firefox-<version>.zip`. Unzip one into a folder
and load that folder as described below, in place of `apps/extension/dist/<browser>`.

To install it from source:

```sh
bun run --filter @azdiffs/extension build    # dist/chrome and dist/firefox
```

- Chrome: open `chrome://extensions`, turn on Developer mode, choose "Load unpacked", and
  select `apps/extension/dist/chrome`.
- Firefox: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on", and
  select `apps/extension/dist/firefox/manifest.json`. Firefox removes a temporary add-on when
  it restarts. To keep it installed, sign the add-on through addons.mozilla.org.
  If the toolbar button shows "Allow access", grant access to the two loopback hosts.

`bun run --filter @azdiffs/extension package` also writes
`dist/azdiffs-{chrome,firefox}-<version>.zip`, for upload to the Chrome Web Store and
addons.mozilla.org.
