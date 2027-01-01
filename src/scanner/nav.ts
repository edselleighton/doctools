import { useEffect, useRef, useState } from 'react'

type OnePage = { documentId: string; pageId: string }

export type Route =
  | { name: 'home' }
  | { name: 'document'; documentId: string }
  /** With a document, the photos are added to it. `replaces` is a page to take a better photo of. */
  | { name: 'camera'; documentId?: string | undefined; replaces?: string | undefined }
  /**
   * `fresh` marks a photo that was only just taken, which can still be thrown away. With `retake`,
   * the step before is the page that it takes the place of.
   */
  | ({ name: 'crop'; fresh?: boolean; retake?: boolean } & OnePage)
  | ({ name: 'page' } & OnePage)

/** Kept with each step of the browser's history. `depth` counts the steps back to home. */
interface Step {
  route: Route
  depth: number
}

const HOME: Step = { route: { name: 'home' }, depth: 0 }
/** The scanner's own first screen has no step: what is kept there belongs to the app around it. */
const now = (): Step => (history.state?.route ? (history.state as Step) : HOME)

/**
 * Which screen is open. It lives in the browser's history, so that the phone's Back button
 * works and a reload returns to the same place. `onChange` runs just before a new screen
 * appears, with a message for it.
 */
export function useNav(onChange: (route: Route, message: string) => void) {
  const [route, setRoute] = useState<Route>(() => (now().route.name === 'camera' ? HOME.route : now().route))
  const latest = useRef(onChange)
  latest.current = onChange
  // The message for the screen being returned to, while that is under way, and what that screen becomes.
  const parting = useRef<{ message: string; route: Route | undefined }>(undefined)
  const visits = useRef(0)

  function show(next: Route, message: string) {
    visits.current += 1
    latest.current(next, message)
    setRoute(next)
  }

  function back(message = '', steps = 1, route?: Route) {
    if (parting.current !== undefined) return // A double tap must not leave the app.
    if (now().depth === 0) return show(HOME.route, message)
    parting.current = { message, route }
    history.go(-steps)
  }

  useEffect(() => {
    // Never turn the camera on just because the page was reloaded.
    if (now().route.name === 'camera') back()
    const moved = () => {
      const { message = '', route } = parting.current ?? {}
      parting.current = undefined
      if (route) history.replaceState({ route, depth: now().depth } satisfies Step, '')
      show(now().route, message)
    }
    addEventListener('popstate', moved)
    return () => {
      visits.current += 1 // Work that ends after the scanner was left must not open a screen.
      removeEventListener('popstate', moved)
    }
  }, [])

  return {
    route,
    /** For work that takes a while: the result tells whether the user has stayed on this screen since. */
    watch() {
      const visit = visits.current
      return () => visits.current === visit
    },
    go(next: Route, message = '') {
      history.pushState({ route: next, depth: now().depth + 1 } satisfies Step, '')
      show(next, message)
    },
    replace(next: Route, message = '') {
      history.replaceState({ route: next, depth: now().depth } satisfies Step, '')
      show(next, message)
    },
    /** The same as pressing the phone's Back button, with a message for the screen it returns to. */
    back: (message?: string) => back(message),
    /** Goes back, and shows another screen there from then on. */
    backTo: (route: Route, message?: string) => back(message, 1, route),
    /** Goes all the way back, for when the open document was deleted. */
    home: (message?: string) => back(message, now().depth),
  }
}
