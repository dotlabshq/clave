// Kullanım koşulları notu: barındıranın adresleri LEGAL_TERMS_URL ve LEGAL_PRIVACY_URL (barındırılan serviste clave.one'ın
// sayfaları). Self-host'ta verilmezse not yok; clave'in kendisi kimseye koşul dayatmaz.
export function LegalNote({ action }: { action: string }) {
  const terms = process.env.LEGAL_TERMS_URL, privacy = process.env.LEGAL_PRIVACY_URL;
  if (!terms && !privacy) return null;
  return (
    <>
      {terms && <>By {action} you agree to the <a href={terms}>terms of service</a>.</>}
      {privacy && <> See the <a href={privacy}>privacy policy</a>.</>}
    </>
  );
}
