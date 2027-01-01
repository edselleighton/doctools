import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { deviceKind, install, installing } from './platform/install'
import { Icon } from './scanner/screens/Icon'

const STEPS = {
  android: ['Open the browser’s own menu, usually ⋮ at the top.', 'Tap “Install app” or “Add to Home screen”.', 'Tap “Install”.'],
  apple: ['Tap Safari’s Share button, a square with an arrow pointing up. It may be inside Safari’s ••• menu.', 'Scroll down and tap “Add to Home Screen”.', 'Tap “Add”.'],
  appleChrome: ['Tap the Share button at the end of the address bar, a square with an arrow pointing up. It is not in the ••• menu.', 'Scroll down and tap “Add to Home Screen”. It may be under “More”.', 'Tap “Add”.'],
  computer: ['Open this page in Chrome or Edge.', 'Click the install button at the end of the address bar.', 'Click “Install”.'],
}

/** How to install the app from the browser's own menu, for when the app cannot ask for it. */
function InstallSteps({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])
  const device = deviceKind()
  const apple = device === 'apple' || device === 'appleChrome'
  return (
    <dialog ref={dialog} className="ask" aria-labelledby="install" onClose={onClose}>
      <h2 id="install">Install DocTools</h2>
      <ol>{STEPS[device].map((step) => <li key={step}>{step}</li>)}</ol>
      {apple && <p>The installed app starts empty. Save any scans you want to keep from here first.</p>}
      {device !== 'computer' && (
        <p className="note">
          Already installed? Open it from your home screen. Not there? Private tabs and pages opened inside another app cannot install it. Open {location.host} in {apple ? 'Safari' : 'Chrome'} instead.
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={() => dialog.current!.close()}>Close</button>
      </div>
    </dialog>
  )
}

/** Things that are not about one scan. Not shown while it would be empty. */
export function Menu() {
  const installed = useSyncExternalStore(installing.subscribe, installing.done)
  const list = useRef<HTMLDialogElement>(null)
  const [explaining, setExplaining] = useState(false)

  async function start() {
    list.current!.close()
    if (!(await install())) setExplaining(true)
  }

  if (installed) return null
  return (
    <>
      <button type="button" className="back more" aria-label="More" aria-haspopup="dialog" onClick={() => list.current!.showModal()}><Icon name="more" /></button>
      {/* A tap beside the list lands on the dialog itself. */}
      <dialog ref={list} className="menu" aria-label="More" onClick={({ target }) => target === list.current && list.current!.close()}>
        <button type="button" onClick={() => void start()}><Icon name="save" />Install app</button>
        <button type="button" onClick={() => list.current!.close()}><Icon name="close" />Close</button>
      </dialog>
      {explaining && <InstallSteps onClose={() => setExplaining(false)} />}
    </>
  )
}
