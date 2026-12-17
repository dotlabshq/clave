// Kimlik geçişi, yerelden (src/user-ids.ts). Prod'da org ve iam private: orada clave-api açılışta
// çalıştırır (MIGRATE_USER_IDS).
//
//   pnpm -F @clave/api exec tsx src/migrate-user-ids.ts --from admin --email admin@dev.localhost [--apply] [--drop-old]
import { migrateUserIds } from './user-ids'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const from = arg('from'), email = arg('email')
if (!from || !email) throw new Error('usage: --from <old id> --email <email> [--apply] [--drop-old]')
await migrateUserIds({ from, email, apply: process.argv.includes('--apply'), dropOld: process.argv.includes('--drop-old') })
