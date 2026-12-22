import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

/** The review on the Overview, and the same guide in the Files sidebar. */
export const en = {
  heading: 'Review',
  analyze: 'Analyze changes',
  running: (tool: string) => `Analyzing with ${tool}…`,
  runningNote: 'A large pull request can take a few minutes.',
  start: 'Start guided review',
  /** `5 behaviors changed. 2 need your attention.` */
  headline: (total: number, attention: number, points: number) =>
    `${total} ${total === 1 ? 'behavior' : 'behaviors'} changed. ${
      points === 0
        ? 'Nothing was pointed out.'
        : attention === 0
          ? 'None pending.'
          : `${attention} ${attention === 1 ? 'needs' : 'need'} your attention.`
    }`,
  note: 'Deduced from the diff by AI, which can be wrong or miss problems. Check before you comment.',
  unverified:
    'The tool reported problems, but none of them points to a line that changed, so they are not shown.',
  tag: {
    points: (count: number) => `${count} ${count === 1 ? 'point' : 'points'}`,
    commented: (count: number) => `${count} commented`,
    right: 'Looks right',
    none: 'No points',
    sensitive: 'Sensitive file',
    unseen: (count: number) => `${count} not analyzed`,
  },
  cases: {
    when: 'Scenario',
    before: 'Before',
    after: 'After',
    same: 'Same',
    /** For screen readers, before what happens now. */
    change: { better: 'better', worse: 'problem' },
    inferred: 'Inferred',
    inferredTitle: 'No changed line shows this directly. Try it before you rely on it.',
  },
  story: {
    before: 'Before',
    after: 'After',
    /** For screen readers, before the message: `Ana to Conflicts tab`. */
    passes: (from: string, to: string) => `${from} to ${to}`,
    outcome: { good: 'better', bad: 'problem' },
    same: 'Same before and after',
    inferred: 'Inferred, no changed line shows it',
    allInferred: 'No changed line shows this story directly. Try it before you rely on it.',
    previous: 'Previous',
    next: 'Next',
    step: (step: number, total: number) => `Step ${step} of ${total}`,
    steps: (total: number) => `${total} steps`,
  },
  points: {
    heading: 'What to raise with the author',
    toRead: 'Worth reading',
    topic: {
      access: 'Access',
      secrets: 'Secrets',
      deletion: 'Data loss',
      migration: 'Migration',
      concurrency: 'Timing',
      external: 'Data sent out',
    },
    verify: 'How to check',
    comment: 'Comment on the line',
    viewCode: 'View in code',
    dismiss: 'Not a problem',
    dismissed: 'Not a problem',
    reopen: 'Reopen',
    commented: 'Commented',
    sending: 'Sending…',
    viewComment: 'View comment',
    suggested: 'Suggested text. It is published as soon as you send it.',
  },
  sensitive: {
    pipeline: 'Changes how the project is built or released.',
    database: 'Changes the database.',
    dependencies: 'Changes what the project depends on.',
    infrastructure: 'Changes where or how the product runs.',
    credentials: 'Its name suggests sign-in, permissions or secrets.',
  },
  tryIt: 'How to test',
  unsure: 'The diff does not show',
  extra: {
    label: 'More about this behavior',
    story: 'Step by step',
    map: 'Map',
    files: (count: number) => `Files (${count})`,
    unlinked: (count: number) =>
      `${count} ${count === 1 ? 'file' : 'files'} without a relation in the diff ${count === 1 ? 'is' : 'are'} only in Files.`,
  },
  right: 'Looks right',
  rightTitle: 'Your own note, kept in this tab for this analysis only. It is not a vote.',
  other: {
    title: (count: number) => `${count} ${count === 1 ? 'file' : 'files'} in no behavior`,
    unseen: {
      generated: 'Generated file, left out on purpose.',
      binary: 'A binary file. The AI tool did not see it.',
      'too-large': 'Its changes are too large. The AI tool did not see them.',
      'over-budget': 'The changes before it filled the limit. The AI tool did not see it.',
      unavailable: 'It could not be loaded. The AI tool did not see it.',
    },
    seen: 'Analyzed, but it fits no behavior.',
  },
  footer: {
    comments: (count: number) =>
      `${count} ${count === 1 ? 'comment' : 'comments'} of yours on these points`,
    wait: 'Wait for author',
    waiting: 'Waiting for author',
  },
  steps: 'Steps',
  findingCount: (count: number) => `${count} ${count === 1 ? 'point' : 'points'}`,
  /** On a connector, and before a step in the list. */
  relation: { calls: 'calls', supplies: 'supplies', tests: 'tests' },
  relationOut: {
    calls: (step: ReactNode) => <>calls {step}</>,
    supplies: (step: ReactNode) => <>supplies data to {step}</>,
    tests: (step: ReactNode) => <>tests {step}</>,
  },
  relationIn: {
    calls: (step: ReactNode) => <>called by {step}</>,
    supplies: (step: ReactNode) => <>gets data from {step}</>,
    tests: (step: ReactNode) => <>tested by {step}</>,
  },
  category: {
    bug: 'Bug',
    security: 'Security',
    performance: 'Performance',
    design: 'Design',
    accessibility: 'Accessibility',
  },
  impact: { high: 'High impact', medium: 'Medium impact', low: 'Low impact' },
  detail: {
    step: 'Selected step',
    related: 'Related steps',
  },
  viewChange: 'View change',
  openFile: 'Open file',
  partial: (count: number) =>
    `${count} ${count === 1 ? 'item' : 'items'} of the answer did not match the changes and ${count === 1 ? 'was' : 'were'} left out.`,
  truncated: (count: number) =>
    `${count} more ${count === 1 ? 'point was' : 'points were'} left out: at most 12 are shown.`,
  /** Why a file was not analyzed; next to its name. */
  skipped: {
    generated: 'generated',
    binary: 'binary',
    'too-large': 'too large',
    'over-budget': 'over the limit',
    unavailable: 'not loaded',
  },
  panel: {
    label: 'File list',
    guide: 'Guide',
    tree: 'Tree',
    other: 'Other changes',
    otherText: 'In no behavior. A file with a reason next to it was not analyzed.',
    viewed: 'Viewed',
    progress: (viewed: number, total: number) => `${viewed} of ${total} viewed`,
    next: 'Next unviewed',
    done: 'All files viewed',
    openGroup: (title: string) => `Open the first unviewed file of: ${title}`,
    missing: (overview: ReactNode) => (
      <>There is no analysis of this update here. Showing the file tree. {overview}</>
    ),
    analyzeAgain: 'Analyze on the Overview',
    sinceComparison: 'The guide covers all changes. This comparison shows the file tree.',
    showAll: 'Show all changes',
  },
  jump: {
    hidden: 'The cited line is hidden: only its whitespace changed.',
    reveal: 'Show whitespace changes in this file',
    missing: 'The cited line is not in the diff shown here. The file is open instead.',
    unavailable: 'The diff of this file could not be shown. The file is open instead.',
    dismiss: 'Close',
  },
  errors: {
    tooLarge: 'These changes are too large to analyze.',
    failed: (tool: string) => `${tool} could not analyze these changes.`,
    nothing: 'Nothing to analyze: every changed file was left out or could not be loaded.',
    unusable: (tool: string) =>
      `${tool} answered, but the answer does not match the changes. Nothing is shown from it.`,
  },
}

