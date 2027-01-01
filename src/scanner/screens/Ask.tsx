import { useEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  title: string
  children: ReactNode
  /** What the two buttons say. */
  yes: string
  no: string
  danger?: boolean
  onYes(): Promise<void>
  onClose(): void
}

/** A question on top of the screen. Escape and the phone's Back button answer no. */
export function Ask({ title, children, yes, no, danger = false, onYes, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])

  return (
    <dialog ref={dialog} className="ask" aria-labelledby="ask" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (busy) return
          setBusy(true)
          void onYes().finally(() => dialog.current?.close())
        }}
      >
        <h2 id="ask">{title}</h2>
        {children}
        <div className="actions">
          <button type="button" className="secondary" onClick={() => dialog.current!.close()}>{no}</button>
          <button type="submit" className={danger ? 'danger' : undefined} disabled={busy}>{yes}</button>
        </div>
      </form>
    </dialog>
  )
}
