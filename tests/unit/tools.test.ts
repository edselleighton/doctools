import { beforeEach, expect, it, vi } from 'vitest'

const scanners: { close: ReturnType<typeof vi.fn> }[] = []
vi.mock('../../src/scanner/imaging/client', () => ({
  openScanner: () => {
    const scanner = { close: vi.fn(), ended: () => false }
    scanners.push(scanner)
    return scanner
  },
}))
const { createTools } = await import('../../src/scanner/tools')

beforeEach(() => void (scanners.length = 0))

function later() {
  let finish = () => {}
  const promise = new Promise<void>((resolve) => (finish = resolve))
  return { promise, finish }
}

it('closes the scanner only after running jobs are done', async () => {
  const tools = createTools()
  const [one, two] = [later(), later()]
  const jobs = [tools.run(() => one.promise), tools.run(() => two.promise)]
  tools.closeScanner()
  one.finish()
  await jobs[0]
  expect(scanners[0]!.close).not.toHaveBeenCalled()
  two.finish()
  await jobs[1]
  expect(scanners[0]!.close).toHaveBeenCalledOnce()
  tools.scanner()
  expect(scanners).toHaveLength(2)
})

it('keeps the scanner open if another screen needs it before the job is done', async () => {
  const tools = createTools()
  const job = later()
  const running = tools.run(() => job.promise)
  tools.closeScanner()
  tools.scanner()
  job.finish()
  await running
  expect(scanners[0]!.close).not.toHaveBeenCalled()
  tools.closeScanner()
  expect(scanners[0]!.close).toHaveBeenCalledOnce()
})

it('closes the scanner after a job that starts once the screen was left', async () => {
  const tools = createTools()
  const job = later()
  const failing = tools.run(() => job.promise.then(() => Promise.reject(new Error('no'))))
  tools.closeScanner()
  job.finish()
  await expect(failing).rejects.toThrow('no')
  await tools.run(() => Promise.resolve())
  expect(scanners).toHaveLength(2)
  for (const { close } of scanners) expect(close).toHaveBeenCalledOnce()
})

it('keeps the scanner open between the jobs of a screen that holds it', async () => {
  const tools = createTools()
  tools.scanner()
  await tools.run(() => Promise.resolve())
  expect(scanners[0]!.close).not.toHaveBeenCalled()
  tools.closeScanner()
  expect(scanners[0]!.close).toHaveBeenCalledOnce()
})

it('waits for all saving of one page, or of every page, even if it fails', async () => {
  const tools = createTools()
  expect(tools.saved()).toBeUndefined()
  const [slow, other] = [later(), later()]
  tools.track('a', slow.promise)
  tools.track('a', Promise.reject(new Error('no')))
  tools.track('b', other.promise)
  const done = vi.fn()
  const page = tools.saved('a')!.then(() => done('a'))
  const all = tools.saved()!.then(() => done('all'))
  await new Promise((resolve) => setTimeout(resolve))
  expect(done).not.toHaveBeenCalled()
  slow.finish()
  await page
  expect(done.mock.calls).toEqual([['a']])
  other.finish()
  await all
  expect(tools.saved()).toBeUndefined()
})
