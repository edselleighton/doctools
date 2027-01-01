import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSiteHeaders } from '../../config/headers'

describe('parseSiteHeaders', () => {
  it('reads only the site-wide block and keeps colons in values', () => {
    const source = [
      '# comment',
      '/*',
      '  X-One: a',
      '  X-Two: blob: data:',
      '',
      '/other/*',
      '  X-One: b',
    ]
    const expected = { 'X-One': 'a', 'X-Two': 'blob: data:' }
    expect(parseSiteHeaders(source.join('\n'))).toEqual(expected)
    expect(parseSiteHeaders(source.join('\r\n'))).toEqual(expected)
  })

  it('rejects a line that is not a header', () => {
    expect(() => parseSiteHeaders('/*\n  nonsense')).toThrow('Invalid header line')
  })

  it('finds a policy in the real file that keeps connections on this site', () => {
    const file = new URL('../../public/_headers', import.meta.url)
    const policy = parseSiteHeaders(readFileSync(file, 'utf8'))['Content-Security-Policy']
    expect(policy).toContain("connect-src 'self';")
    expect(policy).not.toContain("'unsafe-inline'")
    expect(policy).not.toContain("'unsafe-eval'")
  })

  it('asks search engines not to list the site', () => {
    const file = new URL('../../public/_headers', import.meta.url)
    expect(parseSiteHeaders(readFileSync(file, 'utf8'))['X-Robots-Tag']).toContain('noindex')
  })
})
