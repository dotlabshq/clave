// Ziyaret sayacının yeri (dotlabs/growth isteği, 2026-12-22). Açık sürümde boş: kendi sunucusunda kuran kimse
// dotlabs'ın sayacını yüklemez. Barındırılan sürüm bu dosyayı kendi sayacıyla değiştirir; imzası
// aynı kalmalı. Site sayfalarında `event` olmadan çağrılır (sayfa görüntüleme); panelde yalnız kayıt bittiğinde
// `event="signup"` ile, bir kez (SignupMark).
export function Analytics(_: { event?: string; onDone?: () => void }) {
  return null;
}
