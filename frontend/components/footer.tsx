'use client'

import { Link } from 'react-router-dom'
import { ArrowUpRight, ShieldCheck, Sparkles } from 'lucide-react'

const productLinks = [
  { label: 'Platform Features', href: '/features' },
  { label: 'Security Approach', href: '/features' },
  { label: 'Employee Portal', href: '/employee/login' },
]

const companyLinks = [
  { label: 'Admin Console', href: '/employee/login' },
  { label: 'Monitoring Overview', href: '/features' },
  { label: 'Operational Policy', href: '/features' },
]

const legalLinks = [
  { label: 'Privacy Notice', href: '/features' },
  { label: 'Terms of Use', href: '/features' },
  { label: 'Support Contact', href: '/features' },
]

export function Footer() {
  return (
    <footer className="relative overflow-hidden border-t border-white/8 bg-[radial-gradient(circle_at_top_left,rgba(26,158,110,0.12),transparent_24%),radial-gradient(circle_at_top_right,rgba(45,140,255,0.12),transparent_24%),linear-gradient(180deg,#090c14,#06080f)] px-4 py-16 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent,rgba(255,255,255,0.02),transparent)]" />

      <div className="relative mx-auto max-w-7xl">
        <div className="mb-10 grid grid-cols-1 gap-8 lg:grid-cols-[1.25fr_0.8fr_0.8fr_0.8fr]">
          <div className="rounded-[28px] border border-white/8 bg-white/[0.03] p-7 backdrop-blur-sm">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xl font-semibold text-white">Admin View</p>
                <p className="text-sm text-white/45">Insider risk visibility, built for modern teams.</p>
              </div>
            </div>

            <p className="max-w-md text-sm leading-7 text-[#aab3cf]">
              Admin View brings behavioral monitoring, evidence workflows, AI-assisted review, and operator controls into one secure surface.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/15 bg-emerald-400/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                Real-time Monitoring
              </div>
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/15 bg-blue-400/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-blue-300">
                Evidence-first Security
              </div>
            </div>
          </div>

          <FooterColumn title="Product" links={productLinks} />
          <FooterColumn title="Company" links={companyLinks} />
          <FooterColumn title="Legal" links={legalLinks} />
        </div>

        <div className="flex flex-col gap-4 border-t border-white/8 pt-6 text-sm text-white/45 md:flex-row md:items-center md:justify-between">
          <p>© {new Date().getFullYear()} Admin View. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full border border-white/8 bg-white/[0.03] px-3 py-1.5">Secure monitoring workspace</span>
            <span className="rounded-full border border-white/8 bg-white/[0.03] px-3 py-1.5">Built for internal security operations</span>
          </div>
        </div>
      </div>
    </footer>
  )
}

function FooterColumn({
  title,
  links,
}: {
  title: string
  links: Array<{ label: string; href: string }>
}) {
  return (
    <div className="rounded-[24px] border border-white/8 bg-white/[0.02] p-6">
      <h4 className="mb-4 text-sm font-semibold uppercase tracking-[0.22em] text-white/55">{title}</h4>
      <ul className="space-y-3">
        {links.map((item) => (
          <li key={item.label}>
            <Link
              to={item.href}
              className="group inline-flex items-center gap-2 text-sm text-[#aab3cf] transition-colors hover:text-white"
            >
              <span>{item.label}</span>
              <ArrowUpRight className="h-3.5 w-3.5 opacity-40 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
