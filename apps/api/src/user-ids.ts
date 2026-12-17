// Tek seferlik geçiş: auth iam'a bağlanınca token'daki `sub` ham giriş adından
// (dev modunda `admin`) iam'ın kullanıcı id'sine döner; üyelikler eski id'de kalır. Eski id'nin her
// org'daki rolü yeni id'ye aynı rolle verilir. Kendi kuralı yok: yalnız org-service ve iam uçları.
// Tekrar çalışması zararsız (rolü zaten olan atlanır).
//
// Gerekenler: kişi auth iam'a bağlıyken bir kez giriş yapmış olmalı (iam kaydı girişte oluşur) ve
// org-service'te ORG_MEMBERSHIP_WRITERS=clave-api (service token'la üye yazmak için). Geçişten sonra
// o ayar kaldırılır.
import { serviceToken } from '@baseworks/auth/service-token'
import { createOrgClient } from '@baseworks/org'
import { createIamClient } from '@baseworks/iam'
import { CLIENT_ID } from './iam'

export type MigrateOptions = { from: string; email: string; apply: boolean; dropOld: boolean; log?: (line: string) => void }

export function migrationEnv(env: NodeJS.ProcessEnv = process.env) {
  const need = (k: string) => { const v = env[k]; if (!v) throw new Error(`${k} is required`); return v }
  return {
    token: serviceToken({ auth_url: need('AUTH_URL'), client_id: CLIENT_ID, client_secret: need('CLAVE_API_AUTH_SECRET') }),
    orgUrl: need('ORG_SERVICE_URL').replace(/\/+$/, ''),
    iamUrl: need('IAM_SERVICE_URL'),
  }
}

/** Yazılan üyelik sayısı. Yeni id iam'da yoksa (kişi henüz girmemiş) iam'ın 404'ü fırlar. */
export async function migrateUserIds(o: MigrateOptions, env = migrationEnv()): Promise<number> {
  const log = o.log ?? console.log
  const iam = createIamClient({ baseUrl: env.iamUrl, token: await env.token() })
  const org = createOrgClient({ baseUrl: env.orgUrl, token: await env.token() })

  const to = (await iam.lookupByEmail(o.email)).id
  log(`${o.from} → ${to} (${o.email})${o.apply ? '' : '  [dry run]'}`)
  if (to === o.from) return 0

  // Bütün org'lar yalnız service token'la listelenir (org-service GET /all-orgs).
  const all = await fetch(`${env.orgUrl}/all-orgs`, { headers: { authorization: `Bearer ${await env.token()}` } })
  if (!all.ok) throw new Error(`all-orgs: HTTP ${all.status}`)
  const orgs = ((await all.json()) as { orgs: Array<{ id: string; slug: string }> }).orgs

  let moved = 0
  for (const g of orgs) {
    const old = await org.effectiveRole(g.id, o.from)
    if (old.role === 'none') continue
    const now = await org.effectiveRole(g.id, to)
    // Yeni id'nin zaten bir rolü varsa ona dokunulmaz (düşürmek son sahibi kaldırabilir; org-service reddeder).
    log(`  ${g.slug.padEnd(32)} ${old.role.padEnd(7)} ${now.role === 'none' ? 'eklenecek' : `yeni id'de zaten ${now.role}`}`)
    if (!o.apply) continue
    if (now.role === 'none') { await org.addMember(g.id, { user_id: to, role: old.role }); moved++ }
    if (o.dropOld) await org.removeMember(g.id, o.from)
  }
  log(o.apply ? `${moved} memberships written${o.dropOld ? ', old id removed' : ''}` : 'dry run finished')
  return moved
}

/**
 * Açılışta (prod'da betik çalıştırılamaz: org ve iam private). MIGRATE_USER_IDS="<eski id>:<e-posta>,…".
 * Kişi henüz girmediyse 30 sn'de bir, en çok bir saat dener; sonra bırakır. Uygular ve eski id'yi çıkarır.
 */
export function migrateOnBoot(spec: string, env = migrationEnv()) {
  const pairs = spec.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
    const i = p.indexOf(':')
    if (i < 1) throw new Error(`MIGRATE_USER_IDS: "${p}" must be <old id>:<email>`)
    return { from: p.slice(0, i), email: p.slice(i + 1) }
  })
  const log = (line: string) => console.log(`clave-api: identity migration: ${line}`)
  for (const { from, email } of pairs) {
    void (async () => {
      for (let attempt = 1; attempt <= 120; attempt++) {
        try { await migrateUserIds({ from, email, apply: true, dropOld: true, log }, env); return } catch (e) {
          if (attempt === 1 || attempt % 10 === 0) log(`${from}: ${(e as Error).message}; 30 sn sonra yeniden (${attempt}/120)`)
          await new Promise((r) => setTimeout(r, 30_000))
        }
      }
      log(`${from}: not done within an hour, giving up`)
    })()
  }
}
