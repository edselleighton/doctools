import { afterEach, expect, it, vi } from 'vitest'
import { openCamera } from '../../src/scanner/camera'

afterEach(() => vi.unstubAllGlobals())

function fakes() {
  const track = { stop: vi.fn() }
  const video = { srcObject: null, play: vi.fn(async () => {}) } as unknown as HTMLVideoElement
  let allow = () => {}
  const permission = new Promise((resolve) => (allow = () => resolve({ getTracks: () => [track], getVideoTracks: () => [track] })))
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => permission } })
  return { track, video, allow }
}

it('turns the camera off if the screen closed while waiting for permission', async () => {
  const { track, video, allow } = fakes()
  const closing = new AbortController()
  const opening = openCamera(video, closing.signal)
  closing.abort()
  allow()
  await expect(opening).rejects.toThrow()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
})

it('keeps the camera on until it is stopped', async () => {
  const { track, video, allow } = fakes()
  allow()
  const camera = await openCamera(video, new AbortController().signal)
  expect(track.stop).not.toHaveBeenCalled()
  camera.stop()
  expect(track.stop).toHaveBeenCalledOnce()
})
