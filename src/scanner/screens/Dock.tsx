import { useRef } from 'react'
import { Icon } from './Icon'

interface Props {
  onCamera(): void
  onFiles(files: File[]): void
  /** Offered as well, if there is something to save. */
  onSave?(): void
}

/** The ways to add a page, in reach of a thumb. */
export function Dock({ onCamera, onFiles, onSave }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <div className="dock">
      <button type="button" className="secondary" onClick={() => picker.current?.click()}><Icon name="photos" />Choose from photos</button>
      <button type="button" onClick={onCamera}><Icon name="camera" />Use camera</button>
      {onSave && <button type="button" className="secondary" onClick={onSave}><Icon name="share" />Save or share</button>}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        aria-label="Photos to scan"
        hidden
        onChange={({ target }) => {
          const files = [...(target.files ?? [])]
          target.value = '' // Lets the same photo be picked again.
          if (files.length > 0) onFiles(files)
        }}
      />
    </div>
  )
}
