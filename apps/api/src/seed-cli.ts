// `just seed`: mock veriyi FOLDBASE_TENANT'a (dev org'un id'si, `just dev-org` yazar) yükler.
import { foldbaseFromEnv } from './foldbase'
import { loadMock, seed } from './seed'

const tenant = process.env.FOLDBASE_TENANT
if (!tenant) throw new Error('FOLDBASE_TENANT gerekli (just dev-org)')
const r = await seed(loadMock(), foldbaseFromEnv()(tenant))
console.log(r.skipped ? `seed: tenant "${tenant}" already has data, nothing written` : `seed: tenant "${tenant}" ← ${r.events} olay`)