export const ptBR: Translation<typeof en> = {
  heading: 'Revisão',
  analyze: 'Analisar alterações',
  running: (tool) => `Analisando com ${tool}…`,
  runningNote: 'Um pull request grande pode levar alguns minutos.',
  start: 'Iniciar revisão guiada',
  headline: (total, attention, points) =>
    `${total} ${total === 1 ? 'comportamento mudou' : 'comportamentos mudaram'}. ${
      points === 0
        ? 'Nada foi apontado.'
        : attention === 0
          ? 'Nenhum pendente.'
          : `${attention} ${attention === 1 ? 'precisa' : 'precisam'} da sua atenção.`
    }`,
  note: 'Deduzido do diff por IA, que pode errar ou deixar problemas passar. Confira antes de comentar.',
  unverified:
    'A ferramenta relatou problemas, mas nenhum aponta para uma linha alterada, então eles não são mostrados.',
  tag: {
    points: (count) => `${count} ${count === 1 ? 'ponto' : 'pontos'}`,
    commented: (count) => `${count} ${count === 1 ? 'comentado' : 'comentados'}`,
    right: 'Está certo',
    none: 'Sem pontos',
    sensitive: 'Arquivo sensível',
    unseen: (count) => `${count} não ${count === 1 ? 'analisado' : 'analisados'}`,
  },
  cases: {
    when: 'Cenário',
    before: 'Antes',
    after: 'Depois',
    same: 'Igual',
    change: { better: 'melhor', worse: 'problema' },
    inferred: 'Deduzido',
    inferredTitle: 'Nenhuma linha alterada mostra isto diretamente. Teste antes de confiar.',
  },
  story: {
    before: 'Antes',
    after: 'Depois',
    passes: (from, to) => `${from} para ${to}`,
    outcome: { good: 'melhor', bad: 'problema' },
    same: 'Igual antes e depois',
    inferred: 'Deduzido, nenhuma linha alterada mostra isto',
    allInferred:
      'Nenhuma linha alterada mostra esta história diretamente. Experimente antes de confiar nela.',
    previous: 'Anterior',
    next: 'Próximo',
    step: (step, total) => `Passo ${step} de ${total}`,
    steps: (total) => `${total} passos`,
  },
  points: {
    heading: 'O que apontar para o autor',
    toRead: 'Vale ler',
    topic: {
      access: 'Acesso',
      secrets: 'Segredos',
      deletion: 'Perda de dados',
      migration: 'Migração',
      concurrency: 'Concorrência',
      external: 'Dados enviados',
    },
    verify: 'Como verificar',
    comment: 'Comentar na linha',
    viewCode: 'Ver no código',
    dismiss: 'Não é problema',
    dismissed: 'Não é problema',
    reopen: 'Reabrir',
    commented: 'Comentado',
    sending: 'Enviando…',
    viewComment: 'Ver comentário',
    suggested: 'Texto sugerido. Ele é publicado assim que você enviar.',
  },
  sensitive: {
    pipeline: 'Muda como o projeto é compilado ou publicado.',
    database: 'Muda o banco de dados.',
    dependencies: 'Muda as dependências do projeto.',
    infrastructure: 'Muda onde ou como o produto roda.',
    credentials: 'O nome sugere login, permissões ou segredos.',
  },
  tryIt: 'Como testar',
  unsure: 'O diff não mostra',
  extra: {
    label: 'Mais sobre este comportamento',
    story: 'Passo a passo',
    map: 'Mapa',
    files: (count) => `Arquivos (${count})`,
    unlinked: (count) =>
      count === 1
        ? '1 arquivo sem relação no diff está só em Arquivos.'
        : `${count} arquivos sem relação no diff estão só em Arquivos.`,
  },
  right: 'Está certo',
  rightTitle: 'Anotação sua, que fica só nesta aba, para esta análise. Não é um voto.',
  other: {
    title: (count) => `${count} ${count === 1 ? 'arquivo' : 'arquivos'} fora destes comportamentos`,
    unseen: {
      generated: 'Arquivo gerado, deixado de fora de propósito.',
      binary: 'Arquivo binário. A ferramenta de IA não o viu.',
      'too-large': 'As alterações são grandes demais. A ferramenta de IA não as viu.',
      'over-budget': 'As alterações anteriores ocuparam o limite. A ferramenta de IA não o viu.',
      unavailable: 'Não foi possível carregar. A ferramenta de IA não o viu.',
    },
    seen: 'Analisado, mas não faz parte de nenhum comportamento.',
  },
  footer: {
    comments: (count) =>
      `${count} ${count === 1 ? 'comentário seu' : 'comentários seus'} nestes pontos`,
    wait: 'Aguardar o autor',
    waiting: 'Aguardando o autor',
  },
  steps: 'Etapas',
  findingCount: (count) => `${count} ${count === 1 ? 'ponto' : 'pontos'}`,
  relation: { calls: 'chama', supplies: 'fornece', tests: 'testa' },
  relationOut: {
    calls: (step) => <>chama {step}</>,
    supplies: (step) => <>fornece dados para {step}</>,
    tests: (step) => <>testa {step}</>,
  },
  relationIn: {
    calls: (step) => <>chamado por {step}</>,
    supplies: (step) => <>recebe dados de {step}</>,
    tests: (step) => <>testado por {step}</>,
  },
  category: {
    bug: 'Bug',
    security: 'Segurança',
    performance: 'Desempenho',
    design: 'Design',
    accessibility: 'Acessibilidade',
  },
  impact: { high: 'Impacto alto', medium: 'Impacto médio', low: 'Impacto baixo' },
  detail: {
    step: 'Etapa selecionada',
    related: 'Etapas relacionadas',
  },
  viewChange: 'Ver alteração',
  openFile: 'Abrir arquivo',
  partial: (count) =>
    count === 1
      ? '1 item da resposta não corresponde às alterações e ficou de fora.'
      : `${count} itens da resposta não correspondem às alterações e ficaram de fora.`,
  truncated: (count) =>
    count === 1
      ? 'Mais 1 ponto ficou de fora: são mostrados no máximo 12.'
      : `Mais ${count} pontos ficaram de fora: são mostrados no máximo 12.`,
  skipped: {
    generated: 'gerado',
    binary: 'binário',
    'too-large': 'grande demais',
    'over-budget': 'acima do limite',
    unavailable: 'não carregado',
  },
  panel: {
    label: 'Lista de arquivos',
    guide: 'Guia',
    tree: 'Árvore',
    other: 'Outras alterações',
    otherText: 'Fora dos comportamentos. Os arquivos com um motivo ao lado não foram analisados.',
    viewed: 'Visto',
    progress: (viewed, total) => `${viewed} de ${total} ${total === 1 ? 'visto' : 'vistos'}`,
    next: 'Próximo não visto',
    done: 'Todos os arquivos vistos',
    openGroup: (title) => `Abrir o primeiro arquivo não visto de: ${title}`,
    missing: (overview) => (
      <>Não há análise desta atualização aqui. Mostrando a árvore de arquivos. {overview}</>
    ),
    analyzeAgain: 'Analisar na Visão geral',
    sinceComparison:
      'O guia cobre todas as alterações. Esta comparação mostra a árvore de arquivos.',
    showAll: 'Mostrar todas as alterações',
  },
  jump: {
    hidden: 'A linha citada está oculta: só os espaços mudaram nela.',
    reveal: 'Mostrar alterações de espaços neste arquivo',
    missing: 'A linha citada não está no diff mostrado aqui. O arquivo foi aberto no lugar dela.',
    unavailable:
      'Não foi possível mostrar o diff deste arquivo. O arquivo foi aberto no lugar da linha.',
    dismiss: 'Fechar',
  },
  errors: {
    tooLarge: 'Estas alterações são grandes demais para analisar.',
    failed: (tool) => `${tool} não conseguiu analisar estas alterações.`,
    nothing:
      'Nada para analisar: todos os arquivos alterados ficaram de fora ou não puderam ser carregados.',
    unusable: (tool) =>
      `${tool} respondeu, mas a resposta não corresponde às alterações. Nada dela é mostrado.`,
  },
}

