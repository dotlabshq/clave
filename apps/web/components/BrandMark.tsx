// Katman işareti (plugins/shared/assets/logo.svg ile aynı çizim): site, giriş sayfası ve panel üst çubuğu kullanır.
// Yazı ("clave") yanında durur; işaret dekoratiftir, erişilebilir ad bağlantının aria-label'ında.
export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden focusable="false">
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#ECEAE0" stroke="#262623" strokeOpacity="0.14" strokeWidth="1" />
      <path d="M11 33V15a4 4 0 0 1 4-4H33" stroke="#121212" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M19.5 41.5V23.5a4 4 0 0 1 4-4H41.5" stroke="#121212" strokeWidth="4.5" strokeLinecap="round" />
      <rect x="28" y="28" width="26" height="26" rx="6" fill="#E2885C" />
    </svg>
  );
}
