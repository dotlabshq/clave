// The root of a clave deployment: the panel (which sends a visitor without a session to sign in).
// The hosted service's web image replaces this file with the hosted service's home page.
import { redirect } from "next/navigation";

export default function Home() {
  redirect("/app");
}
