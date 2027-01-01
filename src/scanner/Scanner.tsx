import { useEffect, useRef, useState } from 'react'
import { holdOneTab } from '../platform/lock'
import { Scan } from './Scan'
import './scanner.css'

/** Shows the scanner in one tab at a time. */
export default function Scanner() {
  const [mine, setMine] = useState<boolean>()
  const lock = useRef<ReturnType<typeof holdOneTab>>(undefined)
  useEffect(() => {
    const held = (lock.current = holdOneTab(setMine))
    return () => held.stop()
  }, [])

  if (mine === undefined) return null
  if (mine) return <Scan />
  return (
    <main className="screen home">
      <h2>The scanner is open in another tab</h2>
      <p role="status">Close the other tab, or carry on here instead.</p>
      <button type="button" onClick={() => lock.current?.takeOver()}>Use it here</button>
    </main>
  )
}
