import type { Metadata } from "next";
import { AppHeader } from "@/components/layout/AppHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "FocusMirror — Cognitive Load & Attention Companion",
  description:
    "Real-time attention monitoring, fatigue awareness, and cognitive-load management.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground selection:bg-accent/25 selection:text-white">
        <AppHeader />
        <main className="flex w-full flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
