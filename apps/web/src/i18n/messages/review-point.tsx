import type { Translation } from '../types.ts'

/** The saved review point: in View options, above the diff, and on the Overview. */
export const en = {
  label: 'Review point',
  none: 'Not saved',
  update: (update: number) => `Update ${update}`,
  latest: (update: number) => `Update ${update}, the latest one`,
  tabOnly: 'This tab only: the browser did not store it.',
  explain: (update: number) => `Compare future pushes with update ${update} on this browser.`,
  unviewed: (count: number, total: number) =>
    `${count} of ${total} ${total === 1 ? 'file' : 'files'} in this comparison ${count === 1 ? 'is' : 'are'} not viewed yet.`,
  unavailable: 'Available once this comparison is loaded.',
  save: 'Save review point',
  clear: 'Clear',
  clearPoint: 'Clear the review point',
  since: (update: number) => `Since my review · update ${update}`,
  broken: (update: number) =>
    `Your review point, update ${update}, is gone from this pull request or has other commits now. It cannot be compared with.`,
  comparing: (from: number, to: number) => `Since my review: update ${from} to update ${to}.`,
  baseChanged: (update: number) =>
    `The branch's base changed after update ${update} (a rebase, a retarget or a force-push, for example), so changes of other work may show here.`,
  allChanges: 'All changes',
}

export const ptBR: Translation<typeof en> = {
  label: 'Ponto de revisão',
  none: 'Não salvo',
  update: (update) => `Atualização ${update}`,
  latest: (update) => `Atualização ${update}, a mais recente`,
  tabOnly: 'Só nesta aba: o navegador não guardou.',
  explain: (update) => `Comparar os próximos pushes com a atualização ${update} neste navegador.`,
  unviewed: (count, total) =>
    `${count} de ${total} ${total === 1 ? 'arquivo' : 'arquivos'} desta comparação ${count === 1 ? 'ainda não foi visto' : 'ainda não foram vistos'}.`,
  unavailable: 'Disponível quando esta comparação terminar de carregar.',
  save: 'Salvar ponto de revisão',
  clear: 'Limpar',
  clearPoint: 'Limpar o ponto de revisão',
  since: (update) => `Desde a minha revisão · atualização ${update}`,
  broken: (update) =>
    `Seu ponto de revisão, a atualização ${update}, não está mais neste pull request ou agora tem outros commits. Não dá para comparar com ele.`,
  comparing: (from, to) => `Desde a minha revisão: da atualização ${from} à ${to}.`,
  baseChanged: (update) =>
    `A base do branch mudou depois da atualização ${update} (por um rebase, uma troca de destino ou um push forçado, por exemplo), então podem aparecer aqui alterações de outro trabalho.`,
  allChanges: 'Todas as alterações',
}

export const es: Translation<typeof en> = {
  label: 'Punto de revisión',
  none: 'Sin guardar',
  update: (update) => `Actualización ${update}`,
  latest: (update) => `Actualización ${update}, la más reciente`,
  tabOnly: 'Solo en esta pestaña: el navegador no lo guardó.',
  explain: (update) =>
    `Comparar los próximos pushes con la actualización ${update} en este navegador.`,
  unviewed: (count, total) =>
    `${count} de ${total} ${total === 1 ? 'archivo' : 'archivos'} de esta comparación ${count === 1 ? 'no se ha visto' : 'no se han visto'} todavía.`,
  unavailable: 'Disponible cuando esta comparación termine de cargar.',
  save: 'Guardar punto de revisión',
  clear: 'Borrar',
  clearPoint: 'Borrar el punto de revisión',
  since: (update) => `Desde mi revisión · actualización ${update}`,
  broken: (update) =>
    `Tu punto de revisión, la actualización ${update}, ya no está en esta pull request o ahora tiene otros commits. No se puede comparar con él.`,
  comparing: (from, to) => `Desde mi revisión: de la actualización ${from} a la ${to}.`,
  baseChanged: (update) =>
    `La base de la rama cambió después de la actualización ${update} (por un rebase, un cambio de destino o un push forzado, por ejemplo), así que aquí pueden aparecer cambios de otro trabajo.`,
  allChanges: 'Todos los cambios',
}
