const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Whether a name has every word of the search in it, whatever the case or accents. */
export function matches(name: string, search: string): boolean {
  const inName = plain(name)
  return plain(search).split(/\s+/).every((word) => inName.includes(word))
}
