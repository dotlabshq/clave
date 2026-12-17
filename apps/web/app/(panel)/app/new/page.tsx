// Yeni org /start'ta açılır (eski bağlantılar için).
import { redirect } from "next/navigation";

export default function NewOrg() {
  redirect("/start?new=1");
}
