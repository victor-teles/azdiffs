# X

Upload the video to the post. Put the link in a reply to your own post: a post with an
external link gets less reach. Each post below fits in 280 characters.

## 1. Launch post

**When:** Tuesday 2027-01-12, 10:20 BRT, after the Hacker News post exists.
**Asset:** `demo.mp4`.

```
I review pull requests in Azure DevOps every day, so I built the review app I wanted.

npx azdiffs

→ your review queue in the terminal
→ keyboard-driven diff, comments, suggestions
→ merge conflicts resolved in the browser
→ runs on your computer, no hosted service
```

Reply 1:

```
Open source, MIT. It uses your own Azure CLI sign-in, and nothing is installed in the organization.

https://github.com/victor-teles/azdiffs
```

Reply 2 (only if the Hacker News post is doing well; never ask for votes):

```
Also answering questions on Hacker News today: Show HN: Azdiffs
```

`[confirm: "every day" must be true]`

## 2. The conflicts post

**When:** Thursday 2027-01-14, 14:00 BRT. **Asset:** `demo-conflicts.mp4`.

```
Merge conflict on an Azure DevOps pull request?

azdiffs resolves it in the browser, block by block: combine both changes, take one branch, or pick single lines.

The resolution is saved on the pull request. The source branch is not changed.
```

Reply:

```
Useful when a feature must merge into a shared dev branch without pulling dev into the feature.

npx azdiffs
https://github.com/victor-teles/azdiffs
```

## 3. The "how it works" post

**When:** Tuesday 2027-01-19, 10:00 BRT. **Asset:** `screenshot-files.png`.

```
"Is it safe to give a review tool my Azure DevOps token?"

How azdiffs handles it:

→ the server listens on 127.0.0.1 only
→ the token comes from your az login session and stays in memory
→ the page's CSP allows two destinations: that server and Azure DevOps
```

Reply:

```
The details, including how the local token endpoint is protected:
https://github.com/victor-teles/azdiffs/blob/main/docs/sign-in-and-security.md
```

## 4. Release post (template, one for each release)

**When:** the day of each release. **Asset:** a GIF of the change, under 15 seconds.

```
azdiffs <version>: <the one change a user notices, in plain words>.

<one sentence: why it helps during a review>

npx azdiffs@latest
```

Rules for this template:

- One change for each post. A list of five changes gets less attention than one GIF.
- Say what the user can do now, not what was implemented.
- When the change came from a user's report, thank the user by handle.

## Replies that are worth your time

Search X once a week for "Azure DevOps pull request" and "Azure DevOps PR". When
someone complains about the review page, answer the complaint first. Mention azdiffs
only when it solves that complaint, and say that you are the author.
