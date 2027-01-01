import { createStore } from './kept'

/**
 * What the tools tell the rest of the app. It is kept apart from them, so that the home screen
 * can show it without loading any tool.
 */

/** Goes up when saved scans may have changed. */
export const scansChanged = createStore(0)

/** What could not be saved. Stays until dismissed, whatever screen is open. */
export const failure = createStore('')

/** How many tools are busy with something that a reload of the app would lose. */
export const working = createStore(0)

/** What has to be finished before the app may reload itself. */
export const beforeUpdate = new Set<() => Promise<unknown>>()
