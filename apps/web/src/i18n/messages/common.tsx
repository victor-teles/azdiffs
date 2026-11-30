import type { Translation } from '../types.ts'

export const en = {
  /** The sidebar's accessible name when the page gives none. */
  sidebar: 'Sidebar',
  breadcrumb: 'Breadcrumb',
  loading: 'Loading…',
  unknownError: 'Unknown error',
  tryAgain: 'Try again',
  routeError: {
    title: 'Something went wrong',
  },
  notFound: {
    title: 'Page not found',
    text: 'Nothing lives at this address.',
    home: 'Go to the home page',
  },
  /** Screen reader text next to `+a −d`. */
  lineCounts: (added: number, removed: number) => `${added} added, ${removed} removed lines`,
  markdown: {
    image: 'Image',
    namedImage: (alt: string) => `Image: ${alt}`,
    openImage: (alt: string) => `Open ${alt} in a new tab`,
    previewImage: (alt: string) => `Preview ${alt}`,
    closePreview: 'Close preview',
  },
}

export const ptBR: Translation<typeof en> = {
  sidebar: 'Barra lateral',
  breadcrumb: 'Trilha de navegação',
  loading: 'Carregando…',
  unknownError: 'Erro desconhecido',
  tryAgain: 'Tentar de novo',
  routeError: {
    title: 'Algo deu errado',
  },
  notFound: {
    title: 'Página não encontrada',
    text: 'Não há nada neste endereço.',
    home: 'Ir para a página inicial',
  },
  lineCounts: (added, removed) =>
    `${added} ${added === 1 ? 'linha adicionada' : 'linhas adicionadas'}, ${removed} ${removed === 1 ? 'removida' : 'removidas'}`,
  markdown: {
    image: 'Imagem',
    namedImage: (alt) => `Imagem: ${alt}`,
    openImage: (alt) => `Abrir ${alt} em uma nova aba`,
    previewImage: (alt) => `Visualizar ${alt}`,
    closePreview: 'Fechar visualização',
  },
}

export const es: Translation<typeof en> = {
  sidebar: 'Barra lateral',
  breadcrumb: 'Ruta de navegación',
  loading: 'Cargando…',
  unknownError: 'Error desconocido',
  tryAgain: 'Reintentar',
  routeError: {
    title: 'Algo salió mal',
  },
  notFound: {
    title: 'Página no encontrada',
    text: 'No hay nada en esta dirección.',
    home: 'Ir a la página de inicio',
  },
  lineCounts: (added, removed) =>
    `${added} ${added === 1 ? 'línea agregada' : 'líneas agregadas'}, ${removed} ${removed === 1 ? 'eliminada' : 'eliminadas'}`,
  markdown: {
    image: 'Imagen',
    namedImage: (alt) => `Imagen: ${alt}`,
    openImage: (alt) => `Abrir ${alt} en una pestaña nueva`,
    previewImage: (alt) => `Ver ${alt}`,
    closePreview: 'Cerrar vista previa',
  },
}
