// Yeni org formu: düz HTML formu, JS gerekmez. POST /app/orgs → API POST /orgs (kullanıcının token'ıyla).
// Plan seçimi yok: barındırılan sürümde yeni org Free'de başlar, plan sonra Ayarlar'dan değişir.
// Yedek dosyası seçilirse org boş açılır ve yedek ona geri yüklenir (ADR-0009); örnek plan o zaman yok sayılır.
import { LegalNote } from "@/components/LegalNote";

const ERRORS: Record<string, string> = {
  invalid_name: "The org name must be 2–60 characters.",
  invalid_backup: "The backup file is not JSON; no org was created.",
  restore_failed: "The org was created but the backup could not be loaded (invalid file or the upload stopped). Don't use this org; try again with a new name.",
  failed: "Could not create the org, try again.",
};

export function OrgCreateForm({ error, message, sample }: { error?: string; message?: string; sample: boolean }) {
  // limit_reached: barındırılan sürümün limiti; mesajı (plan ve yükseltme adresiyle) olduğu gibi gösterilir.
  const text = error === "limit_reached" && message ? message : error ? ERRORS[error] ?? ERRORS.failed : null;
  return (
    <form className="org-form" method="post" action="/app/orgs" encType="multipart/form-data">
      <label className="org-field">
        <span>Org name</span>
        <input name="name" required minLength={2} maxLength={60} placeholder="e.g. Acme" autoComplete="organization" />
      </label>
      {sample && (
        <label className="org-check">
          <input type="checkbox" name="sample" />
          <span>Fill with a fictional sample plan to explore first (skips the setup steps)</span>
        </label>
      )}
      <label className="org-field">
        <span>Restore from a backup (optional)</span>
        <input type="file" name="backup" accept="application/json,.json" />
      </label>
      {text && <p className="org-error" role="alert">{text}</p>}
      <button className="app-btn" type="submit">Create org</button>
      <p className="app-note">You become the owner; you can invite others later. <LegalNote action="creating an org" /></p>
    </form>
  );
}
