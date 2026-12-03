import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

export const en = {
  actions: {
    'resolve-conflicts': 'Resolve conflicts',
    complete: 'Complete',
    'set-auto-complete': 'Set auto-complete',
    'cancel-auto-complete': 'Cancel auto-complete',
    abandon: 'Abandon',
    reactivate: 'Reactivate',
    publish: 'Publish',
    'mark-draft': 'Mark as draft',
  },
  /** Why the actions are limited, in the merge section. */
  explanations: {
    draft: 'This is a draft. Publish it to ask for reviews and complete it.',
    you: 'you',
    someoneElse: 'someone else',
    autoCompleteSetBy: (who: string) =>
      `Auto-complete set by ${who}. It completes once every required check passes.`,
    conflicts: (target: string) => `This pull request conflicts with ${target}.`,
    filesConflict: (count: number, target: string) =>
      `${count} ${count === 1 ? 'file conflicts' : 'files conflict'} with ${target}.`,
    /** `Required checks: 1 failing, 1 not finished. …` (a zero count is left out). */
    requiredChecks: (failing: number, waiting: number) => {
      const parts = [
        failing > 0 ? `${failing} failing` : null,
        waiting > 0 ? `${waiting} not finished` : null,
      ].filter((part) => part !== null)
      return `Required checks: ${parts.join(', ')}. Auto-complete merges once they pass.`
    },
  },
  strategies: {
    noFastForward: 'Merge (no fast-forward)',
    squash: 'Squash commit',
    rebase: 'Rebase and fast-forward',
    rebaseMerge: 'Semi-linear merge',
  },
  /** How the summary sentence names each type: "Merge a into b with …". */
  strategyPhrases: {
    noFastForward: 'a merge commit (no fast-forward)',
    squash: 'a squash commit',
    rebase: 'rebase and fast-forward',
    rebaseMerge: 'a semi-linear merge',
  },
  dialog: {
    completeTitle: 'Complete pull request',
    autoCompleteTitle: 'Set auto-complete',
    completeNote: 'Merging cannot be undone.',
    autoCompleteNote: 'Azure DevOps completes the pull request once every required check passes.',
    mergeType: 'Merge type',
    resolutionsNote: "Rebase can't keep conflict resolutions, so it isn't offered.",
    noStrategy: (target: string) =>
      `The branch policy for ${target} allows only rebase, which can't keep conflict resolutions. Complete this pull request in Azure DevOps or resolve the conflicts in a branch instead.`,
    policyNote: (target: string, count: number) =>
      `The branch policy for ${target} allows ${count === 1 ? 'only this merge type' : 'only these merge types'}.`,
    deleteBranch: (branch: ReactNode) => <>Delete {branch} after merging</>,
    completeWorkItems: 'Complete linked work items after merging',
    commitMessage: 'Commit message',
    summary: (source: string, target: string, strategy: string) =>
      `Merge ${source} into ${target} with ${strategy}.`,
    sourceCommit: (commit: ReactNode) => <>Source commit {commit}</>,
    missingCommit:
      'Azure DevOps has not reported the source commit yet. Close this, wait a moment, and try again.',
    cancel: 'Cancel',
    completing: 'Completing…',
    setting: 'Setting…',
    completeMerge: 'Complete merge',
    setAutoComplete: 'Set auto-complete',
  },
  /** After Azure DevOps refused a completion because the source branch moved. */
  staleCommit: 'New changes were pushed. Review them, then complete.',
  failures: {
    conflicts: 'The merge has conflicts with the target branch.',
    failure: 'Azure DevOps could not merge the pull request.',
    rejectedByPolicy: 'A branch policy rejected the merge.',
    abandoned: 'The pull request was abandoned.',
  },
  status: {
    signInRejected:
      'Azure DevOps did not accept the sign-in; nothing was changed. Reload to sign in again.',
    completing: 'Completing…',
    mergedInto: (target: string) => `Merged into ${target}`,
    stillCompleting: 'Still completing — refresh to check.',
  },
  button: {
    menu: 'Merge actions',
    more: 'More merge actions',
    merge: 'Merge',
  },
  abandon: {
    title: (id: number) => `Abandon pull request #${id}?`,
    note: 'It closes without merging. You can reactivate it later.',
    cancel: 'Cancel',
    abandoning: 'Abandoning…',
    confirm: 'Abandon',
  },
  markDraft: {
    title: (id: number) => `Mark #${id} as draft?`,
    note: "Reviewers' votes are reset, and it cannot be completed until it is published again.",
    cancel: 'Cancel',
    working: 'Marking…',
    confirm: 'Mark as draft',
  },
}

