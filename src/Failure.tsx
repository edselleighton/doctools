import { useStore } from './kept'
import { failure } from './news'

/** What could not be saved, on whatever screen is open. */
export function Failure() {
  const problem = useStore(failure)
  if (!problem) return null
  return (
    <div className="failure">
      <p role="alert">{problem}</p>
      <button type="button" className="secondary" onClick={() => failure.set('')}>Dismiss</button>
    </div>
  )
}
