# Plan 017: Reviewers can paste, drop or attach images in comments, and see them inline

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat d540a32 -- apps/web/src/components/markdown.tsx apps/web/src/features/pr-review apps/web/src/features/pr-overview/components/overview-view.tsx apps/web/src/features/pull-request/pull-request-layout.tsx packages/azure-devops/src/client.ts packages/azure-devops/src/index.ts apps/web/e2e/support/mock-azure-devops.ts apps/cli/src/server.ts`.
> Plan 016 (pending reviews) also changes `composer.tsx` and `review-controller.tsx`; if it
> landed first, its changes are routine drift. Confirm that `MarkdownImage` in `markdown.tsx`
> still renders every image as a link, that `Composer.onPaste` still only calls `pasteLink`,
> that `createAzureDevOpsClient` still JSON-stringifies any non-string body, and that the
> CSP in `apps/cli/src/server.ts` still has `img-src 'self' data: blob:` and
> `connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com`.

## Status

- **Priority**: P2 (roadmap A6 "Comment completeness": image paste; the owner asked for it on 2026-11-29)
- **Effort**: M (one package function plus binary bodies, one pure module, upload in the composer, one image component, three languages, one e2e spec)
- **Risk**: MED. It is a new write (an attachment on the pull request), a new authenticated read
  rendered as an image, and new user-controlled bytes in the page. Four wire facts (W1–W4
  below) were settled by the live check on 2026-11-29.
- **Depends on**: none open. Builds on Plans 006 (composer, write errors), 007 (Overview composer, description), 009 (toolbar, paste helpers), all DONE. Independent of 014–016; see the drift check for 016.
- **Category**: direction
- **Planned at**: commit `d540a32`, 2026-11-29 (working tree clean)

## Why this matters

A review comment often needs a screenshot: "the button overlaps here", "this is the error I
get". In Azure DevOps the reviewer pastes it into the comment box. In azdiffs today they
cannot attach an image at all. Images that others pasted in Azure DevOps show only as a link
"Image: image.png" that opens a JSON-protected API URL. After this plan the reviewer pastes
(or drops, or picks) an image into any azdiffs comment box. It is uploaded to the pull request
the same way Azure DevOps does it, and images on the pull request show inline in azdiffs.

## Decisions (planning, 2026-11-29; each is one place in the code, so the owner can change it)

1. **Three ways in, in every comment box** (new thread, reply, edit, pull request comment on
   the Overview):
   - paste an image from the clipboard;
   - drop an image file on the text field;
   - a toolbar button "Attach image", which opens the file picker. This is the keyboard and
     assistive-technology path.
2. **Paste picks text when there is text.** An image is uploaded only when the clipboard
   has an image file and **no** `text/plain` (copying cells from a spreadsheet gives both;
   that stays a text paste, as today). The existing `pasteLink` behavior is unchanged.
3. **Upload at once, GitHub-style.** At the caret, insert the line `![Uploading {name}…]()`.
   When the upload succeeds, replace it with `![{alt}]({url})`. When it fails, remove it and
   show the problem under the field; the rest of the text stays. Both edits go through
   `applyToTextarea`, so undo works. Send (button and `Cmd/Ctrl+Enter`) is disabled while any
   upload in that composer is in flight. Typing is not.
4. **Accepted files: PNG, JPEG, GIF and WebP, up to 10 MB each.** The type is decided from the
   file's first bytes, never from its name or `File.type`. Anything else is refused before any
   request, with a message. **SVG is refused** because it can carry script.
5. **File names are unique.** `{base}-{6 random [a-z0-9]}.{ext}`. `base` is the file name
   without extension, reduced to `[A-Za-z0-9._-]` (other runs become `-`), at most 40
   characters, and `image` when empty (clipboard screenshots have no name). `ext` comes from
   the detected type. The alt text is the original file name, or `image`. This avoids the
   unknown behavior when a name already exists (W2).
6. **Inline images only for this organization's pull request attachments.** A Markdown image is
   drawn inline when its URL is a Git pull request attachment of the page's organization (rule
   below). It is fetched with the reviewer's credential, its bytes are checked to be PNG, JPEG,
   GIF or WebP, and it is shown through a `blob:` URL. Every other image stays the link it is
   today. The page never loads a remote image, and credentials never go to another host.
7. **The image is a fixed-height thumbnail.** The frame is 160px tall, and the image is
   `object-contain` inside it with width at most 100%. The frame has its final height from
   the first paint (placeholder, loaded, failed), so a thread card in the virtualized diff
   does not change height when the image arrives. Pressing the thumbnail opens the full image
   (its `blob:` URL) in a new tab. While it loads, or when it fails, the frame shows the
   existing link text ("Image: {alt}").
8. **Uploaded images are not deleted** when the reviewer removes the line or discards the
   comment, as in Azure DevOps. The docs say so. Deleting is a later change.
9. **Where inline images show**: every `<Markdown>` rendered inside a pull request page:
   comments in the Files tab and the Overview, the description, and the composer's Preview.
   The AI summary card is untouched (it renders no images).

## Product contract (after this plan)

- **Composer toolbar**: a new icon button "Attach image" (`aria-label` and `title`) at the end
  of the toolbar. It opens `<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple>`.
  Several files upload in parallel, each with its own placeholder line, in the order chosen.
- **Paste / drop**: as in decisions 2 and 3. Dropping shows the field's focus ring while the
  drag is over it. Files that are not images are refused with the message below; text drops
  behave as the browser's default.
- **Composer messages** (under the field, in the existing problem slot, `role="alert"`):
  "Could not upload {name}: {reason}", "{name} is not a PNG, JPEG, GIF or WebP image.",
  "{name} is larger than 10 MB.". Failures reuse `describeWriteError` wording for the reason
  (forbidden → the repository wording plus the PAT hint).
- **What is sent**:
  - `POST https://dev.azure.com/{organization}/{project}/_apis/git/repositories/{repositoryId}/pullRequests/{pullRequestId}/attachments/{fileName}?api-version=7.1`
    with `Content-Type: application/octet-stream` and the file bytes;
  - then, when the comment is sent, the existing comment write with `![{alt}]({url})` in its
    text.
