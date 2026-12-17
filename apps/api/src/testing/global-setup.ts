// vitest globalSetup: e2e ve entegrasyon testlerinden önce clave tanımlarını foldbase'e bir kez yazar (main.ts açılışı gibi).
// FOLDBASE_* yoksa (birim testleri, CI'da realm yok) hiçbir şey yapmaz; e2e testleri zaten kendilerini atlar.
import { BOOT_TENANT, foldbaseFromEnv, registerDefinitions } from '../foldbase'
import { registerClient } from './agents'

export default async function setup() {
  if (!process.env.FOLDBASE_SERVICE_URL || !process.env.CLAVE_API_AUTH_SECRET) return
  await registerDefinitions(foldbaseFromEnv()(BOOT_TENANT))
  // Yerel realm (#174): testlerin OAuth istemcisi bir kez; işçiler ortamdan okur.
  if (process.env.AUTH_ORIGIN && process.env.MCP_PUBLIC_URL && !process.env.E2E_OAUTH_CLIENT) {
    process.env.E2E_OAUTH_CLIENT = await registerClient(`${process.env.AUTH_ORIGIN.replace(/\/+$/, '')}/api`)
  }
}
