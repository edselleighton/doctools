/** Asks the browser not to clear saved scans by itself. Browsers may refuse, usually without asking the user. */
export async function keepScans(): Promise<void> {
  try {
    await navigator.storage?.persist?.()
  } catch {
    // The home screen warns when this did not work.
  }
}

/** Whether the browser has promised to keep saved scans. */
export async function scansAreKept(): Promise<boolean> {
  try {
    return (await navigator.storage?.persisted?.()) ?? false
  } catch {
    return false
  }
}
