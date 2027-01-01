import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { isUsable, moveCorner, type Corners } from '../../files/geometry'
import { useObjectUrl } from '../../useObjectUrl'

interface Props {
  photo: Blob
  start: Corners
  message: string
  /** What the button that leaves without cropping says. */
  leave: string
  onMessage(message: string): void
  onDone(corners: Corners): void
  onBack(): void
}

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
const ZOOM = 2.5
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

export function CropScreen({ photo, start, message, leave, onMessage, onDone, onBack }: Props) {
  const url = useObjectUrl(photo)
  const picture = useRef<HTMLDivElement>(null)
  const [corners, setCorners] = useState(start)
  // While dragging: which corner, and how far the finger landed from its center.
  const [drag, setDrag] = useState<{ corner: number; pointer: number; offsetX: number; offsetY: number }>()
  const usable = isUsable(corners)
  const hint = usable ? message : 'The corners cross each other. Move them back to the page.'
  useEffect(() => onMessage(hint), [hint])

  function grab(event: PointerEvent<HTMLButtonElement>, corner: number) {
    if (drag) return
    const box = picture.current!.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({
      corner,
      pointer: event.pointerId,
      offsetX: corners[corner]!.x - (event.clientX - box.left) / box.width,
      offsetY: corners[corner]!.y - (event.clientY - box.top) / box.height,
    })
  }

  function pull(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    const box = picture.current!.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width + drag.offsetX
    const y = (event.clientY - box.top) / box.height + drag.offsetY
    setCorners((now) => moveCorner(now, drag.corner, { x, y }))
  }

  function drop(event: PointerEvent) {
    if (event.pointerId === drag?.pointer) setDrag(undefined)
  }

  function nudge(event: KeyboardEvent, corner: number) {
    const arrow = ARROWS[event.key]
    if (!arrow) return
    event.preventDefault()
    const step = event.shiftKey ? 0.02 : 0.004
    setCorners((now) => {
      const { x, y } = now[corner]!
      return moveCorner(now, corner, { x: x + arrow[0] * step, y: y + arrow[1] * step })
    })
  }

  const held = drag && corners[drag.corner]!
  const box = picture.current?.getBoundingClientRect()

  return (
    <>
      <div className="stage crop">
        <div className="picture" ref={picture}>
          {url && <img src={url} alt="Your photo" draggable={false} />}
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polygon className={usable ? undefined : 'cut-off'} points={corners.map(({ x, y }) => `${x},${y}`).join(' ')} />
          </svg>
          {corners.map(({ x, y }, i) => (
            <button
              key={NAMES[i]}
              type="button"
              className="handle"
              aria-label={`${NAMES[i]} corner. Drag it, or use the arrow keys.`}
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
              onPointerDown={(event) => grab(event, i)}
              onPointerMove={pull}
              onPointerUp={drop}
              onPointerCancel={drop}
              onLostPointerCapture={drop}
              onKeyDown={(event) => nudge(event, i)}
            />
          ))}
          {held && box && url && (
            // Sits on the other side of the photo, away from the finger.
            <div
              className={`magnifier ${held.x < 0.5 ? 'right' : 'left'} ${held.y < 0.5 ? 'low' : 'high'}`}
              aria-hidden="true"
              style={{
                backgroundImage: `url("${url}")`,
                backgroundSize: `${box.width * ZOOM}px ${box.height * ZOOM}px`,
                backgroundPosition: `calc(50% - ${(held.x - 0.5) * box.width * ZOOM}px) calc(50% - ${(held.y - 0.5) * box.height * ZOOM}px)`,
              }}
            />
          )}
        </div>
      </div>
      <div className="toolbar">
        <button type="button" className="secondary" onClick={onBack}>{leave}</button>
        <button type="button" onClick={() => onDone(corners)} disabled={!usable}>Clean up page</button>
      </div>
    </>
  )
}
