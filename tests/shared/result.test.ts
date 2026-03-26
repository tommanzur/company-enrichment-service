import { describe, it, expect } from 'vitest'
import { ok, err, isOk, isErr } from '../../src/shared/result.js'

describe('Result helpers', () => {
  describe('isOk', () => {
    it('returns true for Ok values', () => {
      expect(isOk(ok(42))).toBe(true)
      expect(isOk(ok('hello'))).toBe(true)
      expect(isOk(ok(null))).toBe(true)
    })

    it('returns false for Err values', () => {
      expect(isOk(err('oops'))).toBe(false)
      expect(isOk(err(new Error()))).toBe(false)
    })
  })

  describe('isErr', () => {
    it('returns true for Err values', () => {
      expect(isErr(err('oops'))).toBe(true)
      expect(isErr(err(new Error()))).toBe(true)
    })

    it('returns false for Ok values', () => {
      expect(isErr(ok(42))).toBe(false)
      expect(isErr(ok(null))).toBe(false)
    })
  })
})
