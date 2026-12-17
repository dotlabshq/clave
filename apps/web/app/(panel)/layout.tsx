import type { Metadata } from "next";
import "@/generated/prototype.css";

export const metadata: Metadata = {
  title: "clave · Plan map",
  description: "A zoomable company plan where agents and people work on the same board.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme ilk boyamadan önce (plan-map motorunun tema düğmesi, clave.theme); yoksa sistem teması
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: "try{var t=localStorage.getItem('clave.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}",
          }}
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
