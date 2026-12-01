import type { PullRequestStatus } from '@azdiffs/azure-devops'
import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

// The Conflicts tab. Branches are named by their short names (`feature`, `main`): they stay as
// they are in every language.

const enLines = (first: number, count: number) =>
  count <= 1 ? `Line ${first}` : `Lines ${first}–${first + count - 1}`

export const en = {
  /** Sidebar groups, also spoken before each file ("To resolve: "). */
  groups: {
    open: 'To resolve',
    resolved: 'Resolved',
    elsewhere: 'Resolve in Azure DevOps',
  },
  /** The conflict's kind, by branch names. */
  type: {
    editEdit: 'Both changed',
    addAdd: 'Added on both',
    editDelete: (source: string, target: string) => `Changed in ${source}, deleted in ${target}`,
    deleteEdit: (source: string, target: string) => `Deleted in ${source}, changed in ${target}`,
    rename1to2: 'Renamed differently on each side',
    rename2to1: 'Two files renamed to the same name',
    renameRename: 'Renamed on both sides',
    renameAdd: (source: string, target: string) => `Renamed in ${source}, added in ${target}`,
    addRename: (source: string, target: string) => `Added in ${source}, renamed in ${target}`,
    renameDelete: (source: string, target: string) => `Renamed in ${source}, deleted in ${target}`,
    deleteRename: (source: string, target: string) => `Deleted in ${source}, renamed in ${target}`,
    fileAndFolder: 'A file and a folder share this name',
    unreadable: 'A conflict azdiffs cannot read',
    /** `feature renamed it to a.ts, main to b.ts.` */
    renamedApart: (source: string, sourceName: string, target: string, targetName: string) =>
      `${source} renamed it to ${sourceName}, ${target} to ${targetName}.`,
  },
  /** A saved resolution. */
  resolution: {
    usedFile: (branch: string) => `Used ${branch}'s file`,
    merged: 'Merged content',
    keptFile: (branch: string) => `Kept the file, ${branch}'s version`,
    deletedFile: 'Deleted the file',
    keptName: (name: string) => `Kept the name ${name}`,
    keptBoth: 'Kept both files',
    resolved: 'Resolved',
    by: (name: string) => `by ${name}`,
  },
  /** A decided region, collapsed. */
  decision: {
    combine: 'Combined both changes',
    used: (branch: string) => `Used ${branch}`,
    both: (first: string) => `Used both, ${first} first`,
    lines: (count: number) => `Picked ${count} ${count === 1 ? 'line' : 'lines'}`,
    edited: 'Edited by hand',
  },
  /** Why "Fill safe choices" decided a block. */
  auto: {
    label: 'Auto-filled',
    differentLines: 'The branches changed different lines: combined',
    sameChange: (target: string) => `Same change on both; kept ${target}'s formatting`,
    formattingOnly: (dropped: string, kept: string) =>
      `${dropped} only changed whitespace here; used ${kept}`,
  },
  /** Why two changes cannot be combined. */
  combine: {
    noBase: 'No common version to combine from',
    sameLine: (line: number) => `Both changed line ${line}`,
    cannot: (reason: string) =>
      `Can't combine: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
  },
  /** "2 min ago", "3 h ago"; older dates are written as dates. */
  ago: {
    justNow: 'just now',
    minutes: (count: number) => `${count} min ago`,
    hours: (count: number) => `${count} h ago`,
  },
  page: {
    back: 'Back',
    sidebar: 'Conflicts',
    files: 'Conflicted files',
    loading: 'Loading the conflicts',
    notActiveTitle: 'Nothing to resolve',
    notActive: (status: PullRequestStatus) =>
      `This pull request is ${status}. Conflicts are resolved on active pull requests.`,
    notListedTitle: 'Azure DevOps lists no conflicts yet',
    notListed: (target: string) =>
      `It reports conflicts with ${target} but has not listed them. This can take a moment after a push.`,
    checkAgain: 'Check again',
    noneTitle: 'No conflicts',
    none: (source: string, target: string) => `${source} merges into ${target} without conflicts.`,
    banner: (target: ReactNode, source: ReactNode) => (
      <>
        Your resolutions go into the merge into {target} when this pull request completes. {source}{' '}
        isn't changed, so the same conflict can come back if it merges anywhere else.
      </>
    ),
    stale: (branch: string) =>
      `New commits were pushed to ${branch}. The conflicts were recalculated.`,
    resolvedCount: 'resolved',
    resolvedTitle: (resolved: number, total: number) =>
      `${resolved} of ${total} conflicted files resolved`,
    announceDone: 'File resolved. No conflicts left.',
    announceLeft: (count: number) =>
      `File resolved. ${count} ${count === 1 ? 'file' : 'files'} left.`,
  },
  fill: {
    all: 'Fill safe choices in all files',
    filling: 'Filling…',
    hint: 'Pre-fills only blocks one rule can decide. You review each file before saving.',
    nothing: 'Nothing safe to fill: every remaining conflict needs your choice.',
    filled: (filled: number, files: number, left: number) =>
      `Filled ${filled} ${filled === 1 ? 'block' : 'blocks'} in ${files} ${files === 1 ? 'file' : 'files'}. ${left === 0 ? 'Review them, then Mark resolved.' : `${left} ${left === 1 ? 'block is' : 'blocks are'} left to you.`}`,
    failed: 'Some file versions could not be loaded; nothing was filled for them.',
    one: (count: number) => `Fill safe choices (${count})`,
    oneTitle: 'Pre-fill the blocks one rule can decide; review them, then Mark resolved',
  },
  finish: {
    one: 'The conflict is resolved',
    all: (total: number) => `All ${total} conflicts resolved`,
    ready: (target: ReactNode) => (
      <>Azure DevOps merged again with your resolutions. No conflicts with {target}.</>
    ),
    waiting: 'Azure DevOps is merging again with your resolutions…',
    timedOut:
      'Azure DevOps has not finished merging again after two minutes. Check again in a moment.',
    failed: 'Azure DevOps could not merge with these resolutions.',
    complete: 'Complete',
    autoComplete: 'Set auto-complete',
    overview: 'Back to the Overview',
    mergeTypes: "Merge commit or squash only: rebase can't keep conflict resolutions.",
  },
  save: {
    signIn:
      'Azure DevOps did not accept the sign-in. Reload to sign in again; your choices are kept.',
    gone: 'Azure DevOps no longer lists this conflict. The list was reloaded.',
    unreachable: 'Could not reach Azure DevOps; nothing was saved. Your choices are kept.',
    refusedPat:
      'Azure DevOps refused the save without saying why, and nothing was saved. Your token can read this pull request but probably cannot write: a Personal Access Token needs Code (Read & write). Your choices are kept.',
    refused:
      'Azure DevOps refused the save without saying why, and nothing was saved. Your account may not be allowed to contribute to this pull request. Your choices are kept.',
    maybeSaved:
      'Could not reach Azure DevOps. The resolution may have been saved; the list was reloaded. Your choices are kept.',
    throttled: 'Azure DevOps is throttling requests. Your choices are kept; try again in a moment.',
    /** A general write error says the text is kept; here it is the choices. */
    textKept: 'Your text is kept',
    choicesKept: 'Your choices are kept',
    replaceTitle: (name: string) => `Replace ${name}'s resolution?`,
    replaceBody: (name: string, file: string, when: string | null, target: ReactNode) => (
      <>
        {name} resolved {file}
        {when === null ? '' : ` ${when}`} while you were working on it. Yours replaces theirs in the
        merge into {target}.
      </>
    ),
    keepTheirs: 'Keep theirs',
    replace: 'Replace with mine',
  },
  file: {
    mark: 'Mark resolved',
    saving: 'Saving…',
    next: (name: string) => `Next: ${name}`,
    keys: {
      regions: 'next / previous conflict',
      sides: 'use one side / both',
      line: 'pick line',
      files: 'files',
      all: 'all keys',
    },
    change: 'Change',
    unsupported:
      "azdiffs can't resolve this kind of conflict yet. Resolve it in Azure DevOps; the other files can still be resolved here.",
    openInAzureDevOps: 'Open in Azure DevOps',
    notLoaded: 'File versions did not load',
    notLoadedDetail: "The file's versions could not be loaded.",
    tryAgain: 'Try again',
    loading: 'Loading',
    loadingDetail: "Loading the file's versions",
    tooLarge: 'This file is larger than 8 MB, so it can only be taken whole.',
    notText: 'This file is not UTF-8 text, so it can only be taken whole.',
    showFile: 'Show the file',
    hideFile: 'Hide the file',
    chooseOne: 'Choose one',
    keepFile: 'Keep the file',
    keepFileDetail: (target: ReactNode, keeper: string) => (
      <>
        {target} keeps the file with {keeper}'s changes.
      </>
    ),
    deleteFile: 'Delete the file',
    deleteFileDetail: (deleter: string, keeper: string) =>
      `As ${deleter} did. ${keeper}'s changes to it are lost.`,
    keepOrDelete: 'Keep or delete the file',
    takeFile: (branch: string) => `Use ${branch}'s file`,
    whichVersion: 'Which version to keep',
    /** A lockfile or other generated file. */
    generated: (name: ReactNode) => (
      <>
        {name} is generated by a tool: choosing its conflicts one by one rarely gives a valid file.
      </>
    ),
    regenerate: (command: ReactNode, target: ReactNode, source: ReactNode) => (
      <>
        The reliable fix is on the branch: merge {target} into {source}, run {command}, and push.
        The conflict then goes away here.
      </>
    ),
    regenerateAny: (target: ReactNode, source: ReactNode) => (
      <>
        The reliable fix is on the branch: merge {target} into {source}, regenerate the file, and
        push. The conflict then goes away here.
      </>
    ),
    keepOne: "Or keep one branch's file as it is:",
    keepTargetDetail: (source: string) => `Leaves out ${source}'s changes to it.`,
    keepSourceDetail: (target: string) => `Leaves out ${target}'s newer changes to it.`,
    afterKeep: (target: ReactNode) => (
      <>Either way, regenerate it on {target} once this pull request completes.</>
    ),
    perConflict: 'Resolve conflict by conflict',
    /** A file each branch renamed differently, same content. */
    keepName: (name: string) => `Keep ${name}`,
    keepNameDetail: (target: ReactNode, path: ReactNode, branch: string) => (
      <>
        {target} gets the file at {path}, as {branch} named it.
      </>
    ),
    keepBoth: 'Keep both files',
    keepBothDetail: (target: ReactNode) => <>{target} gets two copies with the same content.</>,
    whichName: 'Which name to keep',
    renameWarning:
      'Anything that refers to the file by its old path (imports, configuration, scripts) may need updating.',
  },
  content: {
    left: (count: number) => `${count} ${count === 1 ? 'conflict' : 'conflicts'} left`,
    marker: (line: number) => `Line ${line} is a conflict marker`,
    wholeFile: 'Take whole file',
    wholeFileHeading: 'Drops the other side’s changes to this file',
    allLeft: 'Decide the rest',
    allLeftHeading: 'Every conflict left, in one step (undo reverts it)',
    restWith: (branch: string, count: number) =>
      `Use ${branch} for ${count === 1 ? 'the 1 left' : `all ${count} left`}`,
    showMore: (shown: number, total: number) => `Showing ${shown} of ${total} conflicts`,
    showMoreButton: 'Show more',
    clean: 'Merges cleanly',
    progress: (conflicts: number, decided: number) =>
      `${conflicts} ${conflicts === 1 ? 'conflict' : 'conflicts'} · ${decided} decided`,
    editFile: 'Edit file',
    decideFirst: 'Decide every conflict first',
    review: (target: string) => `Review what ${target} gets`,
    setAside: (count: number) =>
      count === 1
        ? '1 earlier choice no longer fits after new commits and was set aside.'
        : `${count} earlier choices no longer fit after new commits and were set aside.`,
    removedCleanly: (first: number, count: number, branch: string) =>
      `${enLines(first, count)} removed cleanly by ${branch}`,
    mergedCleanly: (first: number, count: number, branch: string) =>
      `${enLines(first, count)} merged cleanly from ${branch}`,
    identical: (count: number) => `${count} identical ${count === 1 ? 'line' : 'lines'}`,
    unchanged: (count: number) => `${count} unchanged ${count === 1 ? 'line' : 'lines'}`,
    showThem: ', show them',
    usingWhole: (branch: ReactNode) => <>Using {branch}'s whole file.</>,
    dropsOther: (other: string) =>
      `This drops ${other}'s changes to this file, including the ones that merged cleanly.`,
    perConflict: 'Choose per conflict instead',
    editorLabel: (marker: ReactNode) => (
      <>
        The whole merged file. Undecided conflicts show Git markers ({marker}); remove them before
        saving.
      </>
    ),
    editorMarker: (line: number) =>
      `Line ${line} is a conflict marker. Remove the markers to keep the edit.`,
    editorKeys: (enter: ReactNode, esc: ReactNode) => (
      <>
        {enter} keep · {esc} cancel
      </>
    ),
    cancel: 'Cancel',
    keepThisFile: 'Keep this file',
    editedByHand: 'Edited by hand',
    editedMarker: (line: number) => `· line ${line} is a conflict marker`,
    edit: 'Edit',
    discardEdit: 'Discard edit',
    reviewIntro: (target: ReactNode) => <>Changes to {target}'s version of this file.</>,
    unchangedFile: (target: string) => `The file stays as it is in ${target}.`,
    added: 'Added: ',
    removed: 'Removed: ',
  },
  region: {
    lines: enLines,
    resolve: (first: number, count: number) =>
      count <= 1 ? `Resolve line ${first}` : `Resolve lines ${first}–${first + count - 1}`,
    /** Spoken after the lines: `, conflict 2 of 3, resolved` */
    position: (index: number, count: number, resolved: boolean) =>
      `, conflict ${index} of ${count}${resolved ? ', resolved' : ''}`,
    change: 'Change',
    bothChanged: 'Both branches changed these lines',
    bothChangedTopic: (topic: ReactNode) => <>Both branches changed {topic}</>,
    differ: 'The two versions differ here',
    showOriginal: 'Show original',
    hideOriginal: 'Hide original',
    original: 'Original (before either branch)',
    originalEmpty: 'No lines (both branches added here)',
    sourceCaption: 'this pull request',
    targetCaption: 'target',
    result: 'Result',
    resultFor: (target: ReactNode) => <>what {target} gets</>,
    undo: 'Undo',
    resultEmpty: 'Choose above, pick lines, or edit. The result shows here.',
    removedLines: 'Removed these lines',
    pick: (branch: string, line: string) => `Pick from ${branch}: ${line}`,
    emptyLineName: 'empty line',
    emptyLine: '(empty line)',
    unchanged: 'unchanged',
    combine: 'Combine changes',
    recommended: 'recommended',
    combineName: 'Combine changes (recommended)',
    side: (branch: string) => `Use ${branch}`,
    sideName: (branch: string, full: string) => `Use ${branch} (${full})`,
    both: 'Use both',
    bothName: (first: string) => `Use both, ${first} first`,
    picked: (count: number) => `Picked lines · ${count}`,
    first: (branch: string) => `${branch} first`,
    editResult: 'Edit result',
    noLines: 'No lines: these lines are removed.',
    editorLabel: 'Result of this conflict',
    editorMarker: (line: number) => `Line ${line} is a conflict marker. Remove it to save.`,
    editorKeys: (enter: ReactNode, esc: ReactNode) => (
      <>
        {enter} save · {esc} cancel
      </>
    ),
    cancel: 'Cancel',
    applyResult: 'Use this result',
  },
  /** Result-line tags. */
  origin: {
    from: (branch: string) => `From ${branch}`,
    fromSpoken: (branch: string) => `from ${branch}: `,
    edited: 'Edited by hand',
    editedSpoken: 'edited: ',
    changedSpoken: 'changed: ',
  },
}

