import type { Metadata } from "next";
import { Analytics } from "@/components/site/Analytics";
import "./site.css";

// Public site root (landing, pricing, docs): English, dotlabs brand tokens. The panel (/app) has its own root.
export const metadata: Metadata = {
  metadataBase: new URL("https://clave.one"),
  title: { default: "clave · Agents and people, on one plan", template: "%s · clave" },
  description: "A company plan you can zoom from the year to a single task. Agents claim the work and leave evidence; people approve the risky steps and review the result.",
  openGraph: { title: "clave · Agents and people, on one plan", url: "https://clave.one", siteName: "clave" },
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="alternate" type="text/plain" href="/llms.txt" title="llms.txt" />
      </head>
      <body className="site">{children}<Analytics /></body>
    </html>
  );
}
