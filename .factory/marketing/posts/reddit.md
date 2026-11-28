# Reddit

One subreddit a day. Before each post, read the subreddit's rules on self-promotion on
that day; when the rules send projects to a weekly thread, post there. Say that you are
the author. Reddit readers answer better to a text post with a GIF than to a bare link.

## 1. r/azuredevops

**When:** Wednesday 2027-01-13, 11:00 BRT. **Asset:** `demo.gif`.

Title:

```
I built an open source app for keyboard-driven pull request review in Azure Repos
```

Text:

```markdown
I review pull requests in Azure DevOps every day and wanted a keyboard-driven way to do it, so I built azdiffs. It is free and MIT licensed, and I am the author.

**What it does**

- `npx azdiffs` lists the pull requests waiting for your review in the terminal. Pick one and it opens in a local web app.
- Diff with a file tree and "Viewed" marks, comments, votes, and suggested changes that the author can commit.
- Complete and auto-complete. It only offers what the branch policies allow and never bypasses a policy.
- Merge conflicts are resolved on the pull request, block by block. The source branch is not changed.

**How it signs in**

It runs on your computer and uses your Azure CLI session (`az login`) or a PAT. The browser calls the Azure DevOps REST API directly. There is no hosted service, and nothing is installed in the organization.

**Limits today**

- Azure DevOps Services only, no on-premises Server.
- Reviews assigned only to a team are not in the review queue yet.

Repository: https://github.com/victor-teles/azdiffs

What is missing for your team? I am most interested in setups where it fails: many projects, conditional access, unusual branch policies.
```

`[confirm: "every day" must be true]`

## 2. r/dotnet

**When:** Thursday 2027-01-14, 11:00 BRT. **Asset:** `demo.gif`.

The angle here is the team, not the tool: many .NET teams are on Azure DevOps.

Title:

```
For .NET teams on Azure DevOps: an open source app to review pull requests with the keyboard
```

Text:

```markdown
Many .NET teams keep their code in Azure Repos, and so does mine. I wanted a faster way to get through my review queue, so I built azdiffs. It is free, MIT licensed, and I am the author. It is written in TypeScript and runs with Node.js, so there is nothing to add to your solution.

- `npx azdiffs` shows the pull requests waiting for your review. Pick one and it opens in your browser.
- Diff, comments, suggested changes, votes, complete and auto-complete.
- Merge conflicts are resolved on the pull request, without changing the source branch.
- It runs locally with your `az login` session. No hosted service, nothing installed in the organization.

Not supported yet: Azure DevOps Server (on-premises).

Repository: https://github.com/victor-teles/azdiffs

If your team reviews in Azure DevOps, what slows you down most? I am deciding what to build next.
```

`[confirm: "and so does mine" must be true]`

## 3. r/devops

**When:** Thursday 2027-01-14, after r/dotnet, only if the rules allow project posts.
Otherwise use the weekly thread with the short version.

Short version:

```markdown
I built azdiffs, an open source (MIT) pull request review app for Azure DevOps. `npx azdiffs` lists your review queue and opens the pull request in a local web app: diff, comments, suggestions, complete, and merge conflict resolution on the pull request. It runs on your computer with your `az login` session; there is no hosted service. Azure DevOps Services only for now. I am the author. https://github.com/victor-teles/azdiffs
```

## 4. r/brdev, em português

**Quando:** terça, 08/12/2026, 12h, se as regras do dia permitirem divulgar projeto.
**Mídia:** `demo.gif`.

Título:

```
Fiz um app open source para revisar pull requests do Azure DevOps pelo teclado
```

Texto:

```markdown
Reviso PR no Azure DevOps todo dia e queria uma tela de revisão mais ágil, então fiz o azdiffs. É gratuito, tem licença MIT, e eu sou o autor.

- `npx azdiffs` lista no terminal os PRs que esperam sua revisão e abre o escolhido no navegador.
- Diff, comentários, sugestões de mudança, voto, completar e auto-complete.
- Conflito de merge se resolve no próprio PR, sem alterar a branch de origem.
- Roda na sua máquina com seu `az login`. Não tem serviço hospedado e não instala nada na organização. A interface está em português.

Ainda não funciona com Azure DevOps Server (on-premises).

Repositório: https://github.com/victor-teles/azdiffs

Quem usa Azure DevOps no trabalho: o que mais atrapalha na hora de revisar? Estou escolhendo o que fazer em seguida.
```

`[confirmar: "todo dia" é verdade]`

## After each post

- Answer every comment on the first day.
- When someone reports a problem, ask for the details and open the issue yourself, then
  link it in the thread.
- Do not post the same text again in another subreddit on the same day.
