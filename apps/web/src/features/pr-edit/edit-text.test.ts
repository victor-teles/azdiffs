import { describe, expect, test } from 'bun:test'
import { descriptionCount, normalizeTitle, parseWorkItemQuery } from './edit-text.ts'

describe('normalizeTitle', () => {
  test('one line, trimmed', () => {
    expect(normalizeTitle('  Fix the\nlogin\r\npage\r ')).toBe('Fix the login page')
    expect(normalizeTitle('Same')).toBe('Same')
    expect(normalizeTitle(' \n ')).toBe('')
  })
})

describe('descriptionCount', () => {
  test('near from 3,600; over past 4,000', () => {
    const at = (length: number) => descriptionCount('x'.repeat(length))
    expect(at(3599)).toEqual({ length: 3599, limit: 4000, near: false, over: false })
    expect(at(3600)).toEqual({ length: 3600, limit: 4000, near: true, over: false })
    expect(at(4000)).toEqual({ length: 4000, limit: 4000, near: true, over: false })
    expect(at(4001)).toEqual({ length: 4001, limit: 4000, near: true, over: true })
  })

  test('counts JavaScript string length, not trimmed', () => {
    expect(descriptionCount('  é😀 ').length).toBe(6)
  })
})

describe('parseWorkItemQuery', () => {
  test('each kind', () => {
    expect(parseWorkItemQuery('')).toEqual({ kind: 'mine' })
    expect(parseWorkItemQuery('   ')).toEqual({ kind: 'mine' })
    expect(parseWorkItemQuery('7')).toEqual({ kind: 'id', id: 7 })
    expect(parseWorkItemQuery('#12')).toEqual({ kind: 'id', id: 12 })
    expect(parseWorkItemQuery(' 12 ')).toEqual({ kind: 'id', id: 12 })
    expect(parseWorkItemQuery('a')).toEqual({ kind: 'hint' })
    expect(parseWorkItemQuery('#')).toEqual({ kind: 'hint' })
    expect(parseWorkItemQuery('ab')).toEqual({ kind: 'title', text: 'ab' })
    expect(parseWorkItemQuery('12a')).toEqual({ kind: 'title', text: '12a' })
    expect(parseWorkItemQuery('0')).toEqual({ kind: 'hint' })
  })
})
