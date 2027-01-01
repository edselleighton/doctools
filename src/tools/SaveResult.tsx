import { useEffect, useRef, useState, type ReactNode } from 'react'
import { explain } from '../explain'
import { Icon } from '../Icon'
import { canShare, shareFiles } from '../platform/share'
import { useObjectUrl } from '../useObjectUrl'

export interface Made {
  /** One file with everything. */
  save: File
  /** The same as separate files, which other apps open more easily. */
  single: File[]
}

interface Props {
  made: Made
  /** Says what was made. */
  title: string
  children?: ReactNode
  /** Called once the user has saved or shared it. */
  onTaken?(): void
}

/** Files that are ready. Saving and sharing need a tap of their own: browsers refuse them after long work. */
export function SaveResult({ made, title, children, onTaken }: Props) {
  const [problem, setProblem] = useState('')
  const [sharing, setSharing] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const url = useObjectUrl(made.save)
  useEffect(() => heading.current?.focus(), [made])

  // A few files go as they are, so that pictures can go to the photo library. Otherwise the zip does.
  const files = [made.single, [made.save]].find((each) => canShare(each) === 'yes')

  async function share() {
    if (sharing || !files) return
    setSharing(true)
    setProblem('')
    try {
      if (await shareFiles(files)) onTaken?.()
    } catch (error) {
      setProblem(explain(error))
    } finally {
      setSharing(false)
    }
  }

  return (
    <section className="result" aria-labelledby="result">
      <h2 id="result" ref={heading} tabIndex={-1}>{title}</h2>
      {children}
      <div className="row">
        <a className="button" role="link" href={url} download={made.save.name} onClick={onTaken}><Icon name="save" /> Save</a>
        {files && <button type="button" className="plain" aria-disabled={sharing} onClick={() => void share()}><Icon name="share" /> Share</button>}
      </div>
      <p className="note" role="status">{problem}</p>
    </section>
  )
}
