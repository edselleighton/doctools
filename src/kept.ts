import { useSyncExternalStore } from 'react'

/** A value that screens can show, and that outlives them. */
export interface Store<T> {
  get(): T
  set(next: T | ((now: T) => T)): void
  subscribe(listener: () => void): () => void
}

export function createStore<T>(first: T): Store<T> {
  let now = first
  const listeners = new Set<() => void>()
  return {
    get: () => now,
    set(next) {
      now = typeof next === 'function' ? (next as (now: T) => T)(now) : next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export const useStore = <T,>(store: Store<T>) => useSyncExternalStore(store.subscribe, store.get)

const kept = new Map<string, Store<unknown>>()

/** Like useState, but it survives leaving the screen. It is forgotten when the app closes. */
export function useKept<T>(key: string, first: T) {
  if (!kept.has(key)) kept.set(key, createStore<unknown>(first))
  const store = kept.get(key) as Store<T>
  return [useStore(store), store.set] as const
}
