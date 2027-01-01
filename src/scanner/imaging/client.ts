import type { Corners } from '../../files/geometry'
import type { CleanPage, Job, JobReply, JobRequest } from './messages'

export interface Scanner {
  /** Finds the page in a small video frame. Corners are fractions of the frame's size. */
  find(frame: ImageData): Promise<Corners | undefined>
  /** Finds the page in a photo. Corners are fractions of the photo's size. */
  locate(photo: Blob): Promise<Corners | undefined>
  /** Crops the photo to the corners, straightens it, and cleans it up. */
  clean(photo: Blob, corners: Corners): Promise<CleanPage>
  /** Whether the worker has ended. Nothing works any more then. */
  ended(): boolean
  /** Ends the worker, which is the only way to give back OpenCV's memory. */
  close(): void
}

export function openScanner(): Scanner {
  const worker = new Worker(new URL('./opencv.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { resolve(result: unknown): void; reject(error: Error): void }>()
  let lastId = 0
  let ended: Error | undefined

  function end(reason: Error) {
    ended ??= reason
    worker.terminate()
    for (const { reject } of waiting.values()) reject(ended)
    waiting.clear()
  }

  worker.onmessage = ({ data }: MessageEvent<JobReply>) => {
    const job = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) job?.reject(new Error(data.error))
    else job?.resolve(data.result)
  }
  worker.onerror = (event) => end(new Error(event.message || 'The image tools stopped unexpectedly'))

  function run<T>(job: Job, transfer: Transferable[] = []): Promise<T> {
    if (ended) return Promise.reject(ended)
    return new Promise<T>((resolve, reject) => {
      const id = (lastId += 1)
      waiting.set(id, { resolve: (result) => resolve(result as T), reject })
      const request: JobRequest = { ...job, id }
      worker.postMessage(request, transfer)
    })
  }

  return {
    find: (frame) => run({ type: 'find', frame }, [frame.data.buffer]),
    locate: (photo) => run({ type: 'locate', photo }),
    clean: (photo, corners) => run({ type: 'clean', photo, corners }),
    ended: () => ended !== undefined,
    close: () => end(new Error('The scanner was closed')),
  }
}
