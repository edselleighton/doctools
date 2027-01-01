import type { Corners } from '../../files/geometry'

/** Corners sent between threads are fractions of the picture's width and height, from 0 to 1. */
export type Job =
  | { type: 'find'; frame: ImageData }
  | { type: 'locate'; photo: Blob }
  | { type: 'clean'; photo: Blob; corners: Corners }

/** A straightened page, cleaned up and as it was photographed. Both are JPEGs. */
export interface CleanPage {
  clean: Blob
  original: Blob
}

export type JobRequest = Job & { id: number }
export type JobReply = { id: number; result: unknown } | { id: number; error: string }
