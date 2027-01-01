import { Component, type ReactNode } from 'react'

/** Says so when a tool cannot be loaded or stops working. The rest of the app goes on. */
export class CannotOpen extends Component<{ children: ReactNode }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="shell later">
        <p role="alert">This tool could not be opened. Check your internet connection, then try again.</p>
        <button type="button" onClick={() => location.reload()}>Try again</button>
      </div>
    )
  }
}
