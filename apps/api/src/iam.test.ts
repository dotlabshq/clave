// iamRead (#94): idempotent iam okuması 5xx ya da ağ hatasında bir kez yeniden dener; 4xx'te denemez.
import { describe, expect, it } from 'vitest'
import { IamError } from '@baseworks/iam'
import { iamRead } from './iam'

const failing = (errs: unknown[], value = 'ok') => {
  let n = 0
  const fn = async () => { n++; const e = errs.shift(); if (e) throw e; return value }
  return { fn, calls: () => n }
}

describe('iamRead', () => {
  it('5xx ve ağ hatasında bir kez yeniden dener', async () => {
    const a = failing([new IamError(500, 'internal', 'boom')])
    await expect(iamRead(a.fn, 0)).resolves.toBe('ok')
    expect(a.calls()).toBe(2)
    const b = failing([new TypeError('fetch failed')])
    await expect(iamRead(b.fn, 0)).resolves.toBe('ok')
    expect(b.calls()).toBe(2)
  })

  it('4xx\'te ve ikinci hatada vazgeçer', async () => {
    const a = failing([new IamError(401, 'unauthorized', 'no')])
    await expect(iamRead(a.fn, 0)).rejects.toMatchObject({ status: 401 })
    expect(a.calls()).toBe(1)
    const b = failing([new IamError(502, 'x', 'x'), new IamError(502, 'x', 'x')])
    await expect(iamRead(b.fn, 0)).rejects.toMatchObject({ status: 502 })
    expect(b.calls()).toBe(2)
  })
})
