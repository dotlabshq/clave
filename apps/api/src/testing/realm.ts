// Testler için gerçek bir realm: kendi ES256 anahtarı, JWKS'i yerel bir HTTP sunucusundan.
// requireAuth prod'daki yoldan (AUTH_JWKS_URI) doğrular; sahte doğrulayıcı yok.
import { generateKeyPairSync } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { jwks, loadSigningKey, mint, type IdentityType, type SigningKey } from '@baseworks/auth/identity'
import { resetAuthVerifier } from '@baseworks/auth/hono'

export const ISSUER = 'http://realm.test'
export const AUDIENCE = 'clave'

export interface TestRealm {
  token(sub: string, opts?: { type?: IdentityType; issuer?: string; audience?: string; ttl?: number }): Promise<string>
  /** Başka bir anahtarla imzalanmış token (JWKS'te yok). */
  foreignToken(sub: string): Promise<string>
  close(): Promise<void>
}

const newKey = () => loadSigningKey(
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
)

export async function startRealm(): Promise<TestRealm> {
  const key: SigningKey = await newKey()
  const other: SigningKey = await newKey()
  const server: Server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(jwks(key)))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as AddressInfo
  process.env.AUTH_JWKS_URI = `http://127.0.0.1:${port}/.well-known/jwks.json`
  process.env.AUTH_ISSUER = ISSUER
  process.env.AUTH_AUDIENCE = AUDIENCE
  delete process.env.JWT_SECRET
  resetAuthVerifier()

  const sign = (k: SigningKey, sub: string, o: Parameters<TestRealm['token']>[1] = {}) =>
    mint(k, { sub, type: o.type ?? 'human' }, {
      issuer: o.issuer ?? ISSUER, audience: o.audience ?? AUDIENCE, expiresInSeconds: o.ttl ?? 300,
    })
  return {
    token: (sub, o) => sign(key, sub, o),
    foreignToken: (sub) => sign(other, sub),
    close: () => new Promise((r) => server.close(() => r())),
  }
}
