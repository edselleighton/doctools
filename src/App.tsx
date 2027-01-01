import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { CannotOpen } from './CannotOpen'
import { LATER, READY } from './catalog'
import { Failure } from './Failure'
import { Home } from './Home'
import { Icon } from './Icon'
import { Menu } from './Menu'
import { beforeUpdate } from './news'
import { update } from './platform/offline'
import { ThemeSwitch } from './ThemeSwitch'

/** Each tool is its own file, loaded only when it is opened. */
const Scanner = lazy(() => import('./scanner/Scanner'))
const SCREENS = {
  'images-to-pdf': lazy(() => import('./tools/ImagesToPdf')),
  'pdf-to-images': lazy(() => import('./tools/PdfToImages')),
}

const TOOLS = [...READY, ...LATER.flatMap((group) => group.tools)]

const readHash = () => location.hash.slice(1)

/**
 * The address says which tool is open. What is kept with each step of the history says which
 * step of the scanner, or that Home is one step back.
 */
export function App() {
  const [id, setId] = useState(readHash)
  const [updating, setUpdating] = useState(false)
  const main = useRef<HTMLElement>(null)
  const homeScroll = useRef(0)
  /** What was pressed on Home, to return to. */
  const pressed = useRef('')
  const leaving = useRef(false)

  useEffect(() => {
    const change = (event: HashChangeEvent) => {
      leaving.current = false
      const next = readHash()
      if (next && !new URL(event.oldURL).hash) {
        // Remember that Home is one step back, so the back arrow can really go back.
        if (!history.state) {
          history.replaceState({ fromHome: true }, '')
          pressed.current = `main a[href="#${CSS.escape(next)}"]`
        }
        homeScroll.current = scrollY
      }
      setId(next)
    }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])

  const goHome = () => {
    // Going back takes a moment. A second press in that time would leave the app.
    if (leaving.current) return
    if (history.state?.fromHome) {
      leaving.current = true
      return history.back()
    }
    history.replaceState(null, '', location.pathname)
    setId('')
  }

  /** Opens the scanner at a saved scan. Home is one step back from there. */
  const openScan = (documentId: string) => {
    homeScroll.current = scrollY
    pressed.current = `main a[data-scan="${CSS.escape(documentId)}"]`
    history.pushState({ route: { name: 'document', documentId }, depth: 1 }, '', '#scan')
    setId('scan')
  }

  /** Changes to a new version, which reloads the app. Nothing new can be started from here on. */
  async function startUpdate() {
    setUpdating(true)
    await Promise.all([...beforeUpdate].map((finish) => finish()))
    update()
  }

  const tool = TOOLS.find((each) => each.id === id)
  const title = tool?.name
  const Screen = SCREENS[id as keyof typeof SCREENS]

  useEffect(() => {
    document.title = title ? `${title} - DocTools` : 'DocTools'
    scrollTo(0, title ? 0 : homeScroll.current)
    if (title) main.current?.focus({ preventScroll: true })
    else if (pressed.current) document.querySelector<HTMLElement>(pressed.current)?.focus({ preventScroll: true })
  }, [id, title])

  if (updating) return <main className="shell later"><p role="status">Updating…</p></main>
  return (
    <>
      <header className={title ? 'shell app-header narrow' : 'shell app-header'}>
        {title ? (
          <button type="button" className="back" onClick={goHome} aria-label="Back to all tools">
            <Icon name="back" />
          </button>
        ) : (
          <img src="/icon.svg" alt="" width="32" height="32" />
        )}
        <h1>{title ?? 'DocTools'}</h1>
        {!title && (
          <div className="corner">
            <ThemeSwitch />
            <Menu />
          </div>
        )}
      </header>
      {tool?.id === 'scan' ? (
        <div className="scanner">
          <CannotOpen>
            <Suspense fallback={null}>
              <Scanner />
            </Suspense>
          </CannotOpen>
        </div>
      ) : (
        <main ref={main} tabIndex={-1} className={title ? 'shell tool' : 'shell home'}>
          <Failure />
          {!title && <Home onOpenScan={openScan} onUpdate={() => void startUpdate()} />}
          {tool && Screen && (
            <CannotOpen key={tool.id}>
              <Suspense fallback={<p className="note">Opening…</p>}>
                <Screen />
              </Suspense>
            </CannotOpen>
          )}
          {tool && !Screen && (
            <div className="later">
              <Icon name={tool.icon} />
              <p>{tool.about}</p>
              <p className="note">This tool is an idea for a later version.</p>
              <button type="button" onClick={goHome}>All tools</button>
            </div>
          )}
        </main>
      )}
    </>
  )
}
