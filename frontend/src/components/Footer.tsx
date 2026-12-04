import React from 'react';
import { Link } from 'react-router';
import { BrandMark, Wordmark } from './Brand';
import { paths } from '../lib/paths';

const COLUMNS: { title: string; links: [string, string][] }[] = [
  {
    title: 'Verify',
    links: [
      [paths.welcome, 'Get verified'],
      [paths.projects, 'Projects'],
      [paths.leaderboard, 'Leaderboard'],
      [paths.sponsor, 'Sponsor syncs'],
    ],
  },
  {
    title: 'Earn',
    links: [
      [paths.bounties, 'Open bounties'],
      [paths.newBounty, 'Post a bounty'],
      [paths.faq, 'FAQ'],
    ],
  },
];

export const Footer: React.FC = () => (
  <footer className="mt-auto border-t border-white/[0.07]" style={{ background: 'var(--bg)' }}>
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
      <div>
        <Link to={paths.home} className="flex items-center gap-2.5 w-fit">
          <BrandMark size={28} />
          <Wordmark />
        </Link>
        <p className="t-body-sm mt-4 max-w-xs">
          Verifiable proof of open-source work in web3. Every merged PR in a listed project is checked, scored and
          anchored on-chain.
        </p>
        <p className="mt-6 font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate-500">Anchored on Base</p>
      </div>
      {COLUMNS.map((col) => (
        <div key={col.title}>
          <p className="t-label mb-4">{col.title}</p>
          <ul className="space-y-2.5 text-sm">
            {col.links.map(([to, label]) => (
              <li key={to}>
                <Link to={to} className="text-slate-400 hover:text-white transition-colors">{label}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div>
        <p className="t-label mb-4">Elsewhere</p>
        <ul className="space-y-2.5 text-sm">
          {['GitHub', 'Discord', 'Terms', 'Privacy'].map((link) => (
            <li key={link}><a href="#" className="text-slate-400 hover:text-white transition-colors">{link}</a></li>
          ))}
        </ul>
      </div>
    </div>
    <div className="border-t border-white/[0.06]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-2">
        <p className="t-meta">© {new Date().getFullYear()} SourceGuild</p>
        <p className="t-meta font-mono">Merge · Verify · Prove</p>
      </div>
    </div>
  </footer>
);