- **Rendering**: decisions 6 and 7. Image alt is the Markdown alt text, or "Image".
- **Unchanged**: comment writes (`createThread`, `replyToThread`, edit), suggestions and Apply
  suggestion, the AI summary, the CSP, every Markdown link, remote non-attachment images.

### Which URLs are this organization's attachments (one function, `attachmentFetchUrl`)

Given an image `src` and the page's organization `org` (case-insensitive), return the URL to
fetch, or null:

- `https://dev.azure.com/{org}/{rest}` → itself;
- `https://{org}.visualstudio.com/{rest}` → `https://dev.azure.com/{org}/{rest}` (legacy host;
  the client allows only `dev.azure.com`, and so does the CSP's `connect-src`);
- `{rest}` must match `(^|/)_apis/git/repositories/[^/]+/pullRequests/\d+/attachments/[^/]+$`
  (an optional project segment before `_apis`), with no `..` segment, `https:` only, no
  user info, no port. Its query is dropped (the client adds `api-version`).
- Anything else → null (stays a link).

## Current state

- **Rendering**: `apps/web/src/components/markdown.tsx`. Raw HTML shows as text
  (`remarkHtmlAsText`), `urlTransform` keeps only `http(s)`, `mailto` and `#`. Every image is
  a link (lines 104–126 and the `img` component):

  ```tsx
  // Images on Azure DevOps need an authenticated request (and the page's policy allows
  // no remote images), so every image is shown as a link to it.
  img: ({ src, alt }) => <MarkdownImage src={src} alt={alt} />,
  ```

  Labels: `t.common.markdown.image` ("Image") and `namedImage(alt)` ("Image: {alt}") in
  `apps/web/src/i18n/messages/common.tsx`. Tests: `apps/web/src/components/markdown.test.ts`.
  `<Markdown>` users: `thread-card.tsx:186` (comments), `composer.tsx:312` (Preview),
  `overview-view.tsx:364` (description), `summary-card.tsx:236` (AI summary).
- **Composer**: `apps/web/src/features/pr-review/components/composer.tsx`. `Composer` takes
  `drafts`, `draftKey`, `busy`, `problem`, `onSubmit`, `secondary`, … and knows nothing about
  the pull request. Text edits go through `applyToTextarea(textarea, next)` (keeps undo).
  Paste today (line 223):

  ```tsx
  const onPaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData('text/plain')
    const next = pasteLink(editState(event.currentTarget), pasted)
    if (next === null) return
    event.preventDefault()
    applyToTextarea(event.currentTarget, next)
  }
  ```

  `send` refuses when `busy || empty`. Used by `new-thread-composer.tsx:47`,
  `thread-card.tsx:216` (reply) and `:348` (edit), `overview-view.tsx:549` (pull request
  comment). All four sit under a `ReviewProvider`; `useReview()` returns the controller.
- **Toolbar**: `components/markdown-toolbar.tsx`, `ToolbarAction = WrapAction | LineAction | 'code-block' | 'link' | 'suggestion'`;
  buttons are `IconButton`s with names and shortcut titles.
- **Review controller**: `apps/web/src/features/pr-review/review-controller.tsx`.
  `useReviewController({ scope, … })`, where `scope: FilesScope` has `organization`, `project`,
  `repositoryId`, `pullRequestId`. Writes use `clientFor(scope.organization)` (line 207).
  `describe(error)` maps errors through `write-errors.ts` (`describeWriteError`).
- **Client**: `packages/azure-devops/src/client.ts`.
  - Credentials go only to `https://dev.azure.com` and `https://app.vssps.visualstudio.com`
    (`ALLOWED_ORIGINS`).
  - A request with `url` must be on that list.
  - `api-version` is added when missing (default `7.1`).
  - POSTs are sent once.
  - The body is always a string: `typeof request.body === 'string' && contentType !== 'application/json' ? request.body : JSON.stringify(request.body)`.
    Binary bodies are not supported yet.
  - `client.binary(request)` returns `{ status, headers, data: ArrayBuffer }`.
  - Model for a package call: `createThread` in `packages/azure-devops/src/threads.ts:386`
    (`client.json({ method: 'POST', path, body })`, then `parseResponse(Schema, data, 'thread')`
    with valibot).
  - Model for a binary read: `getBlobBytes` in `content.ts`.
- **Session**: `apps/web/src/lib/azure-devops.ts` `clientFor(org, { keepSessionOnUnauthorized })`.
  Plan 013 found that Azure DevOps refuses a write from a read-only credential with **401 and
  no CORS headers**, so the browser sees a network error. Writes that a valid sign-in may be
  refused use `keepSessionOnUnauthorized: true`, so a refusal never signs the reviewer out.
- **Page context**: `apps/web/src/features/pull-request/pull-request-layout.tsx` provides
  `usePullRequestPage()` with `location.organization` for every pull request tab.
- **CSP** (`apps/cli/src/server.ts:63-64`): `connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com`,
  `img-src 'self' data: blob:`. Both already allow this plan; do not change the CSP.
- **e2e mock**: `apps/web/e2e/support/mock-azure-devops.ts`. Non-GET requests are parsed with
  `request.postDataJSON()` (line 292), which throws on binary bodies, and recorded in
  `mock.writes` by `write()` (line 762). Pasting is tested by dispatching a `ClipboardEvent`
  with a `DataTransfer` (`e2e/suggestions.spec.ts:236-244`).

### Azure DevOps facts

| Fact | Status |
| --- | --- |
| Create: `POST …/pullRequests/{id}/attachments/{fileName}?api-version=7.1`, body `application/octet-stream`, answers `201`/`202` with an `Attachment` (`url`, `id`, `displayName`, `author`, `contentHash`, `createdDate`, `_links`). Get: same path, `GET`, answers the raw bytes. Scopes: Create `vso.code_write`, Get `vso.code`. No size limit or name rules documented | Microsoft Learn, "Pull Request Attachments" 7.1, read 2026-11-29 |
| CORS preflight from `http://127.0.0.1:4799` for `POST` and `GET` with `authorization,content-type,x-tfs-fedauthredirect` on that path: `200`, `access-control-allow-origin: *`, methods include `POST`, headers allowed | `curl -X OPTIONS`, no credential, `skox00` PR 32, 2026-11-29 |
| **W1**: Create answers `201` with `url` = `https://dev.azure.com/{org}/{projectId}/_apis/git/repositories/{repositoryId}/pullRequests/{id}/attachments/{fileName}` (ids, not names; `dev.azure.com` even for a legacy-hosted organization). `attachmentFetchUrl` accepts it as is | Live, `skox00` PR 32 (abandoned), PAT, 2026-11-29 |
| **W2**: a `fileName` that already exists answers `400` `ArgumentException` "The attachment with file name '…' already exists." (with CORS headers). Unique names avoid it | Live, same day |
| **W3**: an authenticated `GET` of that `url` with an `Origin` answers `200`, `Content-Type: image/png`, `access-control-allow-origin: *`, the uploaded bytes unchanged (any `Accept`). The legacy host without a credential answers `302` | Live, same day |
| **W4**: the Azure DevOps web UI writes plain Markdown, `![image.png](https://{org}.visualstudio.com/{projectId}/_apis/git/repositories/{repositoryId}/pullRequests/{id}/attachments/image.png) ` — on the **legacy host** for a legacy organization, named `image.png`. `attachmentFetchUrl` rewrites it to `dev.azure.com`, which serves it with the credential | Live, owner pasted a screenshot on PR 32, same day |

### Design rules that apply (from `.factory/design/DESIGN.md`)

- "Use tokens, not literal colors." "13px for dense UI … Metadata, counts, hints: 12px, `muted`."
- "Every icon-only control has a name and a tooltip; focus is visible (2px `accent`)."
- "Inside virtualized components (tree, diff) change colors only, never sizes." This is why the
  thumbnail frame has a fixed height (decision 7).

## Commands you will need

Run from the repository root.

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install (the worktree may have no `node_modules`) | `bun install` | exit 0, `bun.lock` unchanged |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint + format | `bun run lint` (fix with `bun run lint:fix`; it also reformats unrelated JSON/Markdown, so restore files outside scope afterwards) | exit 0 |
| Unit tests | `bun run test` | all pass |
| Package tests | `cd packages/azure-devops && bun test` | all pass |
| Browser install (once) | `bunx playwright install chromium` | exit 0 |
| Browser tests | `bun run e2e` | all pass (builds the e2e bundle first) |
| One spec, repeated | `cd apps/web && bunx playwright test e2e/images.spec.ts --repeat-each 3` (after `bun run e2e` built the bundle) | all pass |
| Package check | `bun run pack:check` | passes |

## Implementation rules relevant to this plan

- **Two pure owners of the rules.** `apps/web/src/features/pr-review/images.ts` (pure, tested):
  `detectImageType(bytes: Uint8Array): ImageType | null` (magic bytes: PNG `89 50 4E 47 0D 0A 1A 0A`,
  JPEG `FF D8 FF`, GIF `47 49 46 38`, WebP `52 49 46 46 ?? ?? ?? ?? 57 45 42 50`),
  `MAX_IMAGE_BYTES = 10 * 1024 * 1024`, `attachmentName(original: string | null, type, random): string`,
  `uploadingLine(name)`, `imageMarkdown(alt, url)` (escapes `[`, `]` and `\` in alt). The URL
  rule (`attachmentFetchUrl(src, organization): string | null`) lives in
  `packages/azure-devops/src/attachments.ts`, because it is Azure DevOps URL knowledge.
- **Binary bodies in the client.** `RequestBase.body` also accepts `Uint8Array`,
  `ArrayBuffer` and `Blob`. These are passed to `fetch` unchanged, with `contentType`
  (required for them). Strings and JSON keep today's behavior byte for byte. Tests in
  `packages/azure-devops/src/client.test.ts`.
- **Package API** (`packages/azure-devops/src/attachments.ts`, exported from `index.ts`):

  ```ts
  /** https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-attachments/create */
  export async function createPullRequestAttachment(
    client: AzureDevOpsClient,
    { fileName, bytes, ...scope }: PullRequestScope & { fileName: string; bytes: Uint8Array },
  ): Promise<{ url: string }>   // POST, contentType 'application/octet-stream', valibot-parse `url`
  export function attachmentFetchUrl(src: string, organization: string): string | null
  export async function getAttachmentBytes(client: AzureDevOpsClient, url: string, signal?: AbortSignal): Promise<ArrayBuffer>
  ```

  `createPullRequestAttachment` refuses (throws `AzureDevOpsError('unexpected')`) a returned
  `url` that `attachmentFetchUrl` does not accept. Otherwise azdiffs would write a link it
  cannot draw (W1).
- **Upload client**: `clientFor(scope.organization, { keepSessionOnUnauthorized: true })`.
  A refused upload, including a 401 without CORS headers that the browser reports as a
  network failure, never discards the sign-in. Word a network failure on upload as
  "Azure DevOps refused or could not receive the upload"; with a PAT, name Code (Read & write).
- **Composer seam.** `Composer` gets one optional prop,
  `images?: { upload(file: { name: string | null; bytes: Uint8Array; type: ImageType }, signal: AbortSignal): Promise<string> }`.
  It resolves to the attachment `url`. When the prop is absent, no button shows and image
  paste/drop do nothing new. The four callers pass `review.uploadImage` from a new controller
  method, so `Composer` stays free of Azure DevOps. Uploads are aborted when the composer
  unmounts; then its placeholder line is left in the draft. That is acceptable, and the docs
  say how to remove it.
- **Placeholder bookkeeping.** Each upload has an id. Its placeholder line is unique because
  `{name}` is the unique attachment name from decision 5. The replacement searches the *current* textarea value for that exact line: the
  reviewer may have typed or moved it. If it is gone (deleted by the reviewer), insert nothing.
- **Image component.** `MarkdownImage` gets the organization from a new context
  `MarkdownImagesProvider` (`{ organization: string }`) in `components/markdown.tsx`, provided
  once in `PullRequestLayout`. Without the provider (inbox, summary), nothing changes.
  - Fetch with TanStack Query: key `['attachment-image', url]`, `staleTime: Infinity`,
    `gcTime` 10 min, `retry: retryAzureDevOps`.
  - Keep the bytes and the detected type in the cache. Create the `blob:` URL in the component
    and revoke it on unmount or URL change.
  - Bytes that are not one of the four types → the link (never `URL.createObjectURL` on them).
  - Use `clientFor(organization, { keepSessionOnUnauthorized: true })`: a refused image read
    never signs the reviewer out.
- **Strings** go in `apps/web/src/i18n/messages/review.tsx` (composer) and `common.tsx`
  (image) for `en`, `ptBR`, `es`; `Translation<typeof en>` makes a missing key a type error.
  Suggested English: `attachImage: 'Attach image'`, `attachImageTitle: 'Attach image (or paste or drop one)'`,
  `uploading: (name) => \`Uploading ${name}…\``, `uploadFailed: (name, reason) => …`,
  `notAnImage: (name) => …`, `imageTooLarge: (name) => …`, `openImage: (alt) => \`Open ${alt} in a new tab\``.
- Follow the files' style: comments explain why, messages from `useT()`, no literal colors,
  Biome formatting.

## Scope

**In scope**:
- `packages/azure-devops/src/client.ts`, `client.test.ts` (binary bodies).
- `packages/azure-devops/src/attachments.ts`, `attachments.test.ts` (create), `index.ts` (exports).
- `apps/web/src/features/pr-review/images.ts`, `images.test.ts` (create).
- `apps/web/src/features/pr-review/review-controller.tsx` (`uploadImage`).
- `apps/web/src/features/pr-review/components/composer.tsx`, `markdown-toolbar.tsx`,
  `new-thread-composer.tsx`, `thread-card.tsx` (pass `images`).
- `apps/web/src/features/pr-overview/components/overview-view.tsx` (pass `images`).
- `apps/web/src/components/markdown.tsx`, `markdown.test.ts`; an icon in
  `apps/web/src/components/ui/icons.tsx` if none fits.
- `apps/web/src/features/pull-request/pull-request-layout.tsx` (the provider).
- `apps/web/src/i18n/messages/review.tsx`, `common.tsx` (en, ptBR, es).
- `apps/web/e2e/support/mock-azure-devops.ts` (attachments POST/GET, binary bodies),
  `apps/web/e2e/images.spec.ts` (create).
- `docs/reviewing.md` ("Writing comments and suggestions"), `README.md` ("Comments and votes." bullet).
- `.factory/plans/README.md` (this plan's row).

**Out of scope** (do not touch):
- `apps/cli/src/server.ts` and its CSP: `blob:` images and `dev.azure.com` connections are
  already allowed. Widening `img-src` to remote hosts would leak who reads which pull request.
- `ALLOWED_ORIGINS` in the client: do not add `*.visualstudio.com`; rewrite the URL instead.
- `createThread`, `replyToThread`, edit, suggestions, Apply suggestion: the comment text is
  the only thing that carries the image.
- `apps/web/src/features/pr-summary/**`, the AI summary's prompt and card.
- Work item attachments (`_apis/wit/attachments/…`), image diffs (roadmap A7), deleting
  attachments, image resizing or compression, mention autocomplete and likes (rest of A6).
- The browser extension (`apps/extension`).

## Git workflow

- Work on the current branch unless the operator names another. Commit subjects are
  imperative sentences without a prefix ("Add whitespace filtering and review roadmap plans").
- Commit only if the operator asked. Do not push or open a pull request unless told to.

## Steps

### Step 0: Live check (needs the owner; do it first, it can change Step 2)

Ask the owner before any write. Use the owner's test organization `skox00`, pull request
https://skox00.visualstudio.com/teste/_git/teste/pullrequest/32 (the owner's own, no
reviewers). Use a PAT with **Code (Read & write)**, given through the private secret card
(file delivery), never in chat, and a throwaway config directory deleted afterwards.

1. Read only: the owner pastes one small image into a comment on PR 32 in the Azure DevOps web
   UI. Read that thread (`GET …/threads`) and record the comment's Markdown (W4).
2. With the owner's OK: `POST` one 1×1 PNG as `azdiffs-probe-<random>.png`. Record the status
   and the full `url` (W1). `POST` the same name again and record what happens (W2). From a
   page on `http://127.0.0.1:<port>`, or with curl plus a check of the response headers,
   `GET` the url with the credential. Record the status, `Content-Type` and
   `access-control-allow-origin` (W3).
3. Write the answers into this plan's "Azure DevOps facts" table with the date.

If the owner is not available, continue with Steps 1–5 against the mock. Report W1–W4 as
unverified and leave the plan row as `DONE — live check pending`.

### Step 1: The package

Binary bodies in `client.ts` (with tests), then `attachments.ts`: `createPullRequestAttachment`,
`getAttachmentBytes`, `attachmentFetchUrl` (with tests).

**Evidence**: `cd packages/azure-devops && bun test` → all pass.

### Step 2: Rendering

`MarkdownImagesProvider` and the inline `MarkdownImage` (decisions 6, 7) in `markdown.tsx`;
provide it in `PullRequestLayout`. Unit tests in `markdown.test.ts` for the parts that need no
fetch (an image outside the provider and an image of another host stay links).

### Step 3: Upload

`images.ts` (pure, with tests); `ReviewController.uploadImage`; the `images` prop, paste, drop,
toolbar button, placeholders and the send guard in `composer.tsx`; pass it from the four
callers; strings in three languages.

**Evidence**: `bun run typecheck` → exit 0; `bun run test` → all pass.

### Step 4: Browser tests

Mock and `e2e/images.spec.ts` (see the test plan).

### Step 5: Documentation and gates

- `docs/reviewing.md`, in "Writing comments and suggestions", add a short paragraph:
  - the three ways in, the accepted types and the 10 MB limit;
  - that the image is uploaded to the pull request at once and stays there even if the line
    or the comment is removed (as in Azure DevOps);
  - that images attached to the pull request show inline and others show as links;
  - that a PAT needs Code (Read & write) to upload.
- `README.md`, "Comments and votes." bullet: add "paste or drop images".
- Run every gate in "Commands you will need". Update the plan row.

## Test plan

**`packages/azure-devops/src/client.test.ts`** (model on its existing request-shape tests):
- a `Uint8Array` body is passed to `fetch` as the same bytes with the given `Content-Type`;
- an `ArrayBuffer` body and a `Blob` body are passed unchanged;
- a string body and an object body are unchanged (regression);
- a binary body without `contentType` throws before any request.

**`packages/azure-devops/src/attachments.test.ts`** (new; fake `fetch` as in `client.test.ts`):
- `createPullRequestAttachment` POSTs to
  `/{org}/{project}/_apis/git/repositories/{repo}/pullRequests/{id}/attachments/{fileName}?api-version=7.1`
  with `application/octet-stream`, and returns `url`;
- a response without `url`, or with a `url` `attachmentFetchUrl` rejects, throws;
- a file name with spaces or `#` is percent-encoded in the path.
- `attachmentFetchUrl`, table-driven:
  - accepted: `dev.azure.com/{org}/…` with and without the project segment, the org's case
    differing, and `{org}.visualstudio.com/…` rewritten to `dev.azure.com/{org}/…`;
  - its query dropped;
  - rejected: another organization, another host (`example.test`), `http:`, a port, user info,
    `..`, a `wit/attachments` URL, a `blobs` URL, `data:` and relative URLs.

**`apps/web/src/features/pr-review/images.test.ts`** (new; `bun:test`, hand-written bytes):
- `detectImageType` for each of the four types, for SVG text, for a PNG name with JPEG bytes
  (→ jpeg), and for an empty or short buffer;
- `attachmentName`: a normal name, a name with spaces and unicode, an empty name and `null`
  (→ `image-xxxxxx.png`), a 200-character name (cut to 40), and the extension coming from
  the type and not from the name;
- `imageMarkdown` escapes `]` in the alt text;
- the size limit boundary (exactly 10 MB accepted, one byte more refused).

**`apps/web/src/components/markdown.test.ts`**: an image outside `MarkdownImagesProvider` is a
link; inside it, an image of another organization or host is a link.

**`apps/web/e2e/images.spec.ts`** (new; copy `fileItem`, `open`, `commentOnLine` from
`e2e/review.spec.ts` and the `test.use({ viewport })` line). Mock: a `POST …/attachments/{name}`
records `{ name, bytes length, content type }` in a new `mock.attachments` list and answers
`201` with `url = https://dev.azure.com/{org}/{projectId}/_apis/git/repositories/{repoId}/pullRequests/1234/attachments/{name}`.
A `GET` of that path serves the stored bytes as `application/octet-stream`. Binary bodies must
not go through `postDataJSON`. Use a tiny hand-made PNG (a few dozen bytes) defined in the spec.

1. **Paste**: open a new-thread composer on line 31 of `src/client/retry.ts`, dispatch a
   `paste` with a `DataTransfer` holding a PNG `File` named `shot.png` and no text. The field
   first shows the uploading line, then `![shot.png](…/attachments/shot-xxxxxx.png)`. One
   upload is recorded with `application/octet-stream` and the PNG's length. Send → the thread
   POST body's content contains that Markdown.
2. **Inline**: the new thread shows an `<img>` with a `blob:` src and alt `shot.png` inside a
   frame whose height equals the placeholder's (measure before and after load). Pressing it
   opens a new page (`context.waitForEvent('page')`) whose URL starts with `blob:`.
3. **Send waits**: with the mock delaying the upload, `Cmd/Ctrl+Enter` sends nothing until
   the upload finished (`azureDevOps.writes` has no thread POST); after it finishes, one does.
4. **Refusals**: pasting an SVG file and a 10 MB + 1 byte PNG shows the two messages, sends no
   upload request, and leaves the text as it was.
5. **Failed upload**: the mock answers 403 once → the placeholder line is removed, "Could not
   upload shot.png: …" is shown, the rest of the text stays, and the sign-in is kept (the page
   still shows the diff, no sign-in prompt).
6. **Paste with text**: a `DataTransfer` with both a PNG file and `text/plain` pastes the text
   and uploads nothing.
7. **Drop and toolbar**: dropping a PNG on a reply field uploads it. The toolbar's "Attach image"
   button with `setInputFiles` on the file input uploads two files, giving two Markdown lines in
   the chosen order.
8. **Existing images**: add to the fixture threads one comment with an attachment image of this
   organization, one with `https://example.test/x.png` and one with the legacy
   `https://{org}.visualstudio.com/…` form. The first and third show inline (the third is
   fetched from `dev.azure.com`: assert the request URL). The second stays a link and no
   request goes to `example.test`.
9. **Overview**: the pull request comment composer on the Overview uploads too, and its
   description renders an attachment image inline.
10. `expect(problems.list).toEqual([])` at the end of each test, as the other specs do.

Gates: `bun run typecheck && bun run lint && bun run test && bun run e2e && bun run pack:check`.

## Done criteria

- [ ] Pasting, dropping or choosing a PNG/JPEG/GIF/WebP in each of the four composers uploads it
      to `…/pullRequests/{id}/attachments/{unique name}` and puts `![alt](url)` in the text (e2e 1, 7, 9).
- [ ] Send is impossible while an upload is in flight (e2e 3).
- [ ] SVG, other files and files over 10 MB are refused with no request (unit and e2e 4).
- [ ] A refused upload keeps the text and the sign-in (e2e 5).
- [ ] Images that are attachments of this organization's pull requests show inline through `blob:`
      URLs. Every other image stays a link, and no request goes to another host (e2e 2, 8).
- [ ] An inline image does not change its frame's height when it loads (e2e 2).
- [ ] `git diff --stat d540a32 -- apps/cli/src/server.ts apps/web/src/features/pr-summary`
      prints nothing.
- [ ] `ALLOWED_ORIGINS` is unchanged (`git diff d540a32 -- packages/azure-devops/src/client.ts`
      shows only the body change).
- [ ] `ptBR` and `es` have every new string; `bun run typecheck` exits 0.
- [ ] `bun run lint`, `bun run test`, `bun run e2e`, `bun run pack:check` exit 0, and the new
      spec passes three times in a row.
- [ ] W1–W4 are recorded from the live check, or reported as pending.
- [ ] `docs/reviewing.md` and the README bullet describe the feature.
- [ ] No file outside "In scope" is modified (`git status --short`).
- [ ] Plan row updated in `.factory/plans/README.md`.

## STOP conditions

- **W1: the returned `url` cannot be fetched from the browser** (another host than
  `dev.azure.com` / `{org}.visualstudio.com`, or a shape `attachmentFetchUrl` cannot map).
  Do not widen `ALLOWED_ORIGINS` or the CSP. Report the URL shape and wait for the owner.
- **W3: the authenticated GET has no CORS headers**, or answers HTML/JSON instead of bytes.
  Upload still works, but inline rendering does not. Report it. The fallback for the owner
  to choose is: ship upload only, with images left as links.
- **W4: Azure DevOps writes something other than Markdown image syntax** for pasted images
  (for example HTML `<img>`, which azdiffs shows as text). Report before changing
  `remarkHtmlAsText`: rendering raw HTML is a security decision.
- **The upload needs a change to the CSP, `ALLOWED_ORIGINS`, or the comment write functions.**
  Report first.
- **A refused upload signs the reviewer out** in any path you cannot fix with
  `keepSessionOnUnauthorized`. Never ship that.

A changed excerpt, a renamed helper or a failing test of your own is a reason to adapt and
recheck, not to stop.

## Maintenance notes

- **Reviewers should check**:
  - `attachmentFetchUrl` (the only gate between Markdown from other people and the
    reviewer's credential);
  - that `URL.createObjectURL` only ever receives bytes `detectImageType` accepted;
  - that every `blob:` URL is revoked.
- **Plan 016 (pending reviews)** stores comment text locally until it is published. Images
  are uploaded at paste time, so a pending comment already holds real attachment URLs. When
  the pending review is discarded, the uploaded images stay on the pull request, as in
  decision 8.
- **Later**: deleting an attachment when its line is removed before sending (the API has
  `DELETE …/attachments/{fileName}`), work item attachment images in descriptions, image diffs
  (roadmap A7), and a lightbox instead of a new tab.
- **Live check (2026-11-29)**: the built CLI with a PAT, headless Chromium, PR 32. The owner's
  pasted screenshot (760×1420, legacy-host URL) drew inline from a `blob:` URL in the 160px
  frame. Pasting a PNG uploaded it through the app, linked it, and Preview drew it; the comment
  was discarded, not sent. That run changed the thumbnail: small images keep their natural size
  centered in a frame at least 160px wide (they were stretched). Left on PR 32: attachments
  `azdiffs-probe-ghtf6s.png`, `live-check-3vavhx.png`, `live-check-zg47lo.png` (70 bytes each)
  and the owner's comment with `image.png`.
- **The 10 MB limit** is azdiffs' own (Azure DevOps documents none). If Step 0 finds a lower
  server limit, set `MAX_IMAGE_BYTES` to it.
