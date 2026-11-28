import type { Translation } from '../types.ts'

export const en = {
  notFound: {
    title: 'Pull request not found',
    text: (organization: string, project: string, id: number) =>
      `${organization} / ${project} has no pull request !${id}, or this account cannot see it. Azure DevOps does not say which.`,
  },
  openInAzureDevOps: 'Open in Azure DevOps',
  /** The pull request's state. */
  status: {
    active: 'Active',
    draft: 'Draft',
    completed: 'Completed',
    abandoned: 'Abandoned',
  },
}

export const ptBR: Translation<typeof en> = {
  notFound: {
    title: 'Pull request não encontrado',
    text: (organization, project, id) =>
      `${organization} / ${project} não tem o pull request !${id}, ou esta conta não pode vê-lo. O Azure DevOps não diz qual dos dois.`,
  },
  openInAzureDevOps: 'Abrir no Azure DevOps',
  status: {
    active: 'Ativo',
    draft: 'Rascunho',
    completed: 'Concluído',
    abandoned: 'Abandonado',
  },
}

export const es: Translation<typeof en> = {
  notFound: {
    title: 'Pull request no encontrada',
    text: (organization, project, id) =>
      `${organization} / ${project} no tiene la pull request !${id}, o esta cuenta no puede verla. Azure DevOps no indica cuál de los dos.`,
  },
  openInAzureDevOps: 'Abrir en Azure DevOps',
  status: {
    active: 'Activa',
    draft: 'Borrador',
    completed: 'Completada',
    abandoned: 'Abandonada',
  },
}
