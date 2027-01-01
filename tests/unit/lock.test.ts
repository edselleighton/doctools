import { afterEach, expect, it, vi } from 'vitest'
import { holdOneTab } from '../../src/platform/lock'

afterEach(() => vi.unstubAllGlobals())
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

it('lets the page close when every request is refused, as Safari does then', async () => {
  const request = vi.fn(() => Promise.reject(new DOMException('', 'AbortError')))
  vi.stubGlobal('navigator', { locks: { request } })
  const held = holdOneTab(() => {})
  await wait(20) // Never comes back if it keeps asking without a pause.
  held.stop()
  const asked = request.mock.calls.length
  await wait(20)
  expect(request).toHaveBeenCalledTimes(asked)
})

it('waits for its turn again after another tab took over', async () => {
  let lose = (_: unknown) => {}
  const request = vi.fn((_name: string, _options: LockOptions, work: () => Promise<void>) => {
    void work()
    return new Promise((_, reject) => (lose = reject))
  })
  vi.stubGlobal('navigator', { locks: { request } })
  const onChange = vi.fn()
  const held = holdOneTab(onChange)
  lose(new DOMException('', 'AbortError'))
  await wait(20)
  expect(onChange.mock.calls).toEqual([[true], [false], [true]])
  held.stop()
})
