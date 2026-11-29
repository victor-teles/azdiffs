import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

/** `line 30`, `lines 30–32` (English). */
const enLines = (start: number, end: number) =>
  start === end ? `line ${end}` : `lines ${start}–${end}`

export const en = {
  /** Why a write failed (the text the reviewer wrote is always kept). */
  writeErrors: {
    patHint: 'Your token may be missing Code: Read & write.',
    forbidden: (repository: string) =>
      `Your account does not have permission to do this in ${repository}.`,
    throttled: 'Azure DevOps is throttling requests. Your text is kept; try again in a moment.',
    network: 'Could not reach Azure DevOps. Your text is kept; try again.',
    notFound:
      'Azure DevOps no longer has this (it may have been deleted). Reload to see the latest.',
    refused: (detail: string) => `Azure DevOps refused this: ${detail}`,
    unknownError: 'Unknown error',
    signInEnded: 'The sign-in ended. Sign in again and attach the image again.',
    uploadUnreachable: 'Azure DevOps refused or could not receive the upload.',
  },
  /** The reviewer's vote: `action` in the menu, `state` on the button. */
  votes: {
    approved: { action: 'Approve', state: 'Approved' },
    approvedWithSuggestions: {
      action: 'Approve with suggestions',
      state: 'Approved with suggestions',
    },
    waitingForAuthor: { action: 'Wait for author', state: 'Waiting for author' },
    rejected: { action: 'Reject', state: 'Rejected' },
    none: { action: 'Reset feedback', state: 'No vote' },
  },
  voteControl: {
    signInFailed:
      'Azure DevOps did not accept the sign-in; your vote was not saved. Reload to sign in again.',
    /** The menu button's name with a vote other than Approve. */
    yourVote: (state: string) => `Your vote: ${state}. Other votes`,
    otherVotes: 'Other votes',
    menu: 'Vote',
  },
  /** The new-thread composer's name. */
  newThread: {
    commentOnFile: 'Comment on this file',
    /** With `(old version)` for the left side. */
    commentOnLines: (start: number, end: number, oldVersion: boolean) =>
      `Comment on ${enLines(start, end)}${oldVersion ? ' (old version)' : ''}`,
    submit: 'Comment',
  },
  composer: {
    write: 'Write',
    preview: 'Preview',
    /** The toolbar's name, from the composer's name ("Reply", "Edit comment"). */
    formattingFor: (label: string) =>
      `Formatting for ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
    placeholder: 'Leave a comment (Markdown)',
    nothingToPreview: 'Nothing to preview.',
    discardQuestion: 'Discard this comment?',
    discard: 'Discard',
    keepEditing: 'Keep editing',
    sending: 'Sending…',
    /** `⌘↵ to send · Esc to cancel` */
    hint: (shortcut: string) => `${shortcut} to send · Esc to cancel`,
    cancel: 'Cancel',
    /** While an image uploads (sending waits for it). */
    uploading: 'Uploading image…',
    uploadFailed: (name: string, reason: string) => `Could not upload ${name}: ${reason}`,
    notAnImage: (name: string) => `${name} is not a PNG, JPEG, GIF or WebP image.`,
    imageTooLarge: (name: string) => `${name} is larger than 10 MB.`,
  },
  /** The formatting toolbar's buttons. */
  toolbar: {
    heading: 'Heading',
    bold: 'Bold',
    italic: 'Italic',
    strikethrough: 'Strikethrough',
    quote: 'Quote',
    code: 'Inline code',
    'code-block': 'Code block',
    link: 'Link',
    'bulleted-list': 'Bulleted list',
    'numbered-list': 'Numbered list',
    'task-list': 'Task list',
    image: 'Attach image',
    imageTitle: 'Attach image (or paste or drop one)',
    suggestion: 'Suggest change',
  },
  thread: {
    threadBy: (name: string) => `Comment thread by ${name}`,
    collapse: 'Collapse thread',
    expand: 'Expand thread',
    replyCount: (count: number) => (count === 1 ? '1 reply' : `${count} replies`),
    sending: 'Sending…',
    editComment: 'Edit comment',
    save: 'Save',
    deleteQuestion: 'Delete this comment?',
    delete: 'Delete',
    cancel: 'Cancel',
    edit: 'Edit',
    deleteComment: 'Delete comment',
    reply: 'Reply',
    replyPlaceholder: 'Reply (Markdown)',
    replyAndResolve: 'Reply & resolve',
    full: 'This thread has reached 500 comments',
    replyOpener: 'Reply…',
    reopen: 'Reopen',
    resolve: 'Resolve',
    status: 'Thread status',
    /** A thread's status, on its chip and in the status control. */
    statuses: {
      active: 'Active',
      pending: 'Pending',
      fixed: 'Resolved',
      wontFix: "Won't fix",
      closed: 'Closed',
      byDesign: 'By design',
      unknown: 'Unknown',
    },
  },
  /** A ```suggestion block and applying it. */
  suggestion: {
    title: 'Suggested change',
    /** `Line 30`, `Lines 30–32` */
    lines: (start: number, end: number) =>
      start === end ? `Line ${end}` : `Lines ${start}–${end}`,
    deletesLines: 'deletes these lines',
    empty: 'Empty suggestion.',
    removed: 'Removed: ',
    added: 'Added: ',
    copyTitle: 'Copy the suggested text',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    committed: (branch: ReactNode, commit: ReactNode) => (
      <>
        Suggestion committed to {branch} {commit}
      </>
    ),
    manyBlocks: (count: number) =>
      `This comment has ${count} suggestions; azdiffs applies one at a time.`,
    applyInAzure: 'Apply in Azure DevOps',
    notLoaded: 'The lines this suggestion replaces are not loaded here.',
    apply: 'Apply suggestion',
    /** The default commit message (the author can edit it before committing). */
    commitMessage: (reviewer: string, pullRequestId: number, threadId: number) =>
      `Apply suggestion from ${reviewer}\n\nPull request #${pullRequestId}, thread ${threadId}`,
    linesChanged: 'The lines changed since this suggestion was made.',
    stale: (branch: string) =>
      `New commits were pushed to ${branch}. Refresh to see them, then apply.`,
    branchGone: (branch: string) => `The source branch ${branch} no longer exists.`,
    notText:
      'Only UTF-8 text files can be changed from azdiffs. Apply this suggestion in Azure DevOps.',
    mayHaveLanded:
      'The connection failed after the commit was sent, so it may have landed. Refresh to check before applying again.',
  },
  /** Why the author cannot apply a suggestion right now. */
  blocked: {
    /** `status`: Azure DevOps' status name (`completed`, `abandoned`). */
    inactive: (status: string) => `This pull request is ${status}.`,
    loading: 'Loading the latest changes…',
    newer: 'Newer changes were pushed — refresh to apply.',
    since: 'Show all changes (not "since update") to apply suggestions.',
  },
  applyDialog: {
    title: 'Commit suggestion',
    intro: 'One commit on the source branch replaces the lines with the suggestion.',
    file: 'File',
    lines: 'Lines',
    branch: 'Branch',
    message: 'Commit message',
    resolveThread: 'Resolve thread',
    cancel: 'Cancel',
    committing: 'Committing…',
    confirm: 'Commit suggestion',
  },
}

const ptBRLines = (start: number, end: number) =>
  start === end ? `na linha ${end}` : `nas linhas ${start}–${end}`

export const ptBR: Translation<typeof en> = {
  writeErrors: {
    patHint: 'Talvez seu token não tenha o escopo Code: Read & write.',
    forbidden: (repository) => `Sua conta não tem permissão para fazer isso em ${repository}.`,
    throttled:
      'O Azure DevOps está limitando as solicitações. Seu texto foi mantido; tente de novo daqui a pouco.',
    network: 'Não foi possível acessar o Azure DevOps. Seu texto foi mantido; tente de novo.',
    notFound:
      'Isso não existe mais no Azure DevOps (pode ter sido excluído). Recarregue para ver a versão mais recente.',
    refused: (detail) => `O Azure DevOps recusou a operação: ${detail}`,
    unknownError: 'Erro desconhecido',
    signInEnded: 'A sessão terminou. Entre de novo e anexe a imagem outra vez.',
    uploadUnreachable: 'O Azure DevOps recusou ou não conseguiu receber o envio.',
  },
  votes: {
    approved: { action: 'Aprovar', state: 'Aprovado' },
    approvedWithSuggestions: {
      action: 'Aprovar com sugestões',
      state: 'Aprovado com sugestões',
    },
    waitingForAuthor: { action: 'Aguardar o autor', state: 'Aguardando o autor' },
    rejected: { action: 'Rejeitar', state: 'Rejeitado' },
    none: { action: 'Remover voto', state: 'Sem voto' },
  },
  voteControl: {
    signInFailed:
      'O Azure DevOps não aceitou o login e seu voto não foi salvo. Recarregue para entrar de novo.',
    yourVote: (state) => `Seu voto: ${state}. Outros votos`,
    otherVotes: 'Outros votos',
    menu: 'Voto',
  },
  newThread: {
    commentOnFile: 'Comentar neste arquivo',
    commentOnLines: (start, end, oldVersion) =>
      `Comentar ${ptBRLines(start, end)}${oldVersion ? ' (versão antiga)' : ''}`,
    submit: 'Comentar',
  },
  composer: {
    write: 'Escrever',
    preview: 'Visualizar',
    formattingFor: (label) => `Formatação: ${label}`,
    placeholder: 'Deixe um comentário (Markdown)',
    nothingToPreview: 'Nada para visualizar.',
    discardQuestion: 'Descartar este comentário?',
    discard: 'Descartar',
    keepEditing: 'Continuar editando',
    sending: 'Enviando…',
    uploading: 'Enviando imagem…',
    uploadFailed: (name, reason) => `Não foi possível enviar ${name}: ${reason}`,
    notAnImage: (name) => `${name} não é uma imagem PNG, JPEG, GIF ou WebP.`,
    imageTooLarge: (name) => `${name} tem mais de 10 MB.`,
    hint: (shortcut) => `${shortcut} para enviar · Esc para cancelar`,
    cancel: 'Cancelar',
  },
  toolbar: {
    heading: 'Título',
    bold: 'Negrito',
    italic: 'Itálico',
    strikethrough: 'Tachado',
    quote: 'Citação',
    code: 'Código em linha',
    'code-block': 'Bloco de código',
    link: 'Link',
    'bulleted-list': 'Lista com marcadores',
    'numbered-list': 'Lista numerada',
    'task-list': 'Lista de tarefas',
    image: 'Anexar imagem',
    imageTitle: 'Anexar imagem (ou cole ou arraste uma)',
    suggestion: 'Sugerir alteração',
  },
  thread: {
    threadBy: (name) => `Conversa de ${name}`,
    collapse: 'Recolher conversa',
    expand: 'Expandir conversa',
    replyCount: (count) => (count === 1 ? '1 resposta' : `${count} respostas`),
    sending: 'Enviando…',
    editComment: 'Editar comentário',
    save: 'Salvar',
    deleteQuestion: 'Excluir este comentário?',
    delete: 'Excluir',
    cancel: 'Cancelar',
    edit: 'Editar',
    deleteComment: 'Excluir comentário',
    reply: 'Responder',
    replyPlaceholder: 'Responda (Markdown)',
    replyAndResolve: 'Responder e resolver',
    full: 'Esta conversa chegou a 500 comentários',
    replyOpener: 'Responder…',
    reopen: 'Reabrir',
    resolve: 'Resolver',
    status: 'Status da conversa',
    statuses: {
      active: 'Ativa',
      pending: 'Pendente',
      fixed: 'Resolvida',
      wontFix: 'Não será corrigida',
      closed: 'Fechada',
      byDesign: 'Por design',
      unknown: 'Desconhecido',
    },
  },
  suggestion: {
    title: 'Alteração sugerida',
    lines: (start, end) => (start === end ? `Linha ${end}` : `Linhas ${start}–${end}`),
    deletesLines: 'remove estas linhas',
    empty: 'Sugestão vazia.',
    removed: 'Removido: ',
    added: 'Adicionado: ',
    copyTitle: 'Copiar o texto sugerido',
    copy: 'Copiar',
    copied: 'Copiado',
    copyFailed: 'Não foi possível copiar',
    committed: (branch, commit) => (
      <>
        Sugestão aplicada em {branch} no commit {commit}
      </>
    ),
    manyBlocks: (count) =>
      `Este comentário tem ${count} sugestões, e o azdiffs aplica uma de cada vez.`,
    applyInAzure: 'Aplicar no Azure DevOps',
    notLoaded: 'As linhas que esta sugestão substitui não estão carregadas aqui.',
    apply: 'Aplicar sugestão',
    commitMessage: (reviewer, pullRequestId, threadId) =>
      `Aplicar sugestão de ${reviewer}\n\nPull request #${pullRequestId}, conversa ${threadId}`,
    linesChanged: 'As linhas mudaram desde que esta sugestão foi feita.',
    stale: (branch) =>
      `Novos commits foram enviados para ${branch}. Atualize para vê-los e depois aplique.`,
    branchGone: (branch) => `A branch de origem ${branch} não existe mais.`,
    notText: 'O azdiffs só altera arquivos de texto UTF-8. Aplique esta sugestão no Azure DevOps.',
    mayHaveLanded:
      'A conexão caiu depois que o commit foi enviado, então ele pode ter sido gravado. Atualize para conferir antes de aplicar de novo.',
  },
  blocked: {
    inactive: (status) =>
      status === 'completed'
        ? 'Este pull request já foi concluído.'
        : status === 'abandoned'
          ? 'Este pull request foi abandonado.'
          : `Este pull request não está ativo (${status}).`,
    loading: 'Carregando as alterações mais recentes…',
    newer: 'Há alterações mais recentes. Atualize para aplicar.',
    since: 'Mostre todas as alterações (não "desde a atualização") para aplicar sugestões.',
  },
  applyDialog: {
    title: 'Fazer commit da sugestão',
    intro: 'Um commit na branch de origem substitui as linhas pela sugestão.',
    file: 'Arquivo',
    lines: 'Linhas',
    branch: 'Branch',
    message: 'Mensagem do commit',
    resolveThread: 'Resolver conversa',
    cancel: 'Cancelar',
    committing: 'Fazendo commit…',
    confirm: 'Fazer commit da sugestão',
  },
}

const esLines = (start: number, end: number) =>
  start === end ? `la línea ${end}` : `las líneas ${start}–${end}`

export const es: Translation<typeof en> = {
  writeErrors: {
    patHint: 'Es posible que a tu token le falte el alcance Code: Read & write.',
    forbidden: (repository) => `Tu cuenta no tiene permiso para hacer esto en ${repository}.`,
    throttled:
      'Azure DevOps está limitando las solicitudes. Tu texto se conserva; vuelve a intentarlo en un momento.',
    network: 'No se pudo conectar con Azure DevOps. Tu texto se conserva; vuelve a intentarlo.',
    notFound:
      'Esto ya no existe en Azure DevOps (es posible que se haya eliminado). Recarga para ver lo más reciente.',
    refused: (detail) => `Azure DevOps rechazó la operación: ${detail}`,
    unknownError: 'Error desconocido',
    signInEnded: 'La sesión terminó. Inicia sesión de nuevo y adjunta la imagen otra vez.',
    uploadUnreachable: 'Azure DevOps rechazó o no pudo recibir la subida.',
  },
  votes: {
    approved: { action: 'Aprobar', state: 'Aprobado' },
    approvedWithSuggestions: {
      action: 'Aprobar con sugerencias',
      state: 'Aprobado con sugerencias',
    },
    waitingForAuthor: { action: 'Esperar al autor', state: 'Esperando al autor' },
    rejected: { action: 'Rechazar', state: 'Rechazado' },
    none: { action: 'Quitar voto', state: 'Sin voto' },
  },
  voteControl: {
    signInFailed:
      'Azure DevOps no aceptó el inicio de sesión y tu voto no se guardó. Recarga para volver a iniciar sesión.',
    yourVote: (state) => `Tu voto: ${state}. Otros votos`,
    otherVotes: 'Otros votos',
    menu: 'Voto',
  },
  newThread: {
    commentOnFile: 'Comentar en este archivo',
    commentOnLines: (start, end, oldVersion) =>
      `Comentar en ${esLines(start, end)}${oldVersion ? ' (versión anterior)' : ''}`,
    submit: 'Comentar',
  },
  composer: {
    write: 'Escribir',
    preview: 'Vista previa',
    formattingFor: (label) => `Formato: ${label}`,
    placeholder: 'Escribe un comentario (Markdown)',
    nothingToPreview: 'No hay nada que previsualizar.',
    discardQuestion: '¿Descartar este comentario?',
    discard: 'Descartar',
    keepEditing: 'Seguir editando',
    sending: 'Enviando…',
    uploading: 'Subiendo imagen…',
    uploadFailed: (name, reason) => `No se pudo subir ${name}: ${reason}`,
    notAnImage: (name) => `${name} no es una imagen PNG, JPEG, GIF o WebP.`,
    imageTooLarge: (name) => `${name} pesa más de 10 MB.`,
    hint: (shortcut) => `${shortcut} para enviar · Esc para cancelar`,
    cancel: 'Cancelar',
  },
  toolbar: {
    heading: 'Encabezado',
    bold: 'Negrita',
    italic: 'Cursiva',
    strikethrough: 'Tachado',
    quote: 'Cita',
    code: 'Código en línea',
    'code-block': 'Bloque de código',
    link: 'Enlace',
    'bulleted-list': 'Lista con viñetas',
    'numbered-list': 'Lista numerada',
    'task-list': 'Lista de tareas',
    image: 'Adjuntar imagen',
    imageTitle: 'Adjuntar imagen (o pega o arrastra una)',
    suggestion: 'Sugerir cambio',
  },
  thread: {
    threadBy: (name) => `Hilo de ${name}`,
    collapse: 'Contraer hilo',
    expand: 'Expandir hilo',
    replyCount: (count) => (count === 1 ? '1 respuesta' : `${count} respuestas`),
    sending: 'Enviando…',
    editComment: 'Editar comentario',
    save: 'Guardar',
    deleteQuestion: '¿Eliminar este comentario?',
    delete: 'Eliminar',
    cancel: 'Cancelar',
    edit: 'Editar',
    deleteComment: 'Eliminar comentario',
    reply: 'Responder',
    replyPlaceholder: 'Responde (Markdown)',
    replyAndResolve: 'Responder y resolver',
    full: 'Este hilo llegó a 500 comentarios',
    replyOpener: 'Responder…',
    reopen: 'Reabrir',
    resolve: 'Resolver',
    status: 'Estado del hilo',
    statuses: {
      active: 'Activo',
      pending: 'Pendiente',
      fixed: 'Resuelto',
      wontFix: 'No se corregirá',
      closed: 'Cerrado',
      byDesign: 'Por diseño',
      unknown: 'Desconocido',
    },
  },
  suggestion: {
    title: 'Cambio sugerido',
    lines: (start, end) => (start === end ? `Línea ${end}` : `Líneas ${start}–${end}`),
    deletesLines: 'elimina estas líneas',
    empty: 'Sugerencia vacía.',
    removed: 'Eliminado: ',
    added: 'Agregado: ',
    copyTitle: 'Copiar el texto sugerido',
    copy: 'Copiar',
    copied: 'Copiado',
    copyFailed: 'No se pudo copiar',
    committed: (branch, commit) => (
      <>
        Sugerencia aplicada en {branch} con el commit {commit}
      </>
    ),
    manyBlocks: (count) =>
      `Este comentario tiene ${count} sugerencias, y azdiffs aplica una a la vez.`,
    applyInAzure: 'Aplicar en Azure DevOps',
    notLoaded: 'Las líneas que reemplaza esta sugerencia no están cargadas aquí.',
    apply: 'Aplicar sugerencia',
    commitMessage: (reviewer, pullRequestId, threadId) =>
      `Aplicar sugerencia de ${reviewer}\n\nPull request #${pullRequestId}, hilo ${threadId}`,
    linesChanged: 'Las líneas cambiaron desde que se hizo esta sugerencia.',
    stale: (branch) =>
      `Se enviaron nuevos commits a ${branch}. Actualiza para verlos y luego aplica la sugerencia.`,
    branchGone: (branch) => `La rama de origen ${branch} ya no existe.`,
    notText:
      'azdiffs solo puede cambiar archivos de texto UTF-8. Aplica esta sugerencia en Azure DevOps.',
    mayHaveLanded:
      'La conexión falló después de enviar el commit, así que es posible que se haya guardado. Actualiza para comprobarlo antes de volver a aplicarla.',
  },
  blocked: {
    inactive: (status) =>
      status === 'completed'
        ? 'Esta pull request ya se completó.'
        : status === 'abandoned'
          ? 'Esta pull request se abandonó.'
          : `Esta pull request no está activa (${status}).`,
    loading: 'Cargando los cambios más recientes…',
    newer: 'Hay cambios más recientes. Actualiza para aplicar.',
    since: 'Muestra todos los cambios (no "desde la actualización") para aplicar sugerencias.',
  },
  applyDialog: {
    title: 'Hacer commit de la sugerencia',
    intro: 'Un commit en la rama de origen reemplaza las líneas por la sugerencia.',
    file: 'Archivo',
    lines: 'Líneas',
    branch: 'Rama',
    message: 'Mensaje del commit',
    resolveThread: 'Resolver hilo',
    cancel: 'Cancelar',
    committing: 'Haciendo commit…',
    confirm: 'Hacer commit de la sugerencia',
  },
}
