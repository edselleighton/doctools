import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'

interface ChoiceProps<T extends string> {
  label: string
  options: [T, string][]
  value: T
  onChange(value: T): void
}

export function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      {options.map(([option, name]) => (
        <label key={option}>
          <input type="radio" name={label} checked={value === option} onChange={() => onChange(option)} />
          <span>{name}</span>
        </label>
      ))}
    </fieldset>
  )
}

interface PickerProps {
  /** What to call the files to screen readers. */
  label: string
  accept: string
  multiple?: boolean
  onFiles(files: File[]): void
  children: ReactNode
}

/** A button that lets the user choose files. */
export function Picker({ label, accept, multiple = false, onFiles, children }: PickerProps) {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className="plain" onClick={() => picker.current?.click()}>{children}</button>
      <input
        ref={picker}
        type="file"
        accept={accept}
        multiple={multiple}
        aria-label={label}
        hidden
        onChange={({ target }) => {
          const files = [...(target.files ?? [])]
          target.value = '' // Lets the same file be picked again.
          if (files.length > 0) onFiles(files)
        }}
      />
    </>
  )
}

/** Takes files dropped anywhere on the page, so that the browser does not open them instead. */
export function useDrop(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false)
  const latest = useRef(onFiles)
  latest.current = onFiles
  useEffect(() => {
    const isFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
    const drag = (event: DragEvent) => {
      if (!isFiles(event)) return
      event.preventDefault()
      setOver(true)
    }
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setOver(false) // Left the window.
    }
    const drop = (event: DragEvent) => {
      if (!isFiles(event)) return
      event.preventDefault()
      setOver(false)
      const files = [...(event.dataTransfer?.files ?? [])]
      if (files.length > 0) latest.current(files)
    }
    addEventListener('dragover', drag)
    addEventListener('dragleave', leave)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', drag)
      removeEventListener('dragleave', leave)
      removeEventListener('drop', drop)
    }
  }, [])
  return over
}

export function DropBox({ over, icon, hint, children }: { over: boolean; icon: 'photos' | 'text'; hint: string; children: ReactNode }) {
  return (
    <div className={over ? 'drop over' : 'drop'}>
      <Icon name={icon} />
      <p className="drop-hint">{hint}</p>
      {children}
    </div>
  )
}
