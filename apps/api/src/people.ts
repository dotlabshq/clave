// Kişiler ve davetler: org-service'in kendi uçları (`@baseworks/org` OrgClient), kullanıcının KENDİ
// token'ıyla. clave burada kural yazmaz: kim neyi yapabilir (owner/admin yönetir, son sahip çıkamaz,
// davet edilenin e-postası iam'dan) org-service'in kararıdır; bu katman yalnız geçirir ve hatayı
// Türkçe mesaja çevirir. org-service private olduğu için web buradan ulaşır.
import { Hono, type Context } from 'hono'
import { createOrgClient, OrgError, type Role } from '@baseworks/org'

const ROLES: readonly Role[] = ['owner', 'admin', 'member', 'viewer']
const MESSAGE: Record<string, string> = {
  forbidden: 'Only the org\'s owners and admins can do this',
  not_found: 'Not found (deleted, or not yours)',
  last_owner: 'The org\'s last owner cannot be removed or demoted; make someone else an owner first',
  no_email: 'Your account has no email; invitations match by email',
  email_unavailable: 'Your email could not be verified right now, try again shortly',
  invalid_role: 'role must be owner, admin, member or viewer',
  invalid_email: 'Enter a valid email address',
}

const param = (c: Context, k: string) => c.req.param(k) ?? ''
const bearerOf = (c: Context) => (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, '')
const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>

function role(v: unknown): Role {
  if (!ROLES.includes(v as Role)) throw new OrgError(400, 'invalid_role')
  return v as Role
}

/** org-service hatası → aynı durum kodu, Türkçe mesaj. */
function fail(c: Context, e: unknown) {
  if (!(e instanceof OrgError)) throw e
  const status = (e.status >= 400 && e.status < 600 ? e.status : 502) as 400
  // limit_reached: eklentinin mesajı (plan ve faturalama adresiyle) org-service'ten olduğu gibi gelir (#287).
  const message = e.code === 'limit_reached' && e.message ? e.message : MESSAGE[e.code] ?? `org-service: ${e.code}`
  return c.json({ error: e.code, message }, status)
}

/**
 * `/people`: aktif org'un üyeleri ve davetleri. Önünde orgScoped olmalı (orgId PDP'den).
 * Davet listesi yalnız owner/admin'e açık (org-service); diğerleri için boş döner.
 */
export function peopleRoutes(orgServiceUrl: string) {
  const app = new Hono()
  const org = (c: Context) => createOrgClient({ baseUrl: orgServiceUrl, token: bearerOf(c) })
  const run = (f: (c: Context) => Promise<Response>) => async (c: Context) => { try { return await f(c) } catch (e) { return fail(c, e) } }

  app.get('/', run(async (c) => {
    const o = org(c), id = c.get('orgId') as string
    const manage = ['owner', 'admin'].includes(c.get('orgRole') as string)
    const [members, invitations] = await Promise.all([o.listMembers(id), manage ? o.listInvitations(id) : Promise.resolve([])])
    return c.json({ members, invitations, manage })
  }))
  app.post('/invitations', run(async (c) => {
    const b = await body(c)
    const email = typeof b.email === 'string' ? b.email.trim() : ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new OrgError(400, 'invalid_email')
    return c.json({ invitation: await org(c).createInvitation(c.get('orgId'), { email, role: role(b.role) }) }, 201)
  }))
  app.delete('/invitations/:id', run(async (c) => {
    await org(c).revokeInvitation(c.get('orgId'), param(c, 'id'))
    return c.json({ ok: true })
  }))
  app.patch('/members/:userId', run(async (c) => {
    const member = await org(c).changeMemberRole(c.get('orgId'), param(c, 'userId'), role((await body(c)).role))
    return c.json({ member })
  }))
  app.delete('/members/:userId', run(async (c) => {
    await org(c).removeMember(c.get('orgId'), param(c, 'userId'))
    return c.json({ ok: true })
  }))
  return app
}

/** `/invitations`: girenin kendi davetleri (org bağlamı yok; org-service e-postayı iam'dan eşler). */
export function myInvitationRoutes(orgServiceUrl: string) {
  const app = new Hono()
  const org = (c: Context) => createOrgClient({ baseUrl: orgServiceUrl, token: bearerOf(c) })
  const run = (f: (c: Context) => Promise<Response>) => async (c: Context) => { try { return await f(c) } catch (e) { return fail(c, e) } }

  app.get('/', run(async (c) => c.json({ invitations: await org(c).listMyInvitations() })))
  app.post('/:id/accept', run(async (c) => c.json({ member: await org(c).acceptInvitation(param(c, 'id')) }, 201)))
  app.post('/:id/decline', run(async (c) => { await org(c).declineInvitation(param(c, 'id')); return c.json({ ok: true }) }))
  return app
}
