import { defineConfig } from 'vitest/config'

// Projeksiyon ve policy tanımları testlerden önce bir kez (src/testing/global-setup.ts): yeni kolon ve projeksiyon
// çalışan api'yi beklemez; testler içinde paralel kayıt foldbase'i rebuild'e sokup başka testleri bozuyordu.
// e2e testleri gerçek realm'e (auth, org, iam, foldbase) karşı paralel koşar; 5 sn varsayılanı tüm paket yüklüyken dar kalıyordu.
export default defineConfig({ test: { globalSetup: ['./src/testing/global-setup.ts'], testTimeout: 15_000 } })
