# Reviewing pull requests

What azdiffs does in the browser: the inbox, comments and suggestions, completing a pull
request, resolving conflicts, and the AI summary.

A pull request opens on its **Overview** (description, discussion, reviewers, checks,
merge state, work items). The **Files** tab has the diff, comments and votes. The
**Commits** tab has each commit's own read-only diff. The **Conflicts** tab is shown
while the pull request conflicts with its target. `g o`, `g f`, `g c` and `g x` switch
tabs.

## The browser inbox

`npx azdiffs --web`, and the "Open azdiffs in the browser" entry of the terminal picker,
open the home page. For every saved organization it shows two tabs with counts:

- **To review**: active pull requests where you are a reviewer and not the author, in the
  same order as the terminal picker (the same code builds both).
- **Created by me**: your active pull requests, newest first, with the reviewers' votes.

Each row shows the title, `repository !id`, the author (To review) or the vote summary
(Created by me), the age, and badges for draft, conflicts and your own vote; it opens the
pull request's Overview. One filter box matches title, repository or id (`!1234`). An
organization with a saved default project starts on that project and offers "All
projects". Lists refresh when the window regains focus and every 2 minutes. When the
organization-wide list is refused, the first 25 projects by name are searched, four at a
time per list, and the inbox says "Showing the first 25 projects". `/{org}` shows one
organization (also for organizations that are not saved; they use the Azure CLI).

**Quick switcher** (`Cmd+K` on macOS, `Ctrl+K` elsewhere, or "Go to pull request" in the
header): type a title or an id to find a pull request from the inbox, or paste an Azure
DevOps pull request URL to open it. Up/Down move, Enter opens, Esc closes.

