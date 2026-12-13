import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tontine",
  description: "Registre sécurisé de tontine"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr"><body style={{ margin: 0, fontFamily: "system-ui, sans-serif" }}>{children}</body></html>;
}
