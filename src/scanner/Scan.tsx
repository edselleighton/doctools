import { useEffect, useRef, useState } from 'react'
import { explain } from '../explain'
import { Failure } from '../Failure'
import type { Corners } from '../files/geometry'
import { importPhoto } from '../files/import'
import { useStore } from '../kept'
import { failure } from '../news'
import { useNav } from './nav'
import { keepScans } from '../platform/storage'
import { CameraScreen } from './screens/CameraScreen'
import { CropStep } from './screens/CropStep'
import { DocumentScreen } from './screens/DocumentScreen'
import { HomeScreen } from './screens/HomeScreen'
import { PageStep } from './screens/PageStep'
import { addPhoto, PageDeleted, type SavedPage } from '../store/documents'
import { queue, tools, version as cleanedUp } from './session'

export function Scan() {
  const [message, setMessage] = useState('')
  const problem = useStore(failure)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const main = useRef<HTMLElement>(null)

  useEffect(() => tools.closeScanner, [])
  const version = useStore(cleanedUp)
  useEffect(() => {
    queue.pause(route.name === 'camera')
    return () => queue.pause(true)
  }, [])

  /** The photos taken since the camera was opened, and the document they go to. */
  const shooting = useRef<{ documentId: string | undefined }>({ documentId: undefined })

  const { route, watch, go, replace, back, backTo, home } = useNav((next, message) => {
    queue.pause(next.name === 'camera')
    if (next.name === 'camera') shooting.current = { documentId: next.documentId }
    setMessage(message)
    setBusy(false)
    const resting = next.name === 'home' || next.name === 'document'
    if (resting) tools.cleaned = undefined
    if (resting || next.name === 'page') tools.closeScanner()
  })

  // The button that was pressed is often gone on the next screen, so keep keyboard users in place.
  useEffect(() => {
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true })
  }, [route, busy, message, problem])

  /** Saves a new photo before anything else is done with it. */
  async function keep(adding: Promise<SavedPage>) {
    tools.track('new', adding)
    const page = await adding
    void keepScans()
    return { name: 'crop', fresh: true, documentId: page.documentId, pageId: page.id } as const
  }

  const photoFailed = (error: unknown) => failure.set(`Your photo was not saved. ${explain(error)}`)
  function changeFailed(error: unknown) {
    if (error instanceof PageDeleted) return // The user deleted it before the change was done.
    failure.set(`Your last change was not saved. ${explain(error)}`)
  }

  async function takeFile(file: File, documentId?: string) {
    const stayed = watch()
    setBusy(true)
    setMessage('Opening the photo…')
    try {
      const next = await keep(importPhoto(file).then((photo) => addPhoto(photo, { documentId })))
      if (stayed()) go(next, 'Finding the page…')
    } catch (error) {
      if (!stayed()) return photoFailed(error)
      setBusy(false)
      setMessage(explain(error))
    }
  }

  /** Saves several photos, which are then cleaned up in the background. */
  async function takeFiles(files: File[], documentId?: string) {
    const stayed = watch()
    setBusy(true)
    let added = 0
    let target = documentId
    let problem: unknown
    const skipped: string[] = []

    async function addAll() {
      for (const [i, file] of files.entries()) {
        if (stayed()) setMessage(`Opening photo ${i + 1} of ${files.length}…`)
        let photo: Blob
        try {
          photo = await importPhoto(file)
        } catch (error) {
          skipped.push(`${file.name || 'A photo'}: ${explain(error)}`)
          continue
        }
        const page = await addPhoto(photo, { documentId: target, queued: true })
        target = page.documentId
        added += 1
        void queue.start()
      }
    }
    const adding = addAll().catch((error: unknown) => (problem = error))
    tools.track('new', adding)
    await adding
    if (added > 0) void keepScans()

    if (problem) failure.set(`${files.length - added} of your ${files.length} photos were not saved. ${explain(problem)}`)
    else if (skipped.length > 0) failure.set(`${skipped.length} of your ${files.length} photos could not be used. ${skipped[0]}`)
    if (!stayed()) return
    setBusy(false)
    setMessage('')
    if (!documentId && target) go({ name: 'document', documentId: target })
  }

  const choose = (files: File[], documentId?: string) =>
    void (files.length === 1 ? takeFile(files[0]!, documentId) : takeFiles(files, documentId))

  /** Saves one of many photos, while the camera stays open. */
  async function shoot(photo: Promise<Blob>, shown: Corners | undefined): Promise<boolean> {
    const to = shooting.current // Another one from when the camera is opened again.
    const adding = photo.then((photo) => addPhoto(photo, { shown, documentId: to.documentId, queued: true }))
    tools.track('new', adding)
    try {
      to.documentId = (await adding).documentId
      void keepScans()
      void queue.start() // Waits for the camera to be closed.
      return true
    } catch (error) {
      photoFailed(error)
      return false
    }
  }

  function closeCamera(message: string) {
    const { documentId } = shooting.current
    if (route.name === 'camera' && !route.documentId && documentId) replace({ name: 'document', documentId }, message)
    else back(message)
  }

  /** Saves one photo and goes on to its corners. It takes the place of the page `replaces`, if there is one. */
  async function shootOne(photo: Promise<Blob>, shown: Corners | undefined, documentId?: string, replaces?: string): Promise<boolean> {
    const stayed = watch()
    setBusy(true)
    setMessage('Saving the photo…')
    try {
      const next = await keep(photo.then((photo) => addPhoto(photo, { shown, documentId, replaces })))
      // Going back while it was being saved leaves it in the scan, next to the old page if there is one.
      if (stayed()) replace(replaces === undefined ? next : { ...next, retake: true }, 'Finding the page…')
      return true
    } catch (error) {
      if (stayed()) back(explain(error))
      else photoFailed(error)
      return false
    }
  }

  function content() {
    if (busy) return null
    switch (route.name) {
      case 'home':
        return (
          <HomeScreen
            saved={tools.saved()}
            version={version}
            onCamera={() => go({ name: 'camera' })}
            onFiles={(files) => choose(files)}
            search={search}
            onSearch={setSearch}
            onOpen={(documentId) => go({ name: 'document', documentId })}
            onMessage={setMessage}
          />
        )
      case 'document': {
        const { documentId } = route
        return (
          <DocumentScreen
            key={documentId}
            documentId={documentId}
            saved={tools.saved()}
            version={version}
            onCamera={() => go({ name: 'camera', documentId })}
            onWaiting={() => {
              setMessage('This page is still being cleaned up. It will be ready soon.')
              void queue.start() // In case it had stopped because of a problem.
            }}
            onFiles={(files) => choose(files, documentId)}
            onOpen={(pageId, finished) => go({ name: finished ? 'page' : 'crop', documentId, pageId })}
            onMessage={setMessage}
            onBack={back}
            onDeleted={() => home('Scan deleted.')}
          />
        )
      }
      case 'camera': {
        const { documentId, replaces } = route
        return (
          <CameraScreen
            scanner={tools.scanner()}
            retaking={replaces !== undefined}
            onMessage={setMessage}
            onPhoto={(photo, shown, single) => (single ? shootOne(photo, shown, documentId, replaces) : shoot(photo, shown))}
            onClose={closeCamera}
          />
        )
      }
      case 'crop':
        return (
          <CropStep
            key={route.pageId}
            tools={tools}
            pageId={route.pageId}
            fresh={route.fresh ?? false}
            onMessage={setMessage}
            onFailedLate={changeFailed}
            onBack={back}
            // The first crop is followed by the page. Later ones were opened from it.
            onDone={(first) => {
              const page = { name: 'page', documentId: route.documentId, pageId: route.pageId } as const
              if (first && route.retake) backTo(page, 'Your page is ready.')
              else if (first) replace(page, 'Your page is ready.')
              else back('Your page is ready.')
            }}
          />
        )
      case 'page':
        return (
          <PageStep
            key={route.pageId}
            tools={tools}
            pageId={route.pageId}
            onMessage={setMessage}
            onFailed={changeFailed}
            onBack={back}
            onDeleted={(all) => (all ? home('Scan deleted.') : back('Page deleted.'))}
            onReplaced={(pageId) => replace({ ...route, pageId })}
            onRetake={() => go({ name: 'camera', documentId: route.documentId, replaces: route.pageId })}
            onAdjust={() => go({ name: 'crop', documentId: route.documentId, pageId: route.pageId }, 'Opening the photo…')}
          />
        )
    }
  }

  return (
    <main ref={main} tabIndex={-1} className={route.name === 'home' ? 'screen shelf' : route.name === 'document' ? 'screen shelf document' : 'screen work'}>
      <Failure />
      {/* One message area for every screen: screen readers often skip messages in a new one. */}
      <p role="status">{message}</p>
      {content()}
    </main>
  )
}
