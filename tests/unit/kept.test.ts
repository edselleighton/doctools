import { expect, test, vi } from 'vitest'
import { createStore } from '../../src/kept'

test('keeps a value while no screen shows it, and tells the screens that do', () => {
  const store = createStore(1)
  const listener = vi.fn()
  const stop = store.subscribe(listener)
  store.set(2)
  stop()
  store.set((now) => now + 1)
  expect(store.get()).toBe(3)
  expect(listener).toHaveBeenCalledOnce()
})
