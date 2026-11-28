// The language picker in the sidebar's footer: a globe and the current language's short
// code; the menu lists each language in its own words.
import { GlobeIcon } from '../components/ui/icons.tsx'
import { MenuButton } from '../components/ui/menu.tsx'
import { LOCALE_NAMES, LOCALES, setLocale, useLocale, useT } from './index.ts'

export function LanguageMenu() {
  const locale = useLocale()
  const t = useT()
  return (
    <MenuButton
      label={t.language.label}
      align="end"
      side="top"
      entries={LOCALES.map((candidate) => ({
        kind: 'radio' as const,
        label: <span lang={candidate}>{LOCALE_NAMES[candidate]}</span>,
        checked: candidate === locale,
        onSelect: () => setLocale(candidate),
        testId: `language-${candidate}`,
      }))}
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label={t.language.current(LOCALE_NAMES[locale])}
          title={t.language.current(LOCALE_NAMES[locale])}
          data-testid="language-menu"
          className="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-muted hover:bg-hover hover:text-fg"
        >
          <GlobeIcon className="size-3.5" />
          <span aria-hidden="true">{locale.split('-')[0]?.toUpperCase()}</span>
        </button>
      )}
    />
  )
}
