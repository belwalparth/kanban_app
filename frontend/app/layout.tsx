import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Project board | Kanban",
  description: "Manage project cards and shared boards.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
