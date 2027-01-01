import { useSyncExternalStore } from 'react'
import { declineInstall, install, installing } from './platform/install'
import { useStore } from './kept'
import { working } from './news'
import { updates } from './platform/offline'

interface Props {
  onUpdate(): void
}

/** What the app itself has to say: a new version, or else that it can be installed. */
export function Notices({ onUpdate }: Props) {
  const newer = useSyncExternalStore(updates.subscribe, updates.ready)
  const busy = useStore(working) > 0
  const suggested = useSyncExternalStore(installing.subscribe, installing.suggested)

  if (newer && !busy) {
    return (
      <div className="notice">
        <p><strong>A new version is ready</strong> Your scans stay as they are. Photos and PDFs open in other tools are closed.</p>
        <button type="button" onClick={onUpdate}>Update</button>
      </div>
    )
  }
  if (!suggested) return null
  return (
    <div className="notice">
      <p><strong>Install DocTools</strong> Open it from your home screen, also without internet.</p>
      <button type="button" className="secondary" onClick={declineInstall}>Not now</button>
      <button type="button" onClick={() => void install()}>Install</button>
    </div>
  )
}
