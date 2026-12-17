// clave-api ↔ iam-service uçtan uca: clave-api kendi kimliğiyle org'a ait bir agent token'ı basar,
// iam doğrular, listeler, iptal eder. `just infra` + `.env.local`; biri yoksa atlanır.
import { describe, expect, it } from 'vitest'
import { IamError } from '@baseworks/iam'
import { iamFromEnv } from './iam'

const iam = iamFromEnv()

describe.skipIf(!iam)('iam: agent token (gerçek auth + iam-service)', () => {
  const org = `org-e2e-${Date.now().toString(36)}`

  it('basılır, doğrulanır, org listesinde görünür, iptal edilince 401', async () => {
    const client = await iam!()
    const { token, secret } = await client.issueToken({ name: 'e2e-agent', type: 'agent', org_id: org, metadata: { agent: 'e2e' } })
    expect(secret).toMatch(/^bwt_/)
    expect(token).toMatchObject({ type: 'agent', org_id: org, user_id: null })

    expect(await client.verifyToken(secret)).toMatchObject({
      token_id: token.id, type: 'agent', org_id: org, user_id: null, metadata: { agent: 'e2e' },
    })
    expect((await client.listTokens({ org_id: org })).map((t) => t.id)).toEqual([token.id])

    await client.revokeToken(token.id)
    const err = await client.verifyToken(secret).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(IamError)
    expect((err as IamError).status).toBe(401)
  })

  it('org\'suz agent token reddedilir (iam kuralı)', async () => {
    const err = await (await iam!()).issueToken({ name: 'x', type: 'agent' }).catch((e: unknown) => e)
    expect((err as IamError).status).toBe(422)
  })
})
