import type { Metadata } from "next";
import "@fontsource-variable/cormorant-garamond/wght.css";
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "./globals.css";
import { brandName } from "@/lib/site-config";

export async function generateMetadata(): Promise<Metadata> {
  const name = await brandName();
  return {
    title: { default: `${name} — Inteligência jurídica`, template: `%s — ${name}` },
    description: "Petições, análise de documentos e pesquisa em uma única plataforma.",
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/tema.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
