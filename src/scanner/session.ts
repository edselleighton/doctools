import { explain } from '../explain'
import { createStore } from '../kept'
import { beforeUpdate, failure, scansChanged } from '../news'
import { createQueue } from './queue'
import { createTools } from './tools'

/**
 * What goes on behind the scanner's screens. Saving goes on after the user has left the scanner.
 * Cleaning up waits until it is opened again, because another tab may use the scanner then.
 */
export const tools = createTools(() => scansChanged.set((now) => now + 1))

/** Goes up whenever pages were cleaned up in the background, so that lists show them. */
export const version = createStore(0)

export const queue = createQueue({
  tools,
  onChange() {
    version.set((now) => now + 1)
    scansChanged.set((now) => now + 1)
  },
  onProblem: (error) => failure.set(`Some pages are not cleaned up yet. ${explain(error)}`),
})

beforeUpdate.add(async () => {
  // Cleaning up can be done again, so that is not waited for without end. Saving cannot.
  await Promise.race([queue.stop(), new Promise((resolve) => setTimeout(resolve, 8000))])
  await tools.saved()
})
