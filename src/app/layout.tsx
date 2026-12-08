import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LegoAgent Corp — Oficina Virtual 3D Multi-Agente',
  description:
    'Mini empresa virtual estilo LEGO en Windows conectada en local a Google Antigravity y Cursor.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-slate-950 text-slate-100 antialiased"
      >
        {children}
      </body>
    </html>
  );
}
