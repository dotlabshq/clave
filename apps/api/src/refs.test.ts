import { describe, expect, it } from 'vitest'
import { matchRef } from './refs'
import { Invalid } from './setup'

const rows = [
  { id: 'wi-01a19143-cfb8-751d-81b9-423af2f27e7d', no: 12 },
  { id: 'wi-01a19152-80ce-7cc9-a9be-e8370a09a294', no: 13 },
  { id: 'wi-0199aaaa-0000-7000-8000-000000000000', no: null },
]
const code = (f: () => unknown) => { try { f(); return null } catch (e) { return e instanceof Invalid ? `${e.code}/${e.status}` : 'other' } }

describe('iş referansı (ADR-0010 faz 5)', () => {
  it('tam id, #numara, çıplak numara, tekil önek (wi- ile ya da onsuz)', () => {
    expect(matchRef(rows, rows[0]!.id).no).toBe(12)
    expect(matchRef(rows, '#13').no).toBe(13)
    expect(matchRef(rows, '12').no).toBe(12)
    expect(matchRef(rows, 'wi-01a19143').no).toBe(12)
    expect(matchRef(rows, '01a19152-80ce').no).toBe(13)
    expect(matchRef(rows, ' wi-0199 ').no).toBeNull()   // yalnız rakamdan oluşan metin numaradır, önek değil
  })
  it('belirsiz önek 409, bulunamayan ve kısa önek 404, boş 404', () => {
    expect(code(() => matchRef(rows, 'wi-01a19'))).toBe('ambiguous_ref/409')
    expect(code(() => matchRef(rows, '01a'))).toBe('not_found/404')
    expect(code(() => matchRef(rows, '#99'))).toBe('not_found/404')
    expect(code(() => matchRef(rows, 'wi-ffff'))).toBe('not_found/404')
    expect(code(() => matchRef(rows, ''))).toBe('not_found/404')
  })
})
