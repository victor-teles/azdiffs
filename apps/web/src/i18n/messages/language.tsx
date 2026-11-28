import type { Translation } from '../types.ts'

export const en = {
  label: 'Language',
  /** The picker's button: `Language: English` */
  current: (name: string) => `Language: ${name}`,
}

export const ptBR: Translation<typeof en> = {
  label: 'Idioma',
  current: (name) => `Idioma: ${name}`,
}

export const es: Translation<typeof en> = {
  label: 'Idioma',
  current: (name) => `Idioma: ${name}`,
}
