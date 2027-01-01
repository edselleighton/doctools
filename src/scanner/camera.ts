import { toJpeg } from '../files/canvas'

export interface Camera {
  /** A small copy of what the camera sees now, or undefined if it has no picture yet. */
  frame(): ImageData | undefined
  capture(): Promise<Blob>
  /** Turns the light next to the camera on or off. Missing if the browser or the device has none to offer. */
  light: ((on: boolean) => Promise<void>) | undefined
  stop(): void
}

const FRAME_EDGE = 360

function explain(error: unknown): Error {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError') return new Error('Camera access was not allowed. You can change this in the browser’s site settings.')
  if (name === 'NotFoundError') return new Error('No camera was found.')
  if (name === 'NotReadableError') return new Error('The camera is being used by another app.')
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Shows the live camera in `video`, preferring the back camera on phones.
 * Aborting `signal` while the camera is still opening turns it off again.
 */
export async function openCamera(video: HTMLVideoElement, signal: AbortSignal): Promise<Camera> {
  // Browsers only offer the camera on HTTPS pages and on localhost.
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not offer the camera on this page.')

  // Without `resizeMode: none`, Chrome may crop the picture to the requested shape.
  // TypeScript does not know this setting yet.
  const size = { width: { ideal: 2560 }, height: { ideal: 1920 }, resizeMode: { ideal: 'none' } }

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, ...size },
    })
  } catch (error) {
    throw explain(error)
  }

  const stop = () => {
    for (const track of stream.getTracks()) track.stop()
    video.srcObject = null
  }

  try {
    signal.throwIfAborted()
    video.srcObject = stream
    await video.play()
    signal.throwIfAborted()
  } catch (error) {
    stop()
    throw explain(error)
  }

  const [track] = stream.getVideoTracks()
  // TypeScript does not know the torch yet. Safari and Firefox do not either.
  const { torch } = (track?.getCapabilities?.() ?? {}) as { torch?: boolean }
  // New settings replace all earlier ones, so the size has to be asked for again.
  const light = async (on: boolean) => track!.applyConstraints({ ...size, advanced: [{ torch: on } as MediaTrackConstraintSet] })

  const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true })

  return {
    stop,
    light: torch ? light : undefined,
    frame() {
      const { videoWidth, videoHeight } = video
      if (!small || !videoWidth) return undefined
      const scale = Math.min(1, FRAME_EDGE / Math.max(videoWidth, videoHeight))
      const width = Math.round(videoWidth * scale)
      const height = Math.round(videoHeight * scale)
      if (small.canvas.width !== width || small.canvas.height !== height) Object.assign(small.canvas, { width, height })
      small.drawImage(video, 0, 0, width, height)
      return small.getImageData(0, 0, width, height)
    },
    async capture() {
      const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight)
      const context = canvas.getContext('2d')
      if (!context || !canvas.width) throw new Error('The camera is not ready yet')
      context.drawImage(video, 0, 0)
      return toJpeg(canvas, 'Could not save the photo')
    },
  }
}
