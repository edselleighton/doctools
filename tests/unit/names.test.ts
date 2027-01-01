import { expect, it } from 'vitest'
import { fileName } from '../../src/files/names'
import { matches } from '../../src/scanner/search'

it('makes names safe for files on any system', () => {
  expect(fileName('Scan 2026-12-24 14.30')).toBe('Scan 2026-12-24 14.30')
  expect(fileName('../a\\b:c*?"<>|\u0000')).toBe('a b c')
  expect(fileName(' Résumé 日本. ')).toBe('Résumé 日本')
  expect(fileName('...')).toBe('Scan')
  expect(fileName('Rent\u202Egpj')).toBe('Rentgpj')
  expect(fileName('con')).toBe('Scan con')
  expect(fileName('CON.backup')).toBe('Scan CON.backup')
  expect(fileName('Contract')).toBe('Contract')
})

it('numbers pages only if there are several', () => {
  expect(fileName('Rent', 1, 1)).toBe('Rent')
  expect(fileName('Rent', 2, 12)).toBe('Rent - 02')
})

it('finds names by any words, whatever the case or accents', () => {
  expect(matches('Résumé for María', 'maria resume')).toBe(true)
  expect(matches('Résumé for María', 'mar')).toBe(true)
  expect(matches('Rent', 'rents')).toBe(false)
  expect(matches('Rent', '  ')).toBe(true)
})

it('numbers the pages of long documents so that they sort in order', () => {
  expect(fileName('Report', 7, 12)).toBe('Report - 07')
  expect(fileName('Report', 7, 300)).toBe('Report - 007')
})
