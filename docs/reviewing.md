# Reviewing pull requests

What azdiffs does in the browser: the inbox, comments and suggestions, comparing updates and
screenshots, completing a pull request, resolving conflicts, the AI review, and the AI
summary.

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

## Comparing screenshots

When the description has two or more images that azdiffs can show (PNG, JPEG, GIF or WebP
attached to a pull request of the same organization), **Compare screenshots** appears under
it. The dialog shows two of them side by side, with their captions. Choose another image for
either side, **Swap sides**, or press an image to see it full size. An image used twice
counts once. Images in code examples and images from other sites are not offered.

The images are called A and B, not "before" and "after": the author uploaded them, and
azdiffs cannot tell which version of the code they show. **Discuss** opens a comment on the
pull request and sends nothing by itself.

## Reviewing only what changed since last time

A **review point** remembers which update you reviewed. In the Files tab, open **View
options** and press **Save review point**. It saves the update on screen, even when some files
are not marked Viewed (the number is shown first). It is a place to compare from, not a vote:
Azure DevOps does not learn about it.

After a new push, **Since my review · update N** (in **View options**, and next to **Review
changes** on the Overview) shows only the changes from that update to the latest one, with
the comments in place. **All changes** goes back to the full pull request. The point moves
only when you save it again, and **Clear** in View options removes it.

- **A rebase, a retarget or a force-push** after the saved update can bring changes of other
  work into the comparison. azdiffs warns you; use **All changes** when in doubt.
- **The saved update is gone**, or now has another commit: azdiffs says so and does not
  compare with it.
- **No files in the comparison** means that no file changed between those updates. It does
  not mean that earlier comments were addressed.

The point holds only the update's number and commit, and is kept in this browser, per pull
request and per Azure DevOps account. If the browser does not allow storage, the point lasts as
long as the tab, and View options says "This tab only".

## Copying feedback for a coding assistant

**Copy feedback**, in the Overview's Discussion, makes a prompt from the open threads you
choose, for an author who works with a coding assistant. Nothing is selected at first. The
dialog shows the exact text: a request to check each point before changing anything, the
repository, the pull request, the branch and the latest update, then each thread with the
position that Azure DevOps reports and its comments. Positions can be old, so the text says so.

azdiffs sends the text nowhere; **Copy prompt** puts it on your clipboard. It leaves out
resolved and deleted threads, drafts, and the names of the people who wrote. Read it before you
share it: comments can hold private details. If the discussion changes while the dialog is
open, you confirm the new text before you can copy. If the browser refuses the clipboard, the
text is selected for you to copy by hand.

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

## AI review and summary

With an AI tool installed and signed in, the Overview offers two buttons. Each click runs the
tool once, for that one thing:

- **Analyze changes** makes a review: the problems worth raising with the author, and what changed in behavior.
  A large pull request can take a few minutes; the tool is stopped after 5.
- **Summarize changes** writes what the pull request does and what deserves a closer look.

The tools are Claude Code (`claude`) and GitHub Copilot CLI (`copilot`, version 1.0.18 only).
Codex is not offered: its command-line flags cannot yet guarantee a run without tools.

### Choose the model

With Claude Code, a menu next to the buttons sets the model: **Default model**, **Opus**, **Sonnet** or
**Haiku**. **Default model** leaves the choice to Claude Code. This browser remembers your choice, and
it applies to the next run. Every review and summary names the model that made it.

Haiku is the smallest of the three. In our few test runs it backed fewer scenarios with a changed
line than Opus and Sonnet did. Copilot has no menu, because the version azdiffs
supports refused the models we tried.

### What is sent

Nothing runs until you click, and the card says who receives the code (Anthropic for Claude
Code, GitHub for Copilot). azdiffs sends the latest update's diff, with the names of the
repository and branches and the pull request's title and description, to the local server. The
server runs the tool with no tools of its own (no commands, files, web or MCP servers), in an
empty temporary folder. Comments, work items and images are not sent.

**Analyze changes** also sends the unchanged code of the changed files: the whole file when it fits,
else up to 40 lines around each change. With only the changed lines the tool would have to guess
what a type allows or whether a check already exists. It never sees files that did not change.

Generated and binary files, files with a very large diff and anything past 300 KB are left out.
The review names each file that was left out, with the reason. The summary says how many.

### The review

The review starts with the **problems**: at most five, the ones the code shows before the ones it
only suggests, the most serious first. Often there is none. Each problem is one example that you
can follow without opening the code:

- **Example**: how it starts, with names and numbers.
- **The steps**, with what the code holds at each one.
- **Should be** and **With this code**: the right result next to the wrong one.
- **Fix**: the smallest change that solves it. When it fits in place of the line, you see the code.

azdiffs keeps a problem only when the quoted line is really in the diff and the example is complete.

**Questions the code leaves open** are apart. Each one is a problem only if something outside this
code is so, and **Only if** says what. Check that first.

**What changed** lists every changed **behavior**. Open one to see:

- **A table of scenarios**: what happened before and what happens now. ✓ marks an improvement and
  ! a possible problem. A file name under a scenario leads to the changed line behind it. A
  scenario marked **Inferred** has no such line.
- **How to test** it.

The last row lists the files in no behavior, and says which ones the tool did not see.

### Tell the author what to change

Each problem has three actions:

- **Comment on the line** opens a comment with a suggested text. Edit it, then send it. azdiffs publishes
  it on that line at once. Nothing is published before you send it. When the fix is code for that
  line, the comment has it as a suggestion, which the author can commit.
- **View in code** opens the line in the Files tab.
- **Not a problem** sets the problem aside. **Reopen** brings it back.

After your first comment, the review offers **Copy feedback** and **Wait for author**, which is your
vote in Azure DevOps.

### Look inside a behavior

These views are closed until you ask for them:

- **Step by step** tells one example twice, before the change and after it, as things passing
  between a few people and parts of the product. **Previous**, **Next** and the arrow keys highlight
  one step. A behavior has no **Step by step** when the tool gave none that azdiffs could use.
- **Map** shows the changed files as connected steps ("calls", "supplies", "tests"). It is there
  when the tool found at least one connection. A large map scrolls sideways.
- **Files** lists the same files and connections as text.

### What the review does not prove

All of this is inferred from the changed files. The tool did not run the code, see the screenshots or read the
checks, so:

- A problem is a suggestion until you verify it, and a scenario can be wrong.
- "No problem found" does not mean that the change is safe.
- The connections do not prove how the program behaves when it runs.

### Guided review

**Start guided review** opens the Files tab with a **Guide** next to the **Tree**: the files in
the review's order, then every other changed file under **Other changes**, with the reason when it
was not analyzed. **Next unviewed** follows that order. The guide covers all changes of the latest
update, so a comparison since an earlier update shows the tree.

### How long results are kept

- **The review and what you set aside** stay in the memory of this page. They are gone when you reload it or
  close the tab, and about an hour after you leave the pull request. A new push, or an edit of the
  title or the description, needs a new analysis. Your comments stay in Azure DevOps, and a new
  analysis of the same update shows which lines you already commented on.
- **Summaries** are kept by the local server until azdiffs stops.

azdiffs saves neither to disk and puts neither into a link. A comment you edited and did not send is the
exception: it is a draft, and stays in this tab like any other until you send or discard it.
