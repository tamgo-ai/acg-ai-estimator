import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RO Auditor — Auto Collision Group",
  description: "Finds performed-but-unbilled operations on a repair order, with source and dollars.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
