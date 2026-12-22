// The page's words in every language azdiffs speaks. English is the source: each other
// language must have the same keys (checked by the compiler through `Translation`).
//
// In a component: `const t = useT()` then `t.files.title`; the component re-renders when
// the language changes. Outside React (pure helpers): `messages()`, called while rendering.
import { useSyncExternalStore } from 'react'
import { DEFAULT_LOCALE, getLocale, type Locale, subscribeLocale } from './locale.ts'
import * as commits from './messages/commits.tsx'
import * as common from './messages/common.tsx'
import * as conflicts from './messages/conflicts.tsx'
import * as feedback from './messages/feedback.tsx'
import * as files from './messages/files.tsx'
import * as guide from './messages/guide.tsx'
import * as home from './messages/home.tsx'
import * as inbox from './messages/inbox.tsx'
import * as language from './messages/language.tsx'
import * as merge from './messages/merge.tsx'
import * as overview from './messages/overview.tsx'
import * as pullRequest from './messages/pull-request.tsx'
import * as review from './messages/review.tsx'
import * as reviewPoint from './messages/review-point.tsx'
import * as session from './messages/session.tsx'
import * as summary from './messages/summary.tsx'
import * as time from './messages/time.tsx'

const en = {
  common: common.en,
  commits: commits.en,
  conflicts: conflicts.en,
  feedback: feedback.en,
  files: files.en,
  guide: guide.en,
  home: home.en,
  inbox: inbox.en,
  language: language.en,
  merge: merge.en,
  overview: overview.en,
  pullRequest: pullRequest.en,
  review: review.en,
  reviewPoint: reviewPoint.en,
  session: session.en,
  summary: summary.en,
  time: time.en,
}

export type Messages = typeof en

const ptBR: Messages = {
  common: common.ptBR,
  commits: commits.ptBR,
  conflicts: conflicts.ptBR,
  feedback: feedback.ptBR,
  files: files.ptBR,
  guide: guide.ptBR,
  home: home.ptBR,
  inbox: inbox.ptBR,
  language: language.ptBR,
  merge: merge.ptBR,
  overview: overview.ptBR,
  pullRequest: pullRequest.ptBR,
  review: review.ptBR,
  reviewPoint: reviewPoint.ptBR,
  session: session.ptBR,
  summary: summary.ptBR,
  time: time.ptBR,
}

const es: Messages = {
  common: common.es,
  commits: commits.es,
  conflicts: conflicts.es,
  feedback: feedback.es,
  files: files.es,
  guide: guide.es,
  home: home.es,
  inbox: inbox.es,
  language: language.es,
  merge: merge.es,
  overview: overview.es,
  pullRequest: pullRequest.es,
  review: review.es,
  reviewPoint: reviewPoint.es,
  session: session.es,
  summary: summary.es,
  time: time.es,
}

export const CATALOGS: Readonly<Record<Locale, Messages>> = { en, 'pt-BR': ptBR, es }

/** The words in the current language, for code outside React (call it while rendering). */
export function messages(locale: Locale = getLocale()): Messages {
  return CATALOGS[locale]
}

/** The current language; the component re-renders when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, () => DEFAULT_LOCALE)
}

/** The words in the current language; the component re-renders when it changes. */
export function useT(): Messages {
  return CATALOGS[useLocale()]
}

export { getLocale, LOCALE_NAMES, LOCALES, type Locale, setLocale } from './locale.ts'
