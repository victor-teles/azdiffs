import type { Translation } from '../types.ts'

export const en = {
  /** Shown for a moment less than a minute ago. */
  justNow: 'just now',
  /** Compact ages for dense lists: `5d`, `1mo`, `now`. */
  short: {
    now: 'now',
    years: (count: number) => `${count}y`,
    months: (count: number) => `${count}mo`,
    weeks: (count: number) => `${count}w`,
    days: (count: number) => `${count}d`,
    hours: (count: number) => `${count}h`,
    minutes: (count: number) => `${count}m`,
  },
}

export const ptBR: Translation<typeof en> = {
  justNow: 'agora mesmo',
  short: {
    now: 'agora',
    years: (count) => `${count}a`,
    months: (count) => `${count}mês`,
    weeks: (count) => `${count}sem`,
    days: (count) => `${count}d`,
    hours: (count) => `${count}h`,
    minutes: (count) => `${count}min`,
  },
}

export const es: Translation<typeof en> = {
  justNow: 'justo ahora',
  short: {
    now: 'ahora',
    years: (count) => `${count}a`,
    months: (count) => `${count}mes`,
    weeks: (count) => `${count}sem`,
    days: (count) => `${count}d`,
    hours: (count) => `${count}h`,
    minutes: (count) => `${count}min`,
  },
}