export const ptBR: Translation<typeof en> = {
  actions: {
    'resolve-conflicts': 'Resolver conflitos',
    complete: 'Concluir',
    'set-auto-complete': 'Ativar conclusão automática',
    'cancel-auto-complete': 'Cancelar conclusão automática',
    abandon: 'Abandonar',
    reactivate: 'Reativar',
    publish: 'Publicar',
    'mark-draft': 'Marcar como rascunho',
  },
  explanations: {
    draft: 'Este pull request é um rascunho. Publique para pedir revisão e concluir.',
    you: 'você',
    someoneElse: 'outra pessoa',
    autoCompleteSetBy: (who) =>
      `Conclusão automática ativada por ${who}. O pull request é concluído quando todas as verificações obrigatórias passarem.`,
    conflicts: (target) => `Este pull request tem conflitos com ${target}.`,
    filesConflict: (count, target) =>
      `${count} ${count === 1 ? 'arquivo tem conflito' : 'arquivos têm conflitos'} com ${target}.`,
    requiredChecks: (failing, waiting) => {
      const parts = [
        failing > 0 ? `${failing} com falha` : null,
        waiting > 0 ? `${waiting} ${waiting === 1 ? 'pendente' : 'pendentes'}` : null,
      ].filter((part) => part !== null)
      return `Verificações obrigatórias: ${parts.join(', ')}. A conclusão automática faz o merge quando elas passarem.`
    },
  },
  strategies: {
    noFastForward: 'Merge (sem fast-forward)',
    squash: 'Squash commit',
    rebase: 'Rebase e fast-forward',
    rebaseMerge: 'Merge semilinear',
  },
  strategyPhrases: {
    noFastForward: 'um commit de merge (sem fast-forward)',
    squash: 'um squash commit',
    rebase: 'rebase e fast-forward',
    rebaseMerge: 'um merge semilinear',
  },
  dialog: {
    completeTitle: 'Concluir o pull request',
    autoCompleteTitle: 'Ativar conclusão automática',
    completeNote: 'Não dá para desfazer o merge.',
    autoCompleteNote:
      'O Azure DevOps conclui o pull request quando todas as verificações obrigatórias passarem.',
    mergeType: 'Tipo de merge',
    resolutionsNote: 'O rebase não mantém as resoluções de conflito, por isso não aparece aqui.',
    noStrategy: (target) =>
      `A política do branch ${target} só permite rebase, que não mantém as resoluções de conflito. Conclua este pull request no Azure DevOps ou resolva os conflitos em outro branch.`,
    policyNote: (target, count) =>
      `A política do branch ${target} só permite ${count === 1 ? 'este tipo de merge' : 'estes tipos de merge'}.`,
    deleteBranch: (branch) => <>Excluir {branch} depois do merge</>,
    completeWorkItems: 'Concluir os itens de trabalho vinculados depois do merge',
    commitMessage: 'Mensagem do commit',
    summary: (source, target, strategy) => `Merge de ${source} em ${target} com ${strategy}.`,
    sourceCommit: (commit) => <>Commit de origem {commit}</>,
    missingCommit:
      'O Azure DevOps ainda não informou o commit de origem. Feche esta janela, espere um pouco e tente de novo.',
    cancel: 'Cancelar',
    completing: 'Concluindo…',
    setting: 'Ativando…',
    completeMerge: 'Concluir o merge',
    setAutoComplete: 'Ativar conclusão automática',
  },
  staleCommit: 'Chegaram alterações novas. Revise e depois conclua.',
  failures: {
    conflicts: 'O merge tem conflitos com o branch de destino.',
    failure: 'O Azure DevOps não conseguiu fazer o merge do pull request.',
    rejectedByPolicy: 'Uma política de branch rejeitou o merge.',
    abandoned: 'O pull request foi abandonado.',
  },
  status: {
    signInRejected:
      'O Azure DevOps não aceitou o login e nada foi alterado. Recarregue a página para entrar de novo.',
    completing: 'Concluindo…',
    mergedInto: (target) => `Merge feito em ${target}`,
    stillCompleting: 'Ainda concluindo. Atualize a página para conferir.',
  },
  button: {
    menu: 'Ações de merge',
    more: 'Mais ações de merge',
    merge: 'Merge',
  },
  abandon: {
    title: (id) => `Abandonar o pull request #${id}?`,
    note: 'Ele é fechado sem merge. Você pode reativá-lo depois.',
    cancel: 'Cancelar',
    abandoning: 'Abandonando…',
    confirm: 'Abandonar',
  },
  markDraft: {
    title: (id) => `Marcar o #${id} como rascunho?`,
    note: 'Os votos dos revisores são zerados, e ele só pode ser concluído depois de publicado de novo.',
    cancel: 'Cancelar',
    working: 'Marcando…',
    confirm: 'Marcar como rascunho',
  },
}