const ptLines = (first: number, count: number) =>
  count <= 1 ? `Linha ${first}` : `Linhas ${first}–${first + count - 1}`

const PT_STATUS: Readonly<Record<PullRequestStatus, string>> = {
  active: 'ativo',
  abandoned: 'abandonado',
  completed: 'concluído',
}

export const ptBR: Translation<typeof en> = {
  groups: {
    open: 'A resolver',
    resolved: 'Resolvidos',
    elsewhere: 'Resolver no Azure DevOps',
  },
  type: {
    editEdit: 'Alterado nos dois lados',
    addAdd: 'Adicionado nos dois lados',
    editDelete: (source, target) => `Alterado em ${source}, excluído em ${target}`,
    deleteEdit: (source, target) => `Excluído em ${source}, alterado em ${target}`,
    rename1to2: 'Renomeado com um nome diferente em cada lado',
    rename2to1: 'Dois arquivos renomeados com o mesmo nome',
    renameRename: 'Renomeado nos dois lados',
    renameAdd: (source, target) => `Renomeado em ${source}, adicionado em ${target}`,
    addRename: (source, target) => `Adicionado em ${source}, renomeado em ${target}`,
    renameDelete: (source, target) => `Renomeado em ${source}, excluído em ${target}`,
    deleteRename: (source, target) => `Excluído em ${source}, renomeado em ${target}`,
    fileAndFolder: 'Um arquivo e uma pasta têm este nome',
    unreadable: 'Um conflito que o azdiffs não consegue ler',
    renamedApart: (source, sourceName, target, targetName) =>
      `${source} renomeou para ${sourceName}, ${target} para ${targetName}.`,
  },
  resolution: {
    usedFile: (branch) => `Ficou o arquivo de ${branch}`,
    merged: 'Conteúdo combinado',
    keptFile: (branch) => `Ficou o arquivo, na versão de ${branch}`,
    deletedFile: 'Arquivo excluído',
    keptName: (name) => `Ficou o nome ${name}`,
    keptBoth: 'Ficaram os dois arquivos',
    resolved: 'Resolvido',
    by: (name) => `por ${name}`,
  },
  decision: {
    combine: 'Alterações dos dois lados combinadas',
    used: (branch) => `Ficou a versão de ${branch}`,
    both: (first) => `Ficaram as duas versões, ${first} primeiro`,
    lines: (count) => (count === 1 ? '1 linha escolhida' : `${count} linhas escolhidas`),
    edited: 'Editado à mão',
  },
  auto: {
    label: 'Preenchido automaticamente',
    differentLines: 'As branches alteraram linhas diferentes: combinadas',
    sameChange: (target) => `A mesma alteração nos dois lados; ficou a formatação de ${target}`,
    formattingOnly: (dropped, kept) =>
      `${dropped} só mudou espaços em branco aqui; ficou a versão de ${kept}`,
  },
  combine: {
    noBase: 'Não há versão em comum para combinar',
    sameLine: (line) => `As duas alteraram a linha ${line}`,
    cannot: (reason) => `Não dá para combinar: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
  },
  ago: {
    justNow: 'agora mesmo',
    minutes: (count) => `há ${count} min`,
    hours: (count) => `há ${count} h`,
  },
  page: {
    back: 'Voltar',
    sidebar: 'Conflitos',
    files: 'Arquivos em conflito',
    loading: 'Carregando os conflitos',
    notActiveTitle: 'Nada a resolver',
    notActive: (status) =>
      `Este pull request está ${PT_STATUS[status]}. Os conflitos são resolvidos em pull requests ativos.`,
    notListedTitle: 'O Azure DevOps ainda não lista os conflitos',
    notListed: (target) =>
      `Ele indica conflitos com ${target}, mas ainda não os listou. Isso pode levar um instante depois de um push.`,
    checkAgain: 'Verificar de novo',
    noneTitle: 'Nenhum conflito',
    none: (source, target) => `O merge de ${source} em ${target} não tem conflitos.`,
    banner: (target, source) => (
      <>
        Suas resoluções entram no merge para {target} quando este pull request for concluído.{' '}
        {source} não muda, então o mesmo conflito pode voltar em um merge dela com outra branch.
      </>
    ),
    stale: (branch) => `Chegaram novos commits em ${branch}. Os conflitos foram recalculados.`,
    resolvedCount: 'resolvidos',
    resolvedTitle: (resolved, total) => `${resolved} de ${total} arquivos em conflito resolvidos`,
    announceDone: 'Arquivo resolvido. Não há mais conflitos.',
    announceLeft: (count) =>
      count === 1
        ? 'Arquivo resolvido. Falta 1 arquivo.'
        : `Arquivo resolvido. Faltam ${count} arquivos.`,
  },
  fill: {
    all: 'Preencher escolhas seguras em todos os arquivos',
    filling: 'Preenchendo…',
    hint: 'Só preenche os blocos que uma regra consegue decidir. Você revisa cada arquivo antes de salvar.',
    nothing: 'Nada para preencher com segurança: os conflitos restantes dependem da sua escolha.',
    filled: (filled, files, left) => {
      const blocks = filled === 1 ? '1 bloco preenchido' : `${filled} blocos preenchidos`
      const where = files === 1 ? '1 arquivo' : `${files} arquivos`
      const rest =
        left === 0
          ? 'Revise e depois clique em Marcar como resolvido.'
          : left === 1
            ? 'Falta 1 bloco para você decidir.'
            : `Faltam ${left} blocos para você decidir.`
      return `${blocks} em ${where}. ${rest}`
    },
    failed: 'Algumas versões de arquivo não carregaram; nada foi preenchido nelas.',
    one: (count) => `Preencher escolhas seguras (${count})`,
    oneTitle:
      'Preenche os blocos que uma regra consegue decidir; revise e depois clique em Marcar como resolvido',
  },
  finish: {
    one: 'O conflito foi resolvido',
    all: (total) => `Todos os ${total} conflitos foram resolvidos`,
    ready: (target) => (
      <>O Azure DevOps refez o merge com as suas resoluções. Nenhum conflito com {target}.</>
    ),
    waiting: 'O Azure DevOps está refazendo o merge com as suas resoluções…',
    timedOut:
      'O Azure DevOps não terminou o novo merge depois de dois minutos. Verifique de novo daqui a pouco.',
    failed: 'O Azure DevOps não conseguiu fazer o merge com essas resoluções.',
    complete: 'Concluir',
    autoComplete: 'Ativar conclusão automática',
    overview: 'Voltar para a Visão geral',
    mergeTypes: 'Só merge commit ou squash: o rebase não preserva resoluções de conflito.',
  },
  save: {
    signIn:
      'O Azure DevOps não aceitou o login. Recarregue a página para entrar de novo; suas escolhas foram mantidas.',
    gone: 'O Azure DevOps não lista mais este conflito. A lista foi recarregada.',
    unreachable:
      'Não foi possível acessar o Azure DevOps; nada foi salvo. Suas escolhas foram mantidas.',
    refusedPat:
      'O Azure DevOps recusou o salvamento sem dizer o motivo, e nada foi salvo. Seu token consegue ler este pull request, mas provavelmente não pode escrever: um Personal Access Token precisa de Code (Read & write). Suas escolhas foram mantidas.',
    refused:
      'O Azure DevOps recusou o salvamento sem dizer o motivo, e nada foi salvo. Talvez sua conta não tenha permissão para contribuir com este pull request. Suas escolhas foram mantidas.',
    maybeSaved:
      'Não foi possível acessar o Azure DevOps. A resolução pode ter sido salva; a lista foi recarregada. Suas escolhas foram mantidas.',
    throttled:
      'O Azure DevOps está limitando as requisições. Suas escolhas foram mantidas; tente de novo daqui a pouco.',
    textKept: 'Seu texto foi mantido',
    choicesKept: 'Suas escolhas foram mantidas',
    replaceTitle: (name) => `Substituir a resolução de ${name}?`,
    replaceBody: (name, file, when, target) => (
      <>
        {name} resolveu {file}
        {when === null ? '' : ` ${when}`} enquanto você trabalhava nele. A sua substitui a existente
        no merge para {target}.
      </>
    ),
    keepTheirs: 'Manter a existente',
    replace: 'Substituir pela minha',
  },
  file: {
    mark: 'Marcar como resolvido',
    saving: 'Salvando…',
    next: (name) => `Próximo: ${name}`,
    keys: {
      regions: 'conflito seguinte / anterior',
      sides: 'usar um lado / os dois',
      line: 'escolher linha',
      files: 'arquivos',
      all: 'todas as teclas',
    },
    change: 'Alterar',
    unsupported:
      'O azdiffs ainda não resolve este tipo de conflito. Resolva no Azure DevOps; os outros arquivos podem ser resolvidos aqui.',
    openInAzureDevOps: 'Abrir no Azure DevOps',
    notLoaded: 'As versões do arquivo não carregaram',
    notLoadedDetail: 'Não foi possível carregar as versões do arquivo.',
    tryAgain: 'Tentar de novo',
    loading: 'Carregando',
    loadingDetail: 'Carregando as versões do arquivo',
    tooLarge: 'Este arquivo tem mais de 8 MB, então só pode ser usado inteiro.',
    notText: 'Este arquivo não é texto UTF-8, então só pode ser usado inteiro.',
    showFile: 'Mostrar o arquivo',
    hideFile: 'Ocultar o arquivo',
    chooseOne: 'Escolha uma opção',
    keepFile: 'Manter o arquivo',
    keepFileDetail: (target, keeper) => (
      <>
        {target} fica com o arquivo e as alterações de {keeper}.
      </>
    ),
    deleteFile: 'Excluir o arquivo',
    deleteFileDetail: (deleter, keeper) =>
      `Como fez ${deleter}. As alterações de ${keeper} nele se perdem.`,
    keepOrDelete: 'Manter ou excluir o arquivo',
    takeFile: (branch) => `Usar o arquivo de ${branch}`,
    whichVersion: 'Qual versão manter',
    generated: (name) => (
      <>
        {name} é gerado por uma ferramenta: escolher os conflitos um por um quase nunca dá um
        arquivo válido.
      </>
    ),
    regenerate: (command, target, source) => (
      <>
        O jeito certo é no branch: faça merge de {target} em {source}, rode {command} e faça push.
        Aí o conflito some daqui.
      </>
    ),
    regenerateAny: (target, source) => (
      <>
        O jeito certo é no branch: faça merge de {target} em {source}, gere o arquivo de novo e faça
        push. Aí o conflito some daqui.
      </>
    ),
    keepOne: 'Ou mantenha o arquivo de um dos branches como está:',
    keepTargetDetail: (source) => `Deixa de fora as alterações de ${source} nele.`,
    keepSourceDetail: (target) => `Deixa de fora as alterações mais novas de ${target} nele.`,
    afterKeep: (target) => (
      <>
        Nos dois casos, gere o arquivo de novo em {target} quando este pull request for concluído.
      </>
    ),
    perConflict: 'Resolver conflito por conflito',
    keepName: (name) => `Manter ${name}`,
    keepNameDetail: (target, path, branch) => (
      <>
        {target} recebe o arquivo em {path}, com o nome dado por {branch}.
      </>
    ),
    keepBoth: 'Manter os dois arquivos',
    keepBothDetail: (target) => <>{target} recebe duas cópias com o mesmo conteúdo.</>,
    whichName: 'Qual nome manter',
    renameWarning:
      'O que se refere ao arquivo pelo caminho antigo (imports, configuração, scripts) pode precisar de ajuste.',
  },
  content: {
    left: (count) => (count === 1 ? 'Falta 1 conflito' : `Faltam ${count} conflitos`),
    marker: (line) => `A linha ${line} é um marcador de conflito`,
    wholeFile: 'Usar o arquivo inteiro',
    wholeFileHeading: 'Descarta as alterações do outro lado neste arquivo',
    allLeft: 'Decidir o resto',
    allLeftHeading: 'Todos os conflitos restantes, de uma vez (desfazer reverte)',
    restWith: (branch, count) =>
      `Usar ${branch} ${count === 1 ? 'no que falta' : `nos ${count} que faltam`}`,
    showMore: (shown, total) => `Mostrando ${shown} de ${total} conflitos`,
    showMoreButton: 'Mostrar mais',
    clean: 'Merge sem conflitos',
    progress: (conflicts, decided) =>
      `${conflicts} ${conflicts === 1 ? 'conflito' : 'conflitos'} · ${decided} ${decided === 1 ? 'decidido' : 'decididos'}`,
    editFile: 'Editar arquivo',
    decideFirst: 'Decida todos os conflitos primeiro',
    review: (target) => `Revisar o que ${target} recebe`,
    setAside: (count) =>
      count === 1
        ? '1 escolha anterior não serve mais depois dos novos commits e foi deixada de lado.'
        : `${count} escolhas anteriores não servem mais depois dos novos commits e foram deixadas de lado.`,
    removedCleanly: (first, count, branch) =>
      `${ptLines(first, count)} ${count <= 1 ? 'removida' : 'removidas'} sem conflito por ${branch}`,
    mergedCleanly: (first, count, branch) =>
      `${ptLines(first, count)} ${count <= 1 ? 'veio' : 'vieram'} de ${branch} sem conflito`,
    identical: (count) => (count === 1 ? '1 linha idêntica' : `${count} linhas idênticas`),
    unchanged: (count) => (count === 1 ? '1 linha sem alteração' : `${count} linhas sem alteração`),
    showThem: ', mostrar',
    usingWhole: (branch) => <>Você escolheu o arquivo inteiro de {branch}.</>,
    dropsOther: (other) =>
      `Isso descarta as alterações de ${other} neste arquivo, inclusive as que entraram sem conflito.`,
    perConflict: 'Escolher por conflito',
    editorLabel: (marker) => (
      <>
        O arquivo inteiro após o merge. Os conflitos não decididos aparecem com marcadores do Git (
        {marker}); remova-os antes de salvar.
      </>
    ),
    editorMarker: (line) =>
      `A linha ${line} é um marcador de conflito. Remova os marcadores para manter a edição.`,
    editorKeys: (enter, esc) => (
      <>
        {enter} manter · {esc} cancelar
      </>
    ),
    cancel: 'Cancelar',
    keepThisFile: 'Manter este arquivo',
    editedByHand: 'Editado à mão',
    editedMarker: (line) => `· a linha ${line} é um marcador de conflito`,
    edit: 'Editar',
    discardEdit: 'Descartar edição',
    reviewIntro: (target) => <>Alterações na versão de {target} deste arquivo.</>,
    unchangedFile: (target) => `O arquivo fica como está em ${target}.`,
    added: 'Adicionada: ',
    removed: 'Removida: ',
  },
  region: {
    lines: ptLines,
    resolve: (first, count) =>
      count <= 1 ? `Resolver a linha ${first}` : `Resolver as linhas ${first}–${first + count - 1}`,
    position: (index, count, resolved) =>
      `, conflito ${index} de ${count}${resolved ? ', resolvido' : ''}`,
    change: 'Alterar',
    bothChanged: 'As duas branches alteraram estas linhas',
    bothChangedTopic: (topic) => <>As duas branches alteraram {topic}</>,
    differ: 'As duas versões são diferentes aqui',
    showOriginal: 'Mostrar original',
    hideOriginal: 'Ocultar original',
    original: 'Original (antes das duas branches)',
    originalEmpty: 'Nenhuma linha (as duas branches adicionaram aqui)',
    sourceCaption: 'este pull request',
    targetCaption: 'destino',
    result: 'Resultado',
    resultFor: (target) => <>o que {target} recebe</>,
    undo: 'Desfazer',
    resultEmpty: 'Escolha acima, marque linhas ou edite. O resultado aparece aqui.',
    removedLines: 'Removeu estas linhas',
    pick: (branch, line) => `Escolher de ${branch}: ${line}`,
    emptyLineName: 'linha vazia',
    emptyLine: '(linha vazia)',
    unchanged: 'sem alteração',
    combine: 'Combinar alterações',
    recommended: 'recomendado',
    combineName: 'Combinar alterações (recomendado)',
    side: (branch) => `Usar ${branch}`,
    sideName: (branch, full) => `Usar ${branch} (${full})`,
    both: 'Usar as duas',
    bothName: (first) => `Usar as duas, ${first} primeiro`,
    picked: (count) => `Linhas escolhidas · ${count}`,
    first: (branch) => `${branch} primeiro`,
    editResult: 'Editar resultado',
    noLines: 'Nenhuma linha: estas linhas são removidas.',
    editorLabel: 'Resultado deste conflito',
    editorMarker: (line) => `A linha ${line} é um marcador de conflito. Remova-o para salvar.`,
    editorKeys: (enter, esc) => (
      <>
        {enter} salvar · {esc} cancelar
      </>
    ),
    cancel: 'Cancelar',
    applyResult: 'Usar este resultado',
  },
  origin: {
    from: (branch) => `De ${branch}`,
    fromSpoken: (branch) => `de ${branch}: `,
    edited: 'Editada à mão',
    editedSpoken: 'editada: ',
    changedSpoken: 'alterado: ',
  },
}

const esLines = (first: number, count: number) =>
  count <= 1 ? `Línea ${first}` : `Líneas ${first}–${first + count - 1}`

const ES_STATUS: Readonly<Record<PullRequestStatus, string>> = {
  active: 'activa',
  abandoned: 'abandonada',
  completed: 'completada',
}

export const es: Translation<typeof en> = {
  groups: {
    open: 'Por resolver',
    resolved: 'Resueltos',
    elsewhere: 'Resolver en Azure DevOps',
  },
  type: {
    editEdit: 'Cambiado en ambos lados',
    addAdd: 'Agregado en ambos lados',
    editDelete: (source, target) => `Cambiado en ${source}, eliminado en ${target}`,
    deleteEdit: (source, target) => `Eliminado en ${source}, cambiado en ${target}`,
    rename1to2: 'Renombrado con un nombre distinto en cada lado',
    rename2to1: 'Dos archivos renombrados con el mismo nombre',
    renameRename: 'Renombrado en ambos lados',
    renameAdd: (source, target) => `Renombrado en ${source}, agregado en ${target}`,
    addRename: (source, target) => `Agregado en ${source}, renombrado en ${target}`,
    renameDelete: (source, target) => `Renombrado en ${source}, eliminado en ${target}`,
    deleteRename: (source, target) => `Eliminado en ${source}, renombrado en ${target}`,
    fileAndFolder: 'Un archivo y una carpeta tienen este nombre',
    unreadable: 'Un conflicto que azdiffs no puede leer',
    renamedApart: (source, sourceName, target, targetName) =>
      `${source} lo renombró a ${sourceName}, ${target} a ${targetName}.`,
  },
  resolution: {
    usedFile: (branch) => `Se usó el archivo de ${branch}`,
    merged: 'Contenido fusionado',
    keptFile: (branch) => `Se conservó el archivo, versión de ${branch}`,
    deletedFile: 'Se eliminó el archivo',
    keptName: (name) => `Se conservó el nombre ${name}`,
    keptBoth: 'Se conservaron ambos archivos',
    resolved: 'Resuelto',
    by: (name) => `por ${name}`,
  },
  decision: {
    combine: 'Se combinaron ambos cambios',
    used: (branch) => `Se usó la versión de ${branch}`,
    both: (first) => `Se usaron ambas versiones, ${first} primero`,
    lines: (count) => (count === 1 ? '1 línea elegida' : `${count} líneas elegidas`),
    edited: 'Editado a mano',
  },
  auto: {
    label: 'Completado automáticamente',
    differentLines: 'Las ramas cambiaron líneas distintas: combinadas',
    sameChange: (target) => `El mismo cambio en ambos lados; se conservó el formato de ${target}`,
    formattingOnly: (dropped, kept) =>
      `${dropped} solo cambió espacios en blanco aquí; se usó la versión de ${kept}`,
  },
  combine: {
    noBase: 'No hay una versión común para combinar',
    sameLine: (line) => `Ambas cambiaron la línea ${line}`,
    cannot: (reason) => `No se puede combinar: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
  },
  ago: {
    justNow: 'justo ahora',
    minutes: (count) => `hace ${count} min`,
    hours: (count) => `hace ${count} h`,
  },
  page: {
    back: 'Volver',
    sidebar: 'Conflictos',
    files: 'Archivos en conflicto',
    loading: 'Cargando los conflictos',
    notActiveTitle: 'Nada que resolver',
    notActive: (status) =>
      `Esta pull request está ${ES_STATUS[status]}. Los conflictos se resuelven en pull requests activas.`,
    notListedTitle: 'Azure DevOps todavía no muestra conflictos',
    notListed: (target) =>
      `Indica conflictos con ${target}, pero todavía no los muestra. Puede tardar un momento después de un push.`,
    checkAgain: 'Volver a comprobar',
    noneTitle: 'Sin conflictos',
    none: (source, target) => `${source} se fusiona en ${target} sin conflictos.`,
    banner: (target, source) => (
      <>
        Tus resoluciones van a la fusión en {target} cuando se complete esta pull request. {source}{' '}
        no cambia, así que el mismo conflicto puede volver si se fusiona en otro lugar.
      </>
    ),
    stale: (branch) => `Se enviaron nuevos commits a ${branch}. Los conflictos se recalcularon.`,
    resolvedCount: 'resueltos',
    resolvedTitle: (resolved, total) => `${resolved} de ${total} archivos en conflicto resueltos`,
    announceDone: 'Archivo resuelto. No quedan conflictos.',
    announceLeft: (count) =>
      count === 1
        ? 'Archivo resuelto. Queda 1 archivo.'
        : `Archivo resuelto. Quedan ${count} archivos.`,
  },
  fill: {
    all: 'Completar opciones seguras en todos los archivos',
    filling: 'Completando…',
    hint: 'Solo completa los bloques que una regla puede decidir. Revisas cada archivo antes de guardar.',
    nothing: 'No hay nada seguro que completar: cada conflicto restante necesita tu elección.',
    filled: (filled, files, left) => {
      const blocks = filled === 1 ? '1 bloque completado' : `${filled} bloques completados`
      const where = files === 1 ? '1 archivo' : `${files} archivos`
      const rest =
        left === 0
          ? 'Revísalos y luego usa Marcar como resuelto.'
          : left === 1
            ? 'Queda 1 bloque para ti.'
            : `Quedan ${left} bloques para ti.`
      return `${blocks} en ${where}. ${rest}`
    },
    failed: 'Algunas versiones de archivo no se pudieron cargar; no se completó nada en ellas.',
    one: (count) => `Completar opciones seguras (${count})`,
    oneTitle:
      'Completa los bloques que una regla puede decidir; revísalos y luego usa Marcar como resuelto',
  },
  finish: {
    one: 'El conflicto está resuelto',
    all: (total) => `Los ${total} conflictos están resueltos`,
    ready: (target) => (
      <>Azure DevOps volvió a fusionar con tus resoluciones. No hay conflictos con {target}.</>
    ),
    waiting: 'Azure DevOps está fusionando de nuevo con tus resoluciones…',
    timedOut:
      'Azure DevOps no terminó de fusionar de nuevo después de dos minutos. Vuelve a comprobar en un momento.',
    failed: 'Azure DevOps no pudo fusionar con estas resoluciones.',
    complete: 'Completar',
    autoComplete: 'Activar autocompletar',
    overview: 'Volver a la Vista general',
    mergeTypes: 'Solo merge commit o squash: el rebase no conserva las resoluciones de conflictos.',
  },
  save: {
    signIn:
      'Azure DevOps no aceptó el inicio de sesión. Recarga para iniciar sesión de nuevo; tus elecciones se conservan.',
    gone: 'Azure DevOps ya no muestra este conflicto. La lista se recargó.',
    unreachable:
      'No se pudo conectar con Azure DevOps; no se guardó nada. Tus elecciones se conservan.',
    refusedPat:
      'Azure DevOps rechazó el guardado sin decir por qué, y no se guardó nada. Tu token puede leer esta pull request, pero probablemente no puede escribir: un token de acceso personal (PAT) necesita Code (Read & write). Tus elecciones se conservan.',
    refused:
      'Azure DevOps rechazó el guardado sin decir por qué, y no se guardó nada. Puede que tu cuenta no tenga permiso para contribuir a esta pull request. Tus elecciones se conservan.',
    maybeSaved:
      'No se pudo conectar con Azure DevOps. Es posible que la resolución se haya guardado; la lista se recargó. Tus elecciones se conservan.',
    throttled:
      'Azure DevOps está limitando las solicitudes. Tus elecciones se conservan; reintenta en un momento.',
    textKept: 'Tu texto se conserva',
    choicesKept: 'Tus elecciones se conservan',
    replaceTitle: (name) => `¿Reemplazar la resolución de ${name}?`,
    replaceBody: (name, file, when, target) => (
      <>
        {name} resolvió {file}
        {when === null ? '' : ` ${when}`} mientras trabajabas en él. La tuya reemplaza a la
        existente en la fusión en {target}.
      </>
    ),
    keepTheirs: 'Conservar la existente',
    replace: 'Reemplazar por la mía',
  },
  file: {
    mark: 'Marcar como resuelto',
    saving: 'Guardando…',
    next: (name) => `Siguiente: ${name}`,
    keys: {
      regions: 'conflicto siguiente / anterior',
      sides: 'usar un lado / ambos',
      line: 'elegir línea',
      files: 'archivos',
      all: 'todas las teclas',
    },
    change: 'Cambiar',
    unsupported:
      'azdiffs todavía no puede resolver este tipo de conflicto. Resuélvelo en Azure DevOps; los demás archivos se pueden resolver aquí.',
    openInAzureDevOps: 'Abrir en Azure DevOps',
    notLoaded: 'Las versiones del archivo no se cargaron',
    notLoadedDetail: 'No se pudieron cargar las versiones del archivo.',
    tryAgain: 'Reintentar',
    loading: 'Cargando',
    loadingDetail: 'Cargando las versiones del archivo',
    tooLarge: 'Este archivo pesa más de 8 MB, así que solo se puede tomar completo.',
    notText: 'Este archivo no es texto UTF-8, así que solo se puede tomar completo.',
    showFile: 'Mostrar el archivo',
    hideFile: 'Ocultar el archivo',
    chooseOne: 'Elige una opción',
    keepFile: 'Conservar el archivo',
    keepFileDetail: (target, keeper) => (
      <>
        {target} conserva el archivo con los cambios de {keeper}.
      </>
    ),
    deleteFile: 'Eliminar el archivo',
    deleteFileDetail: (deleter, keeper) =>
      `Como hizo ${deleter}. Se pierden los cambios de ${keeper} en él.`,
    keepOrDelete: 'Conservar o eliminar el archivo',
    takeFile: (branch) => `Usar el archivo de ${branch}`,
    whichVersion: 'Qué versión conservar',
    generated: (name) => (
      <>
        {name} lo genera una herramienta: elegir sus conflictos uno por uno casi nunca da un archivo
        válido.
      </>
    ),
    regenerate: (command, target, source) => (
      <>
        Lo fiable es arreglarlo en la rama: haz merge de {target} en {source}, ejecuta {command} y
        haz push. Entonces el conflicto desaparece de aquí.
      </>
    ),
    regenerateAny: (target, source) => (
      <>
        Lo fiable es arreglarlo en la rama: haz merge de {target} en {source}, regenera el archivo y
        haz push. Entonces el conflicto desaparece de aquí.
      </>
    ),
    keepOne: 'O conserva el archivo de una rama tal como está:',
    keepTargetDetail: (source) => `Deja fuera los cambios de ${source} en él.`,
    keepSourceDetail: (target) => `Deja fuera los cambios más recientes de ${target} en él.`,
    afterKeep: (target) => (
      <>En ambos casos, regenéralo en {target} cuando este pull request se complete.</>
    ),
    perConflict: 'Resolver conflicto por conflicto',
    keepName: (name) => `Conservar ${name}`,
    keepNameDetail: (target, path, branch) => (
      <>
        {target} recibe el archivo en {path}, con el nombre que le dio {branch}.
      </>
    ),
    keepBoth: 'Conservar ambos archivos',
    keepBothDetail: (target) => <>{target} recibe dos copias con el mismo contenido.</>,
    whichName: 'Qué nombre conservar',
    renameWarning:
      'Lo que haga referencia al archivo por su ruta anterior (imports, configuración, scripts) puede necesitar cambios.',
  },
  content: {
    left: (count) => (count === 1 ? 'Queda 1 conflicto' : `Quedan ${count} conflictos`),
    marker: (line) => `La línea ${line} es un marcador de conflicto`,
    wholeFile: 'Tomar el archivo completo',
    wholeFileHeading: 'Descarta los cambios del otro lado en este archivo',
    allLeft: 'Decidir el resto',
    allLeftHeading: 'Todos los conflictos pendientes, de una vez (deshacer lo revierte)',
    restWith: (branch, count) =>
      `Usar ${branch} ${count === 1 ? 'en el que falta' : `en los ${count} que faltan`}`,
    showMore: (shown, total) => `Mostrando ${shown} de ${total} conflictos`,
    showMoreButton: 'Mostrar más',
    clean: 'Se fusiona sin conflictos',
    progress: (conflicts, decided) =>
      `${conflicts} ${conflicts === 1 ? 'conflicto' : 'conflictos'} · ${decided} ${decided === 1 ? 'decidido' : 'decididos'}`,
    editFile: 'Editar archivo',
    decideFirst: 'Decide todos los conflictos primero',
    review: (target) => `Revisar lo que recibe ${target}`,
    setAside: (count) =>
      count === 1
        ? '1 elección anterior ya no encaja tras los nuevos commits y se dejó de lado.'
        : `${count} elecciones anteriores ya no encajan tras los nuevos commits y se dejaron de lado.`,
    removedCleanly: (first, count, branch) =>
      `${esLines(first, count)} ${count <= 1 ? 'eliminada' : 'eliminadas'} sin conflictos por ${branch}`,
    mergedCleanly: (first, count, branch) =>
      `${esLines(first, count)} ${count <= 1 ? 'fusionada' : 'fusionadas'} sin conflictos desde ${branch}`,
    identical: (count) => (count === 1 ? '1 línea idéntica' : `${count} líneas idénticas`),
    unchanged: (count) => (count === 1 ? '1 línea sin cambios' : `${count} líneas sin cambios`),
    showThem: ', mostrarlas',
    usingWhole: (branch) => <>Elegiste el archivo completo de {branch}.</>,
    dropsOther: (other) =>
      `Esto descarta los cambios de ${other} en este archivo, incluidos los que se fusionaron sin conflictos.`,
    perConflict: 'Elegir por conflicto',
    editorLabel: (marker) => (
      <>
        El archivo fusionado completo. Los conflictos sin decidir muestran marcadores de Git (
        {marker}); quítalos antes de guardar.
      </>
    ),
    editorMarker: (line) =>
      `La línea ${line} es un marcador de conflicto. Quita los marcadores para conservar la edición.`,
    editorKeys: (enter, esc) => (
      <>
        {enter} conservar · {esc} cancelar
      </>
    ),
    cancel: 'Cancelar',
    keepThisFile: 'Conservar este archivo',
    editedByHand: 'Editado a mano',
    editedMarker: (line) => `· la línea ${line} es un marcador de conflicto`,
    edit: 'Editar',
    discardEdit: 'Descartar edición',
    reviewIntro: (target) => <>Cambios en la versión de {target} de este archivo.</>,
    unchangedFile: (target) => `El archivo queda como está en ${target}.`,
    added: 'Agregada: ',
    removed: 'Eliminada: ',
  },
  region: {
    lines: esLines,
    resolve: (first, count) =>
      count <= 1
        ? `Resolver la línea ${first}`
        : `Resolver las líneas ${first}–${first + count - 1}`,
    position: (index, count, resolved) =>
      `, conflicto ${index} de ${count}${resolved ? ', resuelto' : ''}`,
    change: 'Cambiar',
    bothChanged: 'Ambas ramas cambiaron estas líneas',
    bothChangedTopic: (topic) => <>Ambas ramas cambiaron {topic}</>,
    differ: 'Las dos versiones difieren aquí',
    showOriginal: 'Mostrar original',
    hideOriginal: 'Ocultar original',
    original: 'Original (antes de ambas ramas)',
    originalEmpty: 'Sin líneas (ambas ramas agregaron aquí)',
    sourceCaption: 'esta pull request',
    targetCaption: 'destino',
    result: 'Resultado',
    resultFor: (target) => <>lo que recibe {target}</>,
    undo: 'Deshacer',
    resultEmpty: 'Elige arriba, marca líneas o edita. El resultado aparece aquí.',
    removedLines: 'Eliminó estas líneas',
    pick: (branch, line) => `Elegir de ${branch}: ${line}`,
    emptyLineName: 'línea vacía',
    emptyLine: '(línea vacía)',
    unchanged: 'sin cambios',
    combine: 'Combinar cambios',
    recommended: 'recomendado',
    combineName: 'Combinar cambios (recomendado)',
    side: (branch) => `Usar ${branch}`,
    sideName: (branch, full) => `Usar ${branch} (${full})`,
    both: 'Usar ambas',
    bothName: (first) => `Usar ambas, ${first} primero`,
    picked: (count) => `Líneas elegidas · ${count}`,
    first: (branch) => `${branch} primero`,
    editResult: 'Editar resultado',
    noLines: 'Sin líneas: estas líneas se eliminan.',
    editorLabel: 'Resultado de este conflicto',
    editorMarker: (line) => `La línea ${line} es un marcador de conflicto. Quítalo para guardar.`,
    editorKeys: (enter, esc) => (
      <>
        {enter} guardar · {esc} cancelar
      </>
    ),
    cancel: 'Cancelar',
    applyResult: 'Usar este resultado',
  },
  origin: {
    from: (branch) => `De ${branch}`,
    fromSpoken: (branch) => `de ${branch}: `,
    edited: 'Editada a mano',
    editedSpoken: 'editada: ',
    changedSpoken: 'cambiado: ',
  },
}
