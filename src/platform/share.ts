/** Android's Chrome refuses more at once. */
const MOST_FILES = 10

export type Sharing = 'yes' | 'too-many' | 'no'

/** Whether this browser can hand these files to another app. */
export function canShare(files: File[]): Sharing {
  if (typeof navigator.share !== 'function' || !navigator.canShare?.({ files: files.slice(0, 1) })) return 'no'
  if (files.length > MOST_FILES) return 'too-many'
  return navigator.canShare({ files }) ? 'yes' : 'no'
}

/** Opens the phone's own list of apps. Says whether one was picked: closing the list is not a problem. */
export async function shareFiles(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files })
    return true
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false
    throw new Error('Your device did not share this. Save it instead, then share it from your files.')
  }
}