export const es: Translation<typeof en> = {
  actions: {
    'resolve-conflicts': 'Resolver conflictos',
    complete: 'Completar',
    'set-auto-complete': 'Activar completado automático',
    'cancel-auto-complete': 'Cancelar completado automático',
    abandon: 'Abandonar',
    reactivate: 'Reactivar',
    publish: 'Publicar',
    'mark-draft': 'Marcar como borrador',
  },
  explanations: {
    draft: 'Esta pull request es un borrador. Publícala para pedir revisiones y completarla.',
    you: 'ti',
    someoneElse: 'otra persona',
    autoCompleteSetBy: (who) =>
      `Completado automático activado por ${who}. La pull request se completa en cuanto pasen todas las comprobaciones obligatorias.`,
    conflicts: (target) => `Esta pull request tiene conflictos con ${target}.`,
    filesConflict: (count, target) =>
      `${count} ${count === 1 ? 'archivo tiene conflictos' : 'archivos tienen conflictos'} con ${target}.`,
    requiredChecks: (failing, waiting) => {
      const parts = [
        failing > 0 ? `${failing} ${failing === 1 ? 'fallida' : 'fallidas'}` : null,
        waiting > 0 ? `${waiting} ${waiting === 1 ? 'pendiente' : 'pendientes'}` : null,
      ].filter((part) => part !== null)
      return `Comprobaciones obligatorias: ${parts.join(', ')}. El completado automático fusiona en cuanto pasen.`
    },
  },
  strategies: {
    noFastForward: 'Fusión (sin avance rápido)',
    squash: 'Commit con squash',
    rebase: 'Rebase y avance rápido',
    rebaseMerge: 'Fusión semilineal',
  },
  strategyPhrases: {
    noFastForward: 'un commit de fusión (sin avance rápido)',
    squash: 'un commit con squash',
    rebase: 'rebase y avance rápido',
    rebaseMerge: 'una fusión semilineal',
  },
  dialog: {
    completeTitle: 'Completar la pull request',
    autoCompleteTitle: 'Activar completado automático',
    completeNote: 'La fusión no se puede deshacer.',
    autoCompleteNote:
      'Azure DevOps completa la pull request en cuanto pasen todas las comprobaciones obligatorias.',
    mergeType: 'Tipo de fusión',
    resolutionsNote: 'El rebase no conserva las resoluciones de conflictos, así que no se ofrece.',
    noStrategy: (target) =>
      `La directiva de la rama ${target} solo permite rebase, que no conserva las resoluciones de conflictos. Completa esta pull request en Azure DevOps o resuelve los conflictos en otra rama.`,
    policyNote: (target, count) =>
      `La directiva de la rama ${target} solo permite ${count === 1 ? 'este tipo de fusión' : 'estos tipos de fusión'}.`,
    deleteBranch: (branch) => <>Eliminar {branch} después de fusionar</>,
    completeWorkItems: 'Completar los elementos de trabajo vinculados después de fusionar',
    commitMessage: 'Mensaje del commit',
    summary: (source, target, strategy) => `Fusionar ${source} en ${target} con ${strategy}.`,
    sourceCommit: (commit) => <>Commit de origen {commit}</>,
    missingCommit:
      'Azure DevOps todavía no informó el commit de origen. Cierra esta ventana, espera un momento y vuelve a intentarlo.',
    cancel: 'Cancelar',
    completing: 'Completando…',
    setting: 'Activando…',
    completeMerge: 'Completar fusión',
    setAutoComplete: 'Activar completado automático',
  },
  staleCommit: 'Se enviaron cambios nuevos. Revísalos y luego completa la pull request.',
  failures: {
    conflicts: 'La fusión tiene conflictos con la rama de destino.',
    failure: 'Azure DevOps no pudo fusionar la pull request.',
    rejectedByPolicy: 'Una directiva de rama rechazó la fusión.',
    abandoned: 'La pull request se abandonó.',
  },
  status: {
    signInRejected:
      'Azure DevOps no aceptó el inicio de sesión; no se cambió nada. Recarga la página para iniciar sesión de nuevo.',
    completing: 'Completando…',
    mergedInto: (target) => `Fusionada en ${target}`,
    stillCompleting: 'Todavía se está completando; actualiza la página para comprobarlo.',
  },
  button: {
    menu: 'Acciones de fusión',
    more: 'Más acciones de fusión',
    merge: 'Fusionar',
  },
  abandon: {
    title: (id) => `¿Abandonar la pull request #${id}?`,
    note: 'Se cierra sin fusionar. Puedes reactivarla más tarde.',
    cancel: 'Cancelar',
    abandoning: 'Abandonando…',
    confirm: 'Abandonar',
  },
  markDraft: {
    title: (id) => `¿Marcar la #${id} como borrador?`,
    note: 'Los votos de los revisores se reinician, y no se puede completar hasta publicarla de nuevo.',
    cancel: 'Cancelar',
    working: 'Marcando…',
    confirm: 'Marcar como borrador',
  },
}
