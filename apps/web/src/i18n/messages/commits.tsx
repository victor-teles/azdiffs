import type { Translation } from '../types.ts'

export const en = {
  list: {
    label: 'Commits',
    loading: 'Loading commits',
    loadError: 'The commits could not be loaded.',
    empty: 'This pull request has no commits.',
    /** The server's message follows (it may be empty). */
    nextPageError: (message: string) => `The next commits could not be loaded. ${message}`,
    loadingMore: 'Loading…',
    loadMore: 'Load more commits',
    noMessage: '(no message)',
    unknownAuthor: 'Unknown author',
  },
  copyHash: {
    title: 'Copy the full commit id',
    label: (hash: string) => `Copy commit id ${hash}`,
    copied: 'Copied',
  },
  /** Above a single commit's diff. */
  banner: {
    label: 'Commit shown',
    commit: 'Commit',
    loading: 'Loading…',
    root: 'Root commit: every file is added',
    compared: (parent: string) => `Compared with its parent ${parent} · read-only`,
    allCommits: 'All commits',
    backToAllChanges: 'Back to all changes',
  },
}

export const ptBR: Translation<typeof en> = {
  list: {
    label: 'Commits',
    loading: 'Carregando commits',
    loadError: 'Não foi possível carregar os commits.',
    empty: 'Este pull request não tem commits.',
    nextPageError: (message) => `Não foi possível carregar os próximos commits. ${message}`,
    loadingMore: 'Carregando…',
    loadMore: 'Carregar mais commits',
    noMessage: '(sem mensagem)',
    unknownAuthor: 'Autor desconhecido',
  },
  copyHash: {
    title: 'Copiar o id completo do commit',
    label: (hash) => `Copiar o id do commit ${hash}`,
    copied: 'Copiado',
  },
  banner: {
    label: 'Commit exibido',
    commit: 'Commit',
    loading: 'Carregando…',
    root: 'Commit raiz: todos os arquivos são adicionados',
    compared: (parent) => `Comparado com o commit pai ${parent} · somente leitura`,
    allCommits: 'Todos os commits',
    backToAllChanges: 'Voltar para todas as alterações',
  },
}

export const es: Translation<typeof en> = {
  list: {
    label: 'Commits',
    loading: 'Cargando commits',
    loadError: 'No se pudieron cargar los commits.',
    empty: 'Esta pull request no tiene commits.',
    nextPageError: (message) => `No se pudieron cargar los siguientes commits. ${message}`,
    loadingMore: 'Cargando…',
    loadMore: 'Cargar más commits',
    noMessage: '(sin mensaje)',
    unknownAuthor: 'Autor desconocido',
  },
  copyHash: {
    title: 'Copiar el id completo del commit',
    label: (hash) => `Copiar el id del commit ${hash}`,
    copied: 'Copiado',
  },
  banner: {
    label: 'Commit mostrado',
    commit: 'Commit',
    loading: 'Cargando…',
    root: 'Commit raíz: se agregan todos los archivos',
    compared: (parent) => `Comparado con su commit padre ${parent} · solo lectura`,
    allCommits: 'Todos los commits',
    backToAllChanges: 'Volver a todos los cambios',
  },
}
