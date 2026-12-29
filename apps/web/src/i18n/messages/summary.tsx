import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

export const en = {
  heading: 'Summary',
  tryAgain: 'Try again',
  summarize: 'Summarize changes',
  summarizeWith: 'AI tool',
  chooseTool: (tool: string) => `${tool}: choose the AI tool`,
  model: {
    label: 'AI model',
    /** The tool decides, as it does outside azdiffs. */
    default: 'Default model',
    choose: (model: string) => `AI model: ${model}. Choose another one`,
  },
  running: (tool: string) => `Summarizing with ${tool}…`,
  cancel: 'Cancel',
  regenerate: 'Regenerate',
  hideSummary: 'Hide summary',
  showSummary: 'Show summary',
  hide: 'Hide',
  show: 'Show',
  /** `Newer changes since this summary · <Regenerate>` */
  stale: (regenerate: ReactNode) => <>Newer changes since this summary · {regenerate}</>,
  /** In the footer: `Claude Code · for update 3 · 2 minutes ago`. */
  forUpdate: (iteration: number) => `for update ${iteration}`,
  /** `Sends this pull request's changed files to Anthropic (Claude Code)` */
  providerNote: (provider: string, tool: string) =>
    `Sends this pull request's changed files to ${provider} (${tool})`,
  coverage: {
    /** `Covers 80 of 120 files`, then ` (detail)` when given. */
    covers: (included: number, total: number, detail: string) =>
      `Covers ${included} of ${total} ${total === 1 ? 'file' : 'files'}${detail.length > 0 ? ` (${detail})` : ''}`,
    generated: (count: number) => `${count} generated`,
    binary: (count: number) => `${count} binary`,
    oversized: (count: number) => `${count} over the size limit`,
    unavailable: (count: number) => `${count} could not be loaded`,
  },
  errors: {
    toolMissing: (tool: string) => `${tool} was not found. Install it, then try again.`,
    notSignedIn: (tool: string, command: string) =>
      `${tool} is not signed in. Run ${command} once in a terminal to sign in.`,
    timeout: (tool: string, minutes: number) =>
      `${tool} took longer than ${minutes} minutes and was stopped.`,
    tooLarge: 'These changes are too large to summarize.',
    busy: 'Another summary or analysis is running. Try again when it is done.',
    failed: (tool: string) => `${tool} could not summarize these changes.`,
    nothingToSummarize:
      'Nothing to summarize: every changed file was left out or could not be loaded.',
    server: 'azdiffs did not answer. Check that it is still running in your terminal.',
  },
  elapsed: {
    seconds: (seconds: number) => `${seconds}s`,
    /** `2m 05s` (the seconds come padded). */
    minutes: (minutes: number, seconds: string) => `${minutes}m ${seconds}s`,
  },
}

