import { useState } from 'react'
import { Icon } from './Icon'

const THEMES = { light: 'Light', dark: 'Dark', device: 'Match device' }
type Theme = keyof typeof THEMES

/** Saved under the name that public/theme.js reads at the next start. */
function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'device') delete root.dataset.theme
  else root.dataset.theme = theme
  try {
    if (theme === 'device') localStorage.removeItem('doctools-theme')
    else localStorage.setItem('doctools-theme', theme)
  } catch {
    // Storage is blocked: the choice lasts until the app closes.
  }
}

/** An icon over a real select, so each device shows its own familiar picker. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = document.documentElement.dataset.theme
    return saved === 'light' || saved === 'dark' ? saved : 'device'
  })
  return (
    <span className="theme">
      <select
        aria-label="Theme"
        title={`Theme: ${THEMES[theme]}`}
        value={theme}
        onChange={(event) => {
          const next = event.target.value as Theme
          applyTheme(next)
          setTheme(next)
        }}
      >
        {Object.entries(THEMES).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
      <Icon name={theme} />
    </span>
  )
}
