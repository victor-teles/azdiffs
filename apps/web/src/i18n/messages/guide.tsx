import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

/** The review map on the Overview, its findings, and the guide in the Files sidebar. */
export const en = {
  heading: 'Review map',
  analyze: 'Analyze changes',
  running: (tool: string) => `Analyzing with ${tool}…`,
  runningNote: 'A large pull request can take a few minutes.',
  start: 'Start guided review',
  inferred: 'Inferred from the diff',
  inferredTitle:
    'The AI tool named these steps and relations from the changed lines. They do not prove how the program behaves when it runs.',
  view: {
    label: 'Show the behavior as',
    story: 'Story',
    map: 'Map',
    list: 'List',
    /** Why only the list is shown. */
    noMap: {
      'no-links': 'No map: the diff shows no relation between these steps.',
      dense: 'No map: too many steps or relations to draw clearly.',
      cycle: 'No map: these steps lead back to each other.',
      'no-fit': 'No map: it does not fit in this width.',
    },
  },
  behaviors: {
    label: 'Behavior',
    /** `Behavior 1 of 3` */
    position: (position: number, total: number) => `Behavior ${position} of ${total}`,
    choose: (title: string) => `Behavior: ${title}. Choose another one`,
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
    takeaway: 'What it means',
    tryIt: 'Try it',
    unsure: 'Not in this diff',
  },
  evidence: {
    tests: 'Tests changed',
    noTests: 'No test changed for this behavior',
    checks: 'Checks for the whole pull request',
    checksLoading: 'Loading…',
    checksFailed: 'Could not be loaded',
    checksIncomplete: 'Some could not be loaded.',
    noChecks: 'None',
    failed: (count: number) => `${count} failed`,
    waiting: (count: number) => `${count} waiting`,
    passed: (count: number) => `${count} passed`,
    showChecks: 'Show checks',
  },
  answer: {
    label: 'Your answer',
    right: 'Looks right',
    tried: 'I tried it',
    asked: 'Asked',
    ask: 'Ask the author',
    askAgain: 'Ask again',
    note: 'Your own note, kept in this tab for this analysis only. It is not a vote.',
    unsent: 'You have an unsent comment in the discussion. It was not changed.',
    openUnsent: 'Open it',
    progress: (answered: number, total: number) =>
      `${answered} of ${total} ${total === 1 ? 'behavior' : 'behaviors'} answered`,
    all: (unopened: number) =>
      `You answered every behavior.${unopened > 0 ? ` ${unopened} to read in code not opened from here.` : ''}`,
  },
  mustRead: {
    heading: 'Read this in code',
    text: 'A mistake here is costly or hard to notice in the product. The rest of the change is not proven safe.',
    none: 'Nothing was singled out. That does not mean the change is safe.',
    topic: {
      access: 'Access',
      secrets: 'Secrets',
      deletion: 'Data loss',
      migration: 'Migration',
      concurrency: 'Timing',
      external: 'Data sent out',
    },
    unseen: 'Not analyzed',
    unseenWhy: {
      binary: 'A binary file. The AI tool did not see it.',
      'too-large': 'Its changes are too large. The AI tool did not see them.',
      'over-budget': 'The changes before it filled the limit. The AI tool did not see it.',
      unavailable: 'It could not be loaded. The AI tool did not see it.',
    },
    sensitive: 'Sensitive file',
    sensitiveWhy: {
      pipeline: 'Changes how the project is built or released.',
      database: 'Changes the database.',
      dependencies: 'Changes what the project depends on.',
      infrastructure: 'Changes where or how the product runs.',
      credentials: 'Its name suggests sign-in, permissions or secrets.',
    },
    ungrouped: 'In no behavior',
    ungroupedWhy: (count: number) =>
      `${count} changed ${count === 1 ? 'file is' : 'files are'} in no behavior, so no question covers ${count === 1 ? 'it' : 'them'}.`,
    showAll: (count: number) => `Show all ${count}`,
    opened: 'Opened',
  },
  steps: 'Steps',
  findingCount: (count: number) => `${count} ${count === 1 ? 'finding' : 'findings'}`,
  noFindingsHere: 'No findings',
  counts: {
    grouped: (grouped: number, total: number, other: number) =>
      `${grouped} of ${total} ${total === 1 ? 'file' : 'files'} grouped${other > 0 ? ` · ${other} other` : ''}`,
    analyzed: (included: number, skipped: number) =>
      `${included} analyzed${skipped > 0 ? ` · ${skipped} skipped` : ''}`,
  },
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
    suggestion: 'AI suggestion · needs verification',
    trigger: 'When',
    consequence: 'What may happen',
    evidence: 'Changed line',
    verify: 'How to check',
    /** `line 42, new version` */
    line: (line: number, side: 'additions' | 'deletions') =>
      `line ${line}, ${side === 'additions' ? 'new' : 'old'} version`,
    related: 'Related steps',
    findings: 'Findings',
  },
  viewChange: 'View change',
  openFile: 'Open file',
  findings: {
    heading: 'Findings',
    filter: 'Show',
    all: 'All',
    none: 'No findings in the analyzed changes',
    noneText: 'This is not a safety check: the tool only read the diff, and it can miss problems.',
    unverified: 'Could not verify the references',
    unverifiedText:
      'The tool reported findings, but none of them points to a line that changed in this update.',
    emptyFilter: 'No findings match this filter.',
    reset: 'Show all findings',
    showDismissed: (count: number) => `Show dismissed (${count})`,
    hideDismissed: 'Hide dismissed',
  },
  mark: {
    check: 'Mark as checked',
    dismiss: 'Dismiss',
    reopen: 'Reopen',
    checked: 'Checked',
    dismissed: 'Dismissed',
    note: 'Kept in this tab for this analysis only.',
  },
  partial: (count: number) =>
    `${count} ${count === 1 ? 'item' : 'items'} of the answer did not match the changes and ${count === 1 ? 'was' : 'were'} left out.`,
  truncated: (count: number) =>
    `${count} more ${count === 1 ? 'finding was' : 'findings were'} left out: at most 12 are shown.`,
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
  heading: 'Mapa da revisão',
  analyze: 'Analisar alterações',
  running: (tool) => `Analisando com ${tool}…`,
  runningNote: 'Um pull request grande pode levar alguns minutos.',
  start: 'Iniciar revisão guiada',
  inferred: 'Deduzido do diff',
  inferredTitle:
    'A ferramenta de IA deu nome a estas etapas e relações a partir das linhas alteradas. Elas não provam como o programa se comporta quando roda.',
  view: {
    label: 'Mostrar o comportamento como',
    story: 'História',
    map: 'Mapa',
    list: 'Lista',
    noMap: {
      'no-links': 'Sem mapa: o diff não mostra relação entre estas etapas.',
      dense: 'Sem mapa: há etapas ou relações demais para desenhar com clareza.',
      cycle: 'Sem mapa: estas etapas levam de volta umas às outras.',
      'no-fit': 'Sem mapa: ele não cabe nesta largura.',
    },
  },
  behaviors: {
    label: 'Comportamento',
    position: (position, total) => `Comportamento ${position} de ${total}`,
    choose: (title) => `Comportamento: ${title}. Escolher outro`,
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
    takeaway: 'O que significa',
    tryIt: 'Experimente',
    unsure: 'Não está neste diff',
  },
  evidence: {
    tests: 'Testes alterados',
    noTests: 'Nenhum teste mudou para este comportamento',
    checks: 'Verificações do pull request inteiro',
    checksLoading: 'Carregando…',
    checksFailed: 'Não foi possível carregar',
    checksIncomplete: 'Algumas não puderam ser carregadas.',
    noChecks: 'Nenhuma',
    failed: (count) => `${count} ${count === 1 ? 'falhou' : 'falharam'}`,
    waiting: (count) => `${count} em espera`,
    passed: (count) => `${count} ${count === 1 ? 'passou' : 'passaram'}`,
    showChecks: 'Mostrar verificações',
  },
  answer: {
    label: 'Sua resposta',
    right: 'Parece certo',
    tried: 'Eu testei',
    asked: 'Perguntado',
    ask: 'Perguntar ao autor',
    askAgain: 'Perguntar de novo',
    note: 'Anotação sua, que fica só nesta aba, para esta análise. Não é um voto.',
    unsent: 'Você tem um comentário não enviado na discussão. Ele não foi alterado.',
    openUnsent: 'Abrir',
    progress: (answered, total) =>
      `${answered} de ${total} ${total === 1 ? 'comportamento respondido' : 'comportamentos respondidos'}`,
    all: (unopened) =>
      `Você respondeu a todos os comportamentos.${unopened > 0 ? ` ${unopened} para ler no código, ainda não ${unopened === 1 ? 'aberto' : 'abertos'} por aqui.` : ''}`,
  },
  mustRead: {
    heading: 'Leia isto no código',
    text: 'Um erro aqui custa caro ou é difícil de notar no produto. O resto da alteração não está provado como seguro.',
    none: 'Nada foi destacado. Isso não significa que a alteração é segura.',
    topic: {
      access: 'Acesso',
      secrets: 'Segredos',
      deletion: 'Perda de dados',
      migration: 'Migração',
      concurrency: 'Concorrência',
      external: 'Dados enviados',
    },
    unseen: 'Não analisado',
    unseenWhy: {
      binary: 'Arquivo binário. A ferramenta de IA não o viu.',
      'too-large': 'As alterações são grandes demais. A ferramenta de IA não as viu.',
      'over-budget': 'As alterações anteriores ocuparam o limite. A ferramenta de IA não o viu.',
      unavailable: 'Não foi possível carregar. A ferramenta de IA não o viu.',
    },
    sensitive: 'Arquivo sensível',
    sensitiveWhy: {
      pipeline: 'Muda como o projeto é compilado ou publicado.',
      database: 'Muda o banco de dados.',
      dependencies: 'Muda as dependências do projeto.',
      infrastructure: 'Muda onde ou como o produto roda.',
      credentials: 'O nome sugere login, permissões ou segredos.',
    },
    ungrouped: 'Fora dos comportamentos',
    ungroupedWhy: (count) =>
      count === 1
        ? '1 arquivo alterado está fora dos comportamentos, então nenhuma pergunta o cobre.'
        : `${count} arquivos alterados estão fora dos comportamentos, então nenhuma pergunta os cobre.`,
    showAll: (count) => `Mostrar todos (${count})`,
    opened: 'Aberto',
  },
  steps: 'Etapas',
  findingCount: (count) => `${count} ${count === 1 ? 'achado' : 'achados'}`,
  noFindingsHere: 'Nenhum achado',
  counts: {
    grouped: (grouped, total, other) =>
      `${grouped} de ${total} ${total === 1 ? 'arquivo agrupado' : 'arquivos agrupados'}${other > 0 ? ` · ${other} ${other === 1 ? 'outro' : 'outros'}` : ''}`,
    analyzed: (included, skipped) =>
      `${included} ${included === 1 ? 'analisado' : 'analisados'}${skipped > 0 ? ` · ${skipped} ${skipped === 1 ? 'ignorado' : 'ignorados'}` : ''}`,
  },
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
    suggestion: 'Sugestão de IA · precisa de verificação',
    trigger: 'Quando',
    consequence: 'O que pode acontecer',
    evidence: 'Linha alterada',
    verify: 'Como verificar',
    line: (line, side) => `linha ${line}, versão ${side === 'additions' ? 'nova' : 'antiga'}`,
    related: 'Etapas relacionadas',
    findings: 'Achados',
  },
  viewChange: 'Ver alteração',
  openFile: 'Abrir arquivo',
  findings: {
    heading: 'Achados',
    filter: 'Mostrar',
    all: 'Todos',
    none: 'Nenhum achado nas alterações analisadas',
    noneText:
      'Isto não é uma verificação de segurança: a ferramenta só leu o diff e pode deixar problemas passar.',
    unverified: 'Não foi possível verificar as referências',
    unverifiedText:
      'A ferramenta relatou achados, mas nenhum aponta para uma linha alterada nesta atualização.',
    emptyFilter: 'Nenhum achado corresponde a este filtro.',
    reset: 'Mostrar todos os achados',
    showDismissed: (count) => `Mostrar descartados (${count})`,
    hideDismissed: 'Ocultar descartados',
  },
  mark: {
    check: 'Marcar como verificado',
    dismiss: 'Descartar',
    reopen: 'Reabrir',
    checked: 'Verificado',
    dismissed: 'Descartado',
    note: 'Fica só nesta aba, para esta análise.',
  },
  partial: (count) =>
    count === 1
      ? '1 item da resposta não corresponde às alterações e ficou de fora.'
      : `${count} itens da resposta não correspondem às alterações e ficaram de fora.`,
  truncated: (count) =>
    count === 1
      ? 'Mais 1 achado ficou de fora: são mostrados no máximo 12.'
      : `Mais ${count} achados ficaram de fora: são mostrados no máximo 12.`,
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
  heading: 'Mapa de la revisión',
  analyze: 'Analizar cambios',
  running: (tool) => `Analizando con ${tool}…`,
  runningNote: 'Un pull request grande puede tardar unos minutos.',
  start: 'Iniciar revisión guiada',
  inferred: 'Deducido del diff',
  inferredTitle:
    'La herramienta de IA nombró estos pasos y relaciones a partir de las líneas modificadas. No demuestran cómo se comporta el programa al ejecutarse.',
  view: {
    label: 'Mostrar el comportamiento como',
    story: 'Historia',
    map: 'Mapa',
    list: 'Lista',
    noMap: {
      'no-links': 'Sin mapa: el diff no muestra relación entre estos pasos.',
      dense: 'Sin mapa: hay demasiados pasos o relaciones para dibujarlos con claridad.',
      cycle: 'Sin mapa: estos pasos llevan de vuelta unos a otros.',
      'no-fit': 'Sin mapa: no cabe en este ancho.',
    },
  },
  behaviors: {
    label: 'Comportamiento',
    position: (position, total) => `Comportamiento ${position} de ${total}`,
    choose: (title) => `Comportamiento: ${title}. Elegir otro`,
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
    takeaway: 'Qué significa',
    tryIt: 'Pruébalo',
    unsure: 'No está en este diff',
  },
  evidence: {
    tests: 'Pruebas modificadas',
    noTests: 'Ninguna prueba cambió para este comportamiento',
    checks: 'Comprobaciones de todo el pull request',
    checksLoading: 'Cargando…',
    checksFailed: 'No se pudieron cargar',
    checksIncomplete: 'Algunas no se pudieron cargar.',
    noChecks: 'Ninguna',
    failed: (count) => `${count} ${count === 1 ? 'falló' : 'fallaron'}`,
    waiting: (count) => `${count} en espera`,
    passed: (count) => `${count} ${count === 1 ? 'pasó' : 'pasaron'}`,
    showChecks: 'Mostrar comprobaciones',
  },
  answer: {
    label: 'Tu respuesta',
    right: 'Parece correcto',
    tried: 'Lo probé',
    asked: 'Preguntado',
    ask: 'Preguntar al autor',
    askAgain: 'Preguntar de nuevo',
    note: 'Una nota tuya, solo en esta pestaña y para este análisis. No es un voto.',
    unsent: 'Tienes un comentario sin enviar en la discusión. No se modificó.',
    openUnsent: 'Abrirlo',
    progress: (answered, total) =>
      `${answered} de ${total} ${total === 1 ? 'comportamiento respondido' : 'comportamientos respondidos'}`,
    all: (unopened) =>
      `Respondiste a todos los comportamientos.${unopened > 0 ? ` ${unopened} por leer en el código, aún sin abrir desde aquí.` : ''}`,
  },
  mustRead: {
    heading: 'Lee esto en el código',
    text: 'Un error aquí sale caro o es difícil de notar en el producto. No está demostrado que el resto del cambio sea seguro.',
    none: 'No se destacó nada. Eso no significa que el cambio sea seguro.',
    topic: {
      access: 'Acceso',
      secrets: 'Secretos',
      deletion: 'Pérdida de datos',
      migration: 'Migración',
      concurrency: 'Concurrencia',
      external: 'Datos enviados',
    },
    unseen: 'No analizado',
    unseenWhy: {
      binary: 'Un archivo binario. La herramienta de IA no lo vio.',
      'too-large': 'Sus cambios son demasiado grandes. La herramienta de IA no los vio.',
      'over-budget': 'Los cambios anteriores llenaron el límite. La herramienta de IA no lo vio.',
      unavailable: 'No se pudo cargar. La herramienta de IA no lo vio.',
    },
    sensitive: 'Archivo sensible',
    sensitiveWhy: {
      pipeline: 'Cambia cómo se compila o publica el proyecto.',
      database: 'Cambia la base de datos.',
      dependencies: 'Cambia las dependencias del proyecto.',
      infrastructure: 'Cambia dónde o cómo se ejecuta el producto.',
      credentials: 'Su nombre sugiere inicio de sesión, permisos o secretos.',
    },
    ungrouped: 'Sin comportamiento',
    ungroupedWhy: (count) =>
      count === 1
        ? '1 archivo modificado no está en ningún comportamiento, así que ninguna pregunta lo cubre.'
        : `${count} archivos modificados no están en ningún comportamiento, así que ninguna pregunta los cubre.`,
    showAll: (count) => `Mostrar los ${count}`,
    opened: 'Abierto',
  },
  steps: 'Pasos',
  findingCount: (count) => `${count} ${count === 1 ? 'hallazgo' : 'hallazgos'}`,
  noFindingsHere: 'Sin hallazgos',
  counts: {
    grouped: (grouped, total, other) =>
      `${grouped} de ${total} ${total === 1 ? 'archivo agrupado' : 'archivos agrupados'}${other > 0 ? ` · ${other} ${other === 1 ? 'otro' : 'otros'}` : ''}`,
    analyzed: (included, skipped) =>
      `${included} ${included === 1 ? 'analizado' : 'analizados'}${skipped > 0 ? ` · ${skipped} ${skipped === 1 ? 'omitido' : 'omitidos'}` : ''}`,
  },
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
    suggestion: 'Sugerencia de IA · necesita verificación',
    trigger: 'Cuándo',
    consequence: 'Qué puede pasar',
    evidence: 'Línea modificada',
    verify: 'Cómo comprobarlo',
    line: (line, side) => `línea ${line}, versión ${side === 'additions' ? 'nueva' : 'anterior'}`,
    related: 'Pasos relacionados',
    findings: 'Hallazgos',
  },
  viewChange: 'Ver el cambio',
  openFile: 'Abrir archivo',
  findings: {
    heading: 'Hallazgos',
    filter: 'Mostrar',
    all: 'Todos',
    none: 'Sin hallazgos en los cambios analizados',
    noneText:
      'Esto no es una comprobación de seguridad: la herramienta solo leyó el diff y puede pasar por alto problemas.',
    unverified: 'No se pudieron verificar las referencias',
    unverifiedText:
      'La herramienta informó hallazgos, pero ninguno apunta a una línea modificada en esta actualización.',
    emptyFilter: 'Ningún hallazgo coincide con este filtro.',
    reset: 'Mostrar todos los hallazgos',
    showDismissed: (count) => `Mostrar descartados (${count})`,
    hideDismissed: 'Ocultar descartados',
  },
  mark: {
    check: 'Marcar como comprobado',
    dismiss: 'Descartar',
    reopen: 'Reabrir',
    checked: 'Comprobado',
    dismissed: 'Descartado',
    note: 'Se guarda solo en esta pestaña, para este análisis.',
  },
  partial: (count) =>
    count === 1
      ? '1 elemento de la respuesta no coincide con los cambios y quedó fuera.'
      : `${count} elementos de la respuesta no coinciden con los cambios y quedaron fuera.`,
  truncated: (count) =>
    count === 1
      ? '1 hallazgo más quedó fuera: se muestran 12 como máximo.'
      : `${count} hallazgos más quedaron fuera: se muestran 12 como máximo.`,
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
