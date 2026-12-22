import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '../../lib/themeContext'

/** Light, dark, or whatever the device uses (the default). */
export const CitizenThemeToggle = ({ className = '', showLabels = false }) => {
  const { theme, setTheme } = useTheme()

  const options = [
    { value: 'light', label: 'Light', Icon: Sun },
    { value: 'dark', label: 'Dark', Icon: Moon },
    { value: 'system', label: 'Device', Icon: Monitor },
  ]

  return (
    <div
      role="radiogroup"
      aria-label="Color theme selection"
      className={`inline-flex items-center p-1 rounded-xl bg-salvus-surface border border-salvus-border text-sm ${className}`}
    >
      {options.map((opt) => {
        const isSelected = theme === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => setTheme(opt.value)}
            title={`Switch to ${opt.label} theme`}
            className={`flex items-center gap-1.5 min-h-9 px-2.5 py-1 rounded-lg font-medium transition-colors select-none cursor-pointer ${
              isSelected
                ? 'bg-salvus-surface-elevated text-salvus-text-primary shadow-xs font-semibold'
                : 'text-salvus-text-muted hover:text-salvus-text-primary'
            }`}
          >
            <opt.Icon className="h-4 w-4" aria-hidden="true" />
            <span className={showLabels ? '' : 'sr-only'}>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export const ThemeToggle = CitizenThemeToggle
