import { afterEach, expect, it, vi } from 'vitest'
import { canShare, shareFiles } from '../../src/platform/share'

const files = (count: number) => Array.from({ length: count }, (_, i) => new File(['x'], `${i}.jpg`))
afterEach(() => vi.unstubAllGlobals())

it('knows what can be shared', () => {
  vi.stubGlobal('navigator', {})
  expect(canShare(files(1))).toBe('no')
  vi.stubGlobal('navigator', { share: () => {}, canShare: () => false })
  expect(canShare(files(1))).toBe('no')
  vi.stubGlobal('navigator', { share: () => {}, canShare: () => true })
  expect(canShare(files(10))).toBe('yes')
  expect(canShare(files(11))).toBe('too-many')
})

it('stays silent if the user changes their mind, and says so if sharing fails', async () => {
  const share = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new DOMException('', 'AbortError')).mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
  vi.stubGlobal('navigator', { share })
  await expect(shareFiles(files(1))).resolves.toBe(true)
  await expect(shareFiles(files(1))).resolves.toBe(false)
  await expect(shareFiles(files(1))).rejects.toThrow('Save it instead')
})
