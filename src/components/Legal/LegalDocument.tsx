// Building blocks for the privacy policy and terms of use (app/(legal)). The texts themselves are
// in PrivacyPolicy.tsx and TermsOfUse.tsx, one version per language: long legal text reads better as
// markup than as message keys.
import type { ReactNode } from "react";

/** Who runs the service (the GDPR "controller") and where to reach them. */
export const OPERATOR = {
  name: "Dimitrios Kyprianou",
  nameEl: "Δημήτριος Κυπριανού",
  email: "nestestia.app@gmail.com",
  site: "nestestia.com",
};

/** Change this whenever either text changes. */
export const LEGAL_UPDATED = new Date("2026-12-10T00:00:00Z");

export function LegalTitle({ title, updated }: { title: string; updated: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
      <p className="mt-1 text-sm text-slate-400">{updated}</p>
    </header>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 space-y-3">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {children}
    </section>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className="leading-relaxed text-slate-300">{children}</p>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 leading-relaxed text-slate-300">{children}</ul>;
}

export function ContactEmail() {
  return (
    <a href={`mailto:${OPERATOR.email}`} className="text-cyan-300 underline-offset-2 hover:underline">
      {OPERATOR.email}
    </a>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-cyan-300 underline-offset-2 hover:underline">
      {children}
    </a>
  );
}