The page reads the saved organizations through `POST /api/settings` on the loopback
server: read-only, guarded by exactly the same checks as `POST /api/token`
([how the local token endpoint is protected](sign-in-and-security.md#how-the-local-token-endpoint-is-protected)), and it
answers organization names, default projects and sign-in methods only, never a
credential. Without the launch key the home page is the paste box alone.

## Hiding whitespace changes

**View options → Whitespace → Hide** (or `i` outside a text field) hides changes that are
only whitespace, in the Files tab and in commit diffs. Two lines count as the same when
they match after trimming both ends and turning every run of spaces or tabs into one
space. So a reindented line, trailing spaces, and a file converted from LF to CRLF are
hidden. `a=b` → `a = b` and an added blank line still show. A file whose changes are all
whitespace keeps its place in the tree; its card says "Only whitespace changed in this
file." and **Show changes** shows that file's changes.

An indentation change can change what the code means (Python, YAML, a Makefile). While
changes are hidden, the top bar shows a **Whitespace hidden** pill; press it to show them
again. Comments, suggestions and Apply suggestion always use the real lines and line
numbers. A thread on a hidden line is listed at the top of its file. The `+n −m` counts on
cards, in the tree and in the top bar follow the option; the Overview always counts every
change. The choice is remembered by this browser for every pull request.

## Syntax theme

**View options → Syntax theme** colors the code in the Files tab and in commit diffs.
Dark mode and light mode each keep their own theme, and the list shows the themes of the
mode your system is in now. The Pierre themes come first and keep azdiffs' code
background; every other theme (GitHub, Dracula, Nord, Solarized, and more) brings its own.
File headers, comments and the rest of the page keep azdiffs' colors, and added and
removed lines keep their green and red. The choice is remembered by this browser.

## Writing comments and suggestions

Every comment box (new thread, reply, edit, pull request comment) has a toolbar in its Write
tab. While typing, `Cmd` on macOS (`Ctrl` elsewhere) plus: `B` bold, `I` italic, `Shift+X`
strikethrough, `E` inline code, `K` link (inside a comment box it never opens the quick
switcher), `Shift+8` bulleted list, `Shift+7` numbered list, `Shift+.` quote, `G` suggest
change. A helper wraps the selection (again to remove it) or every selected line; pasting a
URL over selected text makes a link; Enter continues a list and Enter on an empty item ends
it. Undo and redo work as for typing. `Cmd/Ctrl+Enter` sends and Esc cancels.

**Suggestions** use Azure DevOps' own format, so they show and apply the same way in the
Azure DevOps web UI:

````
```suggestion
the new text of the commented line(s)
```
````

"Suggest change" (on a new thread or a reply anchored to lines of the new version; never the
old side, a whole file or the pull request itself) inserts that block with the lines' current
text, indentation included, ready to edit. An empty block deletes the lines. A suggestion
shows as a "Suggested change" box: the lines it replaces (−) and the suggestion (+), with Copy.

**Applying** is for the pull request's author, on an active pull request, in the Files view
showing all changes at the latest update, for a comment with exactly one suggestion (several
link to Azure DevOps instead). "Apply suggestion" asks for a commit message (default
`Apply suggestion from <reviewer>` and `Pull request #<id>, thread <id>`) and whether to
resolve the thread. azdiffs then reads the source branch's head; if it is not the commit on
screen it stops ("New commits were pushed to <branch>. Refresh to see them, then apply.").
It reads the file at that head; if the commented lines changed it stops. Otherwise it writes
one commit to the source branch (Pushes - Create, the whole file base64-encoded, keeping its
UTF-8 BOM, line endings and final line break; other encodings are refused), guarded by the
head it read, so a push that raced it is refused by Azure DevOps. Each confirmation sends at
most one push, never retried, and nothing is shown as committed before Azure DevOps answers.
Then the thread is resolved (if chosen) and the pull request refreshes; the commit is linked.
A PAT needs **Code: Read & write**.

**Images.** Paste an image into any comment box, drop an image file on it, or press **Attach
image** in its toolbar. PNG, JPEG, GIF and WebP are accepted, up to 10 MB each. Other files,
SVG included, are refused before anything is sent. The image is uploaded to the pull request
at once: an `![Uploading …]()` line holds its place, then becomes a Markdown image link, and
the comment cannot be sent until every upload has finished. If the clipboard also holds text
(copied spreadsheet cells, for example), the text is pasted instead. An uploaded image stays
on the pull request even if you delete its line or discard the comment, as in Azure DevOps.
If you leave a comment box while an image is uploading, its `Uploading` line stays in the
draft; delete it and attach the image again. Uploading needs **Code: Read & write** for a PAT.
A refused upload keeps your text and your sign-in.

Images attached to pull requests of the same organization show inline, as a thumbnail. Press
it to see the full image over the page; **Esc**, the close button or a press beside the image
closes it. To open it in a new tab instead, Cmd/Ctrl-press the thumbnail or use the preview's
**Open in a new tab** button. azdiffs reads them with your sign-in and draws only PNG,
JPEG, GIF and WebP. Every other image (another site, another organization) stays a link, and
the page never loads it.

## Completing a pull request

The **Merge** section of the Overview offers what the pull request's state allows:

| State                                              | Primary action                        | Also offered                              |
| -------------------------------------------------- | ------------------------------------- | ----------------------------------------- |
| No conflicts, no required check failing or running | **Complete**                          | Set auto-complete, Mark as draft, Abandon |
| A required check failing, running or waiting       | **Set auto-complete**                 | Mark as draft, Abandon                    |
| Conflicts                                          | **Resolve conflicts** (opens the tab) | Mark as draft, Abandon                    |
| Auto-complete already set (says by whom)           | **Cancel auto-complete**              | Abandon                                   |
| Draft                                              | **Publish**                           | Abandon                                   |
| Abandoned                                          | **Reactivate**                        |                                           |
| Completed                                          | none                                  |                                           |

Complete and Set auto-complete open a dialog: the merge type (only the types the target
branch's "Require a merge strategy" policy allows; all four when there is no such policy),
"Delete {source branch} after merging" (off by default, remembered per repository),
"Complete linked work items after merging" (only when work items are linked), and the
commit message (`Merged PR {id}: {title}`, for merge and squash). Completing is sent once
per confirmation and carries the source commit the dialog showed: if someone pushed since,
Azure DevOps refuses it and azdiffs says "New changes were pushed. Review them, then
complete." After the request is accepted the section shows "Completing…" and re-reads the
pull request every 2 seconds for up to 2 minutes, until it says "Merged into {target}" or
gives the reason it failed. Abandon and Mark as draft ask for confirmation; Publish and Reactivate do not. azdiffs
never offers to bypass branch policies, and Azure DevOps decides who may do what: a
refusal is shown as "Your account does not have permission to do this in {repository}."

## Editing a pull request

While a pull request is active, the Overview edits it in place. A completed or abandoned
pull request shows no edit controls.

- **Title.** The pencil next to the title opens a field. **Enter** saves, **Esc** cancels.
  A title cannot be empty, and line breaks become spaces.
- **Description.** **Edit** (or **Add a description**) opens the comment box with the
  Markdown source: the same toolbar, shortcuts, preview and pasted images. The draft is
  kept in this browser until you save or discard it, so a reload does not lose it. Azure
  DevOps keeps at most 4,000 characters: a count shows from 3,600, and over the limit
  **Save** is disabled. An empty description can be saved.
- **Changed meanwhile.** Before it saves the title or the description, azdiffs reads the
  pull request again. If someone else changed that field since you opened the editor,
  nothing is sent: the editor says so, **Show theirs** shows their text, and **Save mine
  anyway** replaces it.
- **Work items.** The link button in **Work items** searches the project: the work items
  assigned to you when the box is empty, an id (`4104` or `#4104`), or words of a title.
  Items already linked are marked and cannot be chosen. The remove button next to a work
  item unlinks it. Linking needs Work Items: Read & write; with a PAT that lacks it,
  azdiffs says so and you stay signed in.
- **Labels.** **Add a label** adds one (Azure DevOps creates it in the project when it is
  new); a label that is already there, in any case, is not sent again. The remove button
  on a label takes it off this pull request only.
- **Draft.** A draft's primary action is **Publish**. **Mark as draft** (in the merge menu)
  asks first, because Azure DevOps resets every reviewer's vote. It is not offered while
  auto-complete is set.

Each change is sent once, and shown only after Azure DevOps accepted it. A refused change
keeps your text in the editor with the reason.

## Resolving conflicts

When the pull request conflicts with its target, the **Conflicts** tab (`g x`, or **Resolve
conflicts** in the Merge section) lists the conflicted files: _To resolve_, _Resolved_, and
_Resolve in Azure DevOps_ (renames and file/folder conflicts, which azdiffs leaves to Azure
DevOps). A banner says where the work goes: resolutions are saved on the pull request and
used when Azure DevOps merges it into the target, so the source branch is never changed. This
is how a shared deployment branch (`dev`) can take a feature without the feature taking `dev`.

- **Both branches changed a file**: each conflicting block shows the two branches side by
  side, with what each one changed highlighted word by word (`o` adds the common original).
  Choose **Combine changes** (offered first when the branches changed different lines),
  **Use {branch}**, or **Use both**, tick single lines on either side, or **Edit result**.
  A live **Result** pane shows what the target gets, each line marked with its branch.
  `n`/`p` move between blocks, `1`/`2`/`3`/`c` decide, `⌘Z` undoes, `j`/`k` change file.
  **Take whole file** uses one branch's file as it is (dropping the other branch's changes
  to it), and **Edit file** edits the whole merged file.
- **Fill safe choices** (on a file, or _in all files_) pre-decides only the blocks one rule
  settles: edits on different lines are combined, a block where one branch only changed
  whitespace takes the other branch, and the same change with different whitespace keeps the
  target's. Filled blocks stay open and marked "Auto-filled" with the reason; one undo
  reverts them, and nothing is saved until Mark resolved. A line both branches changed
  differently is always left to you.
- **Deleted on one side, changed on the other**: two choices, _Keep the file_ or _Delete
  the file_, each saying what the target ends up with.
- Files that are not UTF-8 text or are larger than 8 MB: take one branch's file whole.

Choices are kept in the browser until **Mark resolved** (`⌘↵`) saves them, one request per
file, never retried. Before saving, azdiffs reads the pull request again: if new commits were
pushed it saves nothing and recalculates the conflicts (choices come back where the
conflicting lines are unchanged), and replacing a resolution someone else saved in the
meantime asks first. After the last file, azdiffs waits for Azure DevOps to merge again and
then offers **Complete**; with saved resolutions the completion dialog offers merge and
squash only, since rebase cannot keep them.

## AI summary

When Claude Code (`claude`) is installed and signed in, a pull request's Overview shows
a Summary card: what the pull request does and what deserves a closer look (possible
bugs, security, performance). Nothing runs until you click **Summarize changes**, and
the card says who receives the code (Anthropic for Claude Code). azdiffs sends the
latest update's diff (generated and binary files, very large files and anything past
300 KB are left out) to the local server, which runs the tool with no tools of its own
(no commands, files, web or MCP servers), the prompt on stdin, in an empty temporary
folder. Summaries are kept until azdiffs stops. Codex and GitHub Copilot CLI are not
offered yet: their command-line flags cannot yet guarantee a run without tools.
