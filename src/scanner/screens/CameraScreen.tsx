import { useEffect, useRef, useState } from 'react'
import type { Scanner } from '../imaging/client'
import type { Corners } from '../../files/geometry'
import { follow, NO_TRACK, runsOff } from '../imaging/tracking'
import { openCamera, type Camera } from '../camera'
import { recall, remember } from '../../platform/remember'
import { Icon } from './Icon'
import { useObjectUrl } from '../../useObjectUrl'

interface Props {
  scanner: Scanner
  /** Takes one better photo of a page, so there is no choice between one and several. */
  retaking: boolean
  onMessage(message: string): void
  /**
   * Called at once, so that a photo is kept even if the user leaves before it is ready. `single` is
   * for a photo after which the camera closes. Tells whether it was saved.
   */
  onPhoto(photo: Promise<Blob>, shown: Corners | undefined, single: boolean): Promise<boolean>
  onClose(message: string): void
}

const FRAME_GAP_MS = 60
const NOTICE_MS = 1600

/** One photo whose corners are checked right away, or many that are cleaned up in the background. */
type Mode = 'single' | 'batch'
const MODE = 'camera-mode'
const MODES: [Mode, string, string][] = [
  ['single', 'Single', 'Single: take one photo, then check its corners.'],
  ['batch', 'Batch', 'Batch: take page after page, then tap Done.'],
]

function LastPhoto({ photo, count }: { photo: Blob; count: number }) {
  return (
    // The new key replays the little animation for every photo.
    <span className="taken" key={count} aria-hidden="true"><img src={useObjectUrl(photo)} alt="" /><b>{count}</b></span>
  )
}

export function CameraScreen({ scanner, retaking, onMessage, onPhoto, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const session = useRef<{ camera: Camera | undefined; ending: AbortController }>(undefined)
  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState<Mode>(() => (recall(MODE) === 'single' ? 'single' : 'batch'))
  const single = retaking || mode === 'single'
  const [taking, setTaking] = useState(false)
  /** Undefined if there is no light to turn on. */
  const [light, setLight] = useState<'on' | 'off' | 'switching'>()
  const [taken, setTaken] = useState<{ photo: Blob; count: number }>()
  /** Shown for a moment instead of the hint. */
  const [notice, setNotice] = useState('')
  const [outline, setOutline] = useState<Corners>()

  /** Everything stops here first, so nothing still running can report back afterwards. */
  function end() {
    session.current?.ending.abort()
    session.current?.camera?.stop()
  }

  function close(message = '') {
    end()
    onClose(message)
  }

  const explain = (error: unknown) => (error instanceof Error ? error.message : String(error))

  useEffect(() => {
    const current = { camera: undefined as Camera | undefined, ending: new AbortController() }
    const { signal } = current.ending
    session.current = current

    async function run() {
      current.camera = await openCamera(video.current!, signal)
      if (signal.aborted) return current.camera.stop()
      setReady(true)
      if (current.camera.light) setLight('off')
      let track = NO_TRACK
      while (!signal.aborted) {
        const frame = current.camera.frame()
        const found = frame && (await scanner.find(frame))
        if (signal.aborted) return
        track = follow(track, found)
        setOutline(track.outline)
        await new Promise((resolve) => setTimeout(resolve, FRAME_GAP_MS))
      }
    }
    run().catch((error: unknown) => {
      if (!signal.aborted) close(explain(error))
    })

    const leave = () => {
      if (document.hidden && !signal.aborted) close('The camera was turned off because you left the app.')
    }
    document.addEventListener('visibilitychange', leave)
    return () => {
      document.removeEventListener('visibilitychange', leave)
      end()
    }
    // The camera is opened once, when this screen appears.
  }, [])

  async function takePhoto() {
    const { camera, ending } = session.current!
    if (!camera) return
    setTaking(true)
    try {
      const capturing = camera.capture() // The picture itself is taken right away.
      if (single) end()
      const saved = await onPhoto(capturing, outline, single)
      if (ending.signal.aborted) return
      setTaking(false)
      if (!saved) return
      const photo = await capturing
      const count = (taken?.count ?? 0) + 1
      setTaken({ photo, count })
      setNotice(count === 1 ? 'Page 1 saved. Take the next one, or tap Done.' : `Page ${count} saved.`)
    } catch (error) {
      if (!ending.signal.aborted) close(explain(error))
    }
  }

  function choose(next: Mode, explained: string) {
    setMode(next)
    setNotice(explained)
    remember(MODE, next)
  }

  async function switchLight() {
    const { camera, ending } = session.current!
    if (!camera?.light || light === 'switching') return
    const next = light === 'on' ? 'off' : 'on'
    setLight('switching')
    try {
      await camera.light(next === 'on')
      setLight(next)
    } catch {
      if (ending.signal.aborted) return
      setLight(light)
      setNotice(`The light could not be turned ${next}.`)
    }
  }

  const cutOff = outline !== undefined && runsOff(outline)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  let hint = 'Waiting for the camera…'
  if (ready) hint = 'Looking for the page… Fit all four corners in view.'
  if (outline) hint = cutOff ? 'Part of the page is cut off. Move it back a little.' : 'Page found. Hold still and take the photo.'

  if (notice) hint = notice
  useEffect(() => onMessage(hint), [hint])

  return (
    <>
      {/* Photos already taken are kept, so there is nothing to cancel any more. */}
      <button type="button" className="leave" aria-label={taken ? 'Close' : 'Cancel'} onClick={() => close()}><Icon name="close" /></button>
      {light && (
        <button type="button" className="leave remove light" aria-label="Light" aria-pressed={light === 'on'} onClick={switchLight}><Icon name="light" /></button>
      )}
      <div className="stage"><div className="viewfinder">
        <video ref={video} muted playsInline />
        {outline && (
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polygon className={cutOff ? 'cut-off' : undefined} points={outline.map(({ x, y }) => `${x},${y}`).join(' ')} />
          </svg>
        )}
      </div></div>
      <div className="toolbar camera">
        <span>
          {taken && <LastPhoto {...taken} />}
          {!taken && !retaking && (
            <fieldset className="mode" disabled={taking}>
              <legend className="unseen">How many photos</legend>
              {MODES.map(([option, label, explained]) => (
                <label key={option}>
                  <input type="radio" name="mode" checked={mode === option} onChange={() => choose(option, explained)} />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
        </span>
        <button type="button" className="shutter" aria-label="Take photo" onClick={takePhoto} disabled={!ready || taking} />
        <span>{taken && <button type="button" className="done" onClick={() => close()} disabled={taking}><Icon name="check" />Done</button>}</span>
      </div>
    </>
  )
}