export const ptBR: Translation<typeof en> = {
  heading: 'Resumo',
  tryAgain: 'Tentar de novo',
  summarize: 'Resumir alterações',
  summarizeWith: 'Ferramenta de IA',
  chooseTool: (tool) => `${tool}: escolher a ferramenta de IA`,
  model: {
    label: 'Modelo de IA',
    default: 'Modelo padrão',
    choose: (model) => `Modelo de IA: ${model}. Escolher outro`,
  },
  running: (tool) => `Resumindo com ${tool}…`,
  cancel: 'Cancelar',
  regenerate: 'Gerar de novo',
  hideSummary: 'Ocultar resumo',
  showSummary: 'Mostrar resumo',
  hide: 'Ocultar',
  show: 'Mostrar',
  stale: (regenerate) => <>Há alterações mais recentes que este resumo · {regenerate}</>,
  forUpdate: (iteration) => `da atualização ${iteration}`,
  providerNote: (provider, tool) =>
    `Envia os arquivos alterados deste pull request para ${provider} (${tool})`,
  coverage: {
    covers: (included, total, detail) =>
      `Cobre ${included} de ${total} ${total === 1 ? 'arquivo' : 'arquivos'}${detail.length > 0 ? ` (${detail})` : ''}`,
    generated: (count) => `${count} ${count === 1 ? 'gerado' : 'gerados'}`,
    binary: (count) => `${count} ${count === 1 ? 'binário' : 'binários'}`,
    oversized: (count) => `${count} acima do limite de tamanho`,
    unavailable: (count) =>
      `${count} ${count === 1 ? 'não pôde ser carregado' : 'não puderam ser carregados'}`,
  },
  errors: {
    toolMissing: (tool) => `${tool} não foi encontrado. Instale e tente de novo.`,
    notSignedIn: (tool, command) =>
      `${tool} não está conectado. Rode ${command} uma vez num terminal para entrar.`,
    timeout: (tool, minutes) => `${tool} levou mais de ${minutes} minutos e foi interrompido.`,
    tooLarge: 'Estas alterações são grandes demais para resumir.',
    busy: 'Já existe outro resumo ou análise em andamento. Tente de novo quando terminar.',
    failed: (tool) => `${tool} não conseguiu resumir estas alterações.`,
    nothingToSummarize:
      'Nada para resumir: todos os arquivos alterados ficaram de fora ou não puderam ser carregados.',
    server: 'O azdiffs não respondeu. Confira se ele ainda está rodando no seu terminal.',
  },
  elapsed: {
    seconds: (seconds) => `${seconds}s`,
    minutes: (minutes, seconds) => `${minutes}min ${seconds}s`,
  },
}

export const es: Translation<typeof en> = {
  heading: 'Resumen',
  tryAgain: 'Reintentar',
  summarize: 'Resumir cambios',
  summarizeWith: 'Herramienta de IA',
  chooseTool: (tool) => `${tool}: elegir la herramienta de IA`,
  model: {
    label: 'Modelo de IA',
    default: 'Modelo predeterminado',
    choose: (model) => `Modelo de IA: ${model}. Elegir otro`,
  },
  running: (tool) => `Resumiendo con ${tool}…`,
  cancel: 'Cancelar',
  regenerate: 'Regenerar',
  hideSummary: 'Ocultar resumen',
  showSummary: 'Mostrar resumen',
  hide: 'Ocultar',
  show: 'Mostrar',
  stale: (regenerate) => <>Hay cambios más recientes que este resumen · {regenerate}</>,
  forUpdate: (iteration) => `de la actualización ${iteration}`,
  providerNote: (provider, tool) =>
    `Envía los archivos modificados de esta pull request a ${provider} (${tool})`,
  coverage: {
    covers: (included, total, detail) =>
      `Cubre ${included} de ${total} ${total === 1 ? 'archivo' : 'archivos'}${detail.length > 0 ? ` (${detail})` : ''}`,
    generated: (count) => `${count} ${count === 1 ? 'generado' : 'generados'}`,
    binary: (count) => `${count} ${count === 1 ? 'binario' : 'binarios'}`,
    oversized: (count) => `${count} por encima del límite de tamaño`,
    unavailable: (count) => `${count} no se ${count === 1 ? 'pudo' : 'pudieron'} cargar`,
  },
  errors: {
    toolMissing: (tool) => `No se encontró ${tool}. Instálalo y vuelve a intentarlo.`,
    notSignedIn: (tool, command) =>
      `${tool} no tiene una sesión iniciada. Ejecuta ${command} una vez en una terminal para iniciar sesión.`,
    timeout: (tool, minutes) => `${tool} tardó más de ${minutes} minutos y se detuvo.`,
    tooLarge: 'Estos cambios son demasiado grandes para resumirlos.',
    busy: 'Hay otro resumen o análisis en curso. Vuelve a intentarlo cuando termine.',
    failed: (tool) => `${tool} no pudo resumir estos cambios.`,
    nothingToSummarize:
      'No hay nada que resumir: todos los archivos modificados quedaron fuera o no se pudieron cargar.',
    server: 'azdiffs no respondió. Comprueba que siga ejecutándose en tu terminal.',
  },
  elapsed: {
    seconds: (seconds) => `${seconds}s`,
    minutes: (minutes, seconds) => `${minutes}min ${seconds}s`,
  },
}
