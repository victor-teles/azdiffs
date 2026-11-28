import type { Translation } from '../types.ts'

export const en = {
  selectTitle: 'Select a pull request',
  openTitle: 'Open a pull request',
  selectText: (shortcut: string) =>
    `Pick one from the sidebar, press ${shortcut} to search, or paste a link.`,
  openText: 'Paste an Azure DevOps pull request link to review it.',
  organizations: 'Your organizations',
  urlForm: {
    label: 'Pull request URL',
    open: 'Open',
    invalid: (example: string) =>
      `That is not an Azure DevOps pull request URL. Example: ${example}`,
  },
}

export const ptBR: Translation<typeof en> = {
  selectTitle: 'Selecione um pull request',
  openTitle: 'Abra um pull request',
  selectText: (shortcut) =>
    `Escolha um na barra lateral, pressione ${shortcut} para buscar ou cole um link.`,
  openText: 'Cole o link de um pull request do Azure DevOps para revisá-lo.',
  organizations: 'Suas organizações',
  urlForm: {
    label: 'URL do pull request',
    open: 'Abrir',
    invalid: (example) => `Isso não é uma URL de pull request do Azure DevOps. Exemplo: ${example}`,
  },
}

export const es: Translation<typeof en> = {
  selectTitle: 'Selecciona una pull request',
  openTitle: 'Abre una pull request',
  selectText: (shortcut) =>
    `Elige una en la barra lateral, presiona ${shortcut} para buscar o pega un enlace.`,
  openText: 'Pega el enlace de una pull request de Azure DevOps para revisarla.',
  organizations: 'Tus organizaciones',
  urlForm: {
    label: 'URL de la pull request',
    open: 'Abrir',
    invalid: (example) => `Esa no es una URL de pull request de Azure DevOps. Ejemplo: ${example}`,
  },
}
