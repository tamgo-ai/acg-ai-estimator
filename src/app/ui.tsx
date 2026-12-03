"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const pct = (n: number) => `${Math.round(n * 100)}%`;

const NAV = [
  { href: "/", label: "Repair orders" },
  { href: "/library", label: "Library" },
  { href: "/learning", label: "Learning" },
  { href: "/rules", label: "Rules" },
];

export function TopBar({ children }: { children?: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="top">
      <Link href="/" className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/acg-logo.png" alt="Auto Collision Group" />
        <span>RO AUDITOR</span>
      </Link>
      <nav className="nav" aria-label="Sections">
        {NAV.map((n) => {
          const current = n.href === "/" ? path === "/" || path.startsWith("/ro/") : path.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={current ? "page" : undefined}>
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="spacer" />
      {children}
    </div>
  );
}

/** fetch + JSON + a readable error. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
