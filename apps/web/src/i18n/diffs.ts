// The diff viewer's own words (@pierre/diffs: collapsed-line separators, expand buttons,
// the search panel) follow the page's language. The library keeps one shared message
// table and re-renders its views when it changes. Messages use its ICU-style syntax.
import { type DiffsMessages, i18n } from '@pierre/diffs'
import { getLocale, type Locale, subscribeLocale } from './locale.ts'

const MESSAGES: Readonly<Record<Exclude<Locale, 'en'>, DiffsMessages>> = {
  'pt-BR': {
    unmodifiedLines: '{count, plural, one {# linha sem alteração} other {# linhas sem alteração}}',
    unknownUnmodifiedLines: 'Pode haver mais contexto sem alteração',
    expandAll: 'Expandir tudo',
    expandLine: 'Mostrar a linha inteira',
    noNewlineAtEndOfFile: 'Sem quebra de linha no fim do arquivo',
    acceptCurrentChange: 'Aceitar a alteração atual',
    acceptIncomingChange: 'Aceitar a alteração recebida',
    acceptBoth: 'Aceitar as duas',
    searchPlaceholder: 'Buscar',
    replacePlaceholder: 'Substituir',
    noSearchResults: '0/0',
    searching: 'Buscando…',
    searchResultCount: '{count, plural, one {# resultado} other {# resultados}}',
    searchResultPosition: '{index}/{count}',
    matchCase: 'Diferenciar maiúsculas',
    wholeWord: 'Palavra inteira',
    regularExpression: 'Regex',
    replaceMatch: 'Substituir',
    replaceAllMatches: 'Substituir tudo',
    previousMatch: 'Anterior',
    nextMatch: 'Próximo',
    closeSearch: 'Fechar',
    toggleReplace: 'Mostrar ou ocultar substituir',
  },
  es: {
    unmodifiedLines: '{count, plural, one {# línea sin cambios} other {# líneas sin cambios}}',
    unknownUnmodifiedLines: 'Puede haber más contexto sin cambios',
    expandAll: 'Expandir todo',
    expandLine: 'Mostrar la línea completa',
    noNewlineAtEndOfFile: 'Sin salto de línea al final del archivo',
    acceptCurrentChange: 'Aceptar el cambio actual',
    acceptIncomingChange: 'Aceptar el cambio entrante',
    acceptBoth: 'Aceptar ambos',
    searchPlaceholder: 'Buscar',
    replacePlaceholder: 'Reemplazar',
    noSearchResults: '0/0',
    searching: 'Buscando…',
    searchResultCount: '{count, plural, one {# resultado} other {# resultados}}',
    searchResultPosition: '{index}/{count}',
    matchCase: 'Coincidir mayúsculas',
    wholeWord: 'Palabra completa',
    regularExpression: 'Regex',
    replaceMatch: 'Reemplazar',
    replaceAllMatches: 'Reemplazar todo',
    previousMatch: 'Anterior',
    nextMatch: 'Siguiente',
    closeSearch: 'Cerrar',
    toggleReplace: 'Mostrar u ocultar reemplazar',
  },
}

function apply(locale: Locale): void {
  i18n.set(locale === 'en' ? { locale } : { locale, messages: MESSAGES[locale] })
}

/** Keeps the diff viewer's words in the page's language from now on. */
export function syncDiffsLanguage(): void {
  apply(getLocale())
  subscribeLocale(() => apply(getLocale()))
}
