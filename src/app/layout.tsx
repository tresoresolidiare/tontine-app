import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tontine — Registre sécurisé",
  description: "Espace sécurisé de gestion de tontine"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr" suppressHydrationWarning><body>{children}</body></html>;
}
