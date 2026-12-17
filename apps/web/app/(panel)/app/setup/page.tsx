import { redirect } from "next/navigation";

// Eski adres: kurulum Ayarlar › Plan'a taşındı.
export default function OldSetup() {
  redirect("/app/settings/plan");
}