export const es: Translation<typeof en> = {
  heading: 'Revisión',
  analyze: 'Analizar cambios',
  running: (tool) => `Analizando con ${tool}…`,
  runningNote: 'Un pull request grande puede tardar unos minutos.',
  start: 'Iniciar revisión guiada',
  headline: (total, attention, points) =>
    `${total} ${total === 1 ? 'comportamiento cambió' : 'comportamientos cambiaron'}. ${
      points === 0
        ? 'No se señaló nada.'
        : attention === 0
          ? 'Ninguno pendiente.'
          : `${attention} ${attention === 1 ? 'necesita' : 'necesitan'} tu atención.`
    }`,
  note: 'Deducido del diff por IA, que puede equivocarse o pasar por alto problemas. Compruébalo antes de comentar.',
  unverified:
    'La herramienta informó problemas, pero ninguno apunta a una línea modificada, así que no se muestran.',
  tag: {
    points: (count) => `${count} ${count === 1 ? 'punto' : 'puntos'}`,
    commented: (count) => `${count} ${count === 1 ? 'comentado' : 'comentados'}`,
    right: 'Está bien',
    none: 'Sin puntos',
    sensitive: 'Archivo sensible',
    unseen: (count) => `${count} sin analizar`,
  },
  cases: {
    when: 'Escenario',
    before: 'Antes',
    after: 'Después',
    same: 'Igual',
    change: { better: 'mejor', worse: 'problema' },
    inferred: 'Deducido',
    inferredTitle: 'Ninguna línea modificada lo muestra directamente. Pruébalo antes de confiar.',
  },
  story: {
    before: 'Antes',
    after: 'Después',
    passes: (from, to) => `${from} a ${to}`,
    outcome: { good: 'mejor', bad: 'problema' },
    same: 'Igual antes y después',
    inferred: 'Deducido, ninguna línea modificada lo muestra',
    allInferred:
      'Ninguna línea modificada muestra esta historia directamente. Pruébala antes de confiar en ella.',
    previous: 'Anterior',
    next: 'Siguiente',
    step: (step, total) => `Paso ${step} de ${total}`,
    steps: (total) => `${total} pasos`,
  },
  points: {
    heading: 'Qué señalar al autor',
    toRead: 'Conviene leerlo',
    topic: {
      access: 'Acceso',
      secrets: 'Secretos',
      deletion: 'Pérdida de datos',
      migration: 'Migración',
      concurrency: 'Concurrencia',
      external: 'Datos enviados',
    },
    verify: 'Cómo comprobarlo',
    comment: 'Comentar en la línea',
    viewCode: 'Ver en el código',
    dismiss: 'No es un problema',
    dismissed: 'No es un problema',
    reopen: 'Reabrir',
    commented: 'Comentado',
    sending: 'Enviando…',
    viewComment: 'Ver comentario',
    suggested: 'Texto sugerido. Se publica en cuanto lo envías.',
  },
  sensitive: {
    pipeline: 'Cambia cómo se compila o publica el proyecto.',
    database: 'Cambia la base de datos.',
    dependencies: 'Cambia las dependencias del proyecto.',
    infrastructure: 'Cambia dónde o cómo se ejecuta el producto.',
    credentials: 'Su nombre sugiere inicio de sesión, permisos o secretos.',
  },
  tryIt: 'Cómo probarlo',
  unsure: 'El diff no muestra',
  extra: {
    label: 'Más sobre este comportamiento',
    story: 'Paso a paso',
    map: 'Mapa',
    files: (count) => `Archivos (${count})`,
    unlinked: (count) =>
      count === 1
        ? '1 archivo sin relación en el diff está solo en Archivos.'
        : `${count} archivos sin relación en el diff están solo en Archivos.`,
  },
  right: 'Está bien',
  rightTitle: 'Una nota tuya, solo en esta pestaña y para este análisis. No es un voto.',
  other: {
    title: (count) =>
      `${count} ${count === 1 ? 'archivo' : 'archivos'} fuera de estos comportamientos`,
    unseen: {
      generated: 'Archivo generado, excluido a propósito.',
      binary: 'Un archivo binario. La herramienta de IA no lo vio.',
      'too-large': 'Sus cambios son demasiado grandes. La herramienta de IA no los vio.',
      'over-budget': 'Los cambios anteriores llenaron el límite. La herramienta de IA no lo vio.',
      unavailable: 'No se pudo cargar. La herramienta de IA no lo vio.',
    },
    seen: 'Analizado, pero no encaja en ningún comportamiento.',
  },
  footer: {
    comments: (count) =>
      `${count} ${count === 1 ? 'comentario tuyo' : 'comentarios tuyos'} en estos puntos`,
    wait: 'Esperar al autor',
    waiting: 'Esperando al autor',
  },
  steps: 'Pasos',
  findingCount: (count) => `${count} ${count === 1 ? 'punto' : 'puntos'}`,
  relation: { calls: 'llama', supplies: 'aporta', tests: 'prueba' },
  relationOut: {
    calls: (step) => <>llama a {step}</>,
    supplies: (step) => <>aporta datos a {step}</>,
    tests: (step) => <>prueba {step}</>,
  },
  relationIn: {
    calls: (step) => <>llamado por {step}</>,
    supplies: (step) => <>recibe datos de {step}</>,
    tests: (step) => <>probado por {step}</>,
  },
  category: {
    bug: 'Error',
    security: 'Seguridad',
    performance: 'Rendimiento',
    design: 'Diseño',
    accessibility: 'Accesibilidad',
  },
  impact: { high: 'Impacto alto', medium: 'Impacto medio', low: 'Impacto bajo' },
  detail: {
    step: 'Paso seleccionado',
    related: 'Pasos relacionados',
  },
  viewChange: 'Ver el cambio',
  openFile: 'Abrir archivo',
  partial: (count) =>
    count === 1
      ? '1 elemento de la respuesta no coincide con los cambios y quedó fuera.'
      : `${count} elementos de la respuesta no coinciden con los cambios y quedaron fuera.`,
  truncated: (count) =>
    count === 1
      ? '1 punto más quedó fuera: se muestran 12 como máximo.'
      : `${count} puntos más quedaron fuera: se muestran 12 como máximo.`,
  skipped: {
    generated: 'generado',
    binary: 'binario',
    'too-large': 'demasiado grande',
    'over-budget': 'sobre el límite',
    unavailable: 'no cargado',
  },
  panel: {
    label: 'Lista de archivos',
    guide: 'Guía',
    tree: 'Árbol',
    other: 'Otros cambios',
    otherText: 'Fuera de los comportamientos. Los archivos con un motivo al lado no se analizaron.',
    viewed: 'Visto',
    progress: (viewed, total) => `${viewed} de ${total} ${total === 1 ? 'visto' : 'vistos'}`,
    next: 'Siguiente no visto',
    done: 'Todos los archivos vistos',
    openGroup: (title) => `Abrir el primer archivo no visto de: ${title}`,
    missing: (overview) => (
      <>
        No hay un análisis de esta actualización aquí. Se muestra el árbol de archivos. {overview}
      </>
    ),
    analyzeAgain: 'Analizar en la Vista general',
    sinceComparison:
      'La guía cubre todos los cambios. Esta comparación muestra el árbol de archivos.',
    showAll: 'Mostrar todos los cambios',
  },
  jump: {
    hidden: 'La línea citada está oculta: solo cambiaron sus espacios.',
    reveal: 'Mostrar los cambios de espacios en este archivo',
    missing: 'La línea citada no está en el diff que se muestra aquí. Se abrió el archivo.',
    unavailable: 'No se pudo mostrar el diff de este archivo. Se abrió el archivo.',
    dismiss: 'Cerrar',
  },
  errors: {
    tooLarge: 'Estos cambios son demasiado grandes para analizarlos.',
    failed: (tool) => `${tool} no pudo analizar estos cambios.`,
    nothing:
      'No hay nada que analizar: todos los archivos modificados quedaron fuera o no se pudieron cargar.',
    unusable: (tool) =>
      `${tool} respondió, pero la respuesta no coincide con los cambios. No se muestra nada de ella.`,
  },
}
