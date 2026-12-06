import { Resvg } from '@resvg/resvg-js';

/** Social share card (1200×630) for a contributor. Rendered to PNG because X, LinkedIn etc. don't accept SVG. */

const TONE: Record<number, string> = { 1: '#b4785a', 2: '#7ba7c9', 3: '#5fb49c', 4: '#e2b04a', 5: '#f2ecdf' };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

export interface CardData {
  name: string;
  handle: string;
  tierLabel: string;
  tier: number;
  level: number;
  xp: number;
  contributions: number;
  projects: number;
  rank: number | null;
  topProjects: string[];
}

export function cardSvg(d: CardData): string {
  const tone = TONE[d.tier] ?? TONE[1];
  const n = (x: number) => x.toLocaleString('en-US');
  const stats: [string, string][] = [
    [n(d.xp), 'XP'],
    [String(d.level), 'LEVEL'],
    [n(d.contributions), 'VERIFIED PRS'],
    [d.rank ? `#${n(d.rank)}` : '—', 'RANK'],
  ];
  const projects = d.topProjects.slice(0, 3).join('  ·  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs><radialGradient id="g" cx="85%" cy="0%" r="80%"><stop offset="0" stop-color="${tone}" stop-opacity=".32"/><stop offset="1" stop-color="#0d0c0a" stop-opacity="0"/></radialGradient></defs>
<rect width="1200" height="630" fill="#0d0c0a"/><rect width="1200" height="630" fill="url(#g)"/>
<rect x="24" y="24" width="1152" height="582" rx="28" fill="none" stroke="${tone}" stroke-opacity=".45" stroke-width="2"/>
<g font-family="DejaVu Sans Mono, monospace" font-size="22" letter-spacing="5" fill="#a29a8a">
<text x="80" y="104">SOURCEGUILD</text><text x="1120" y="104" text-anchor="end">VERIFIED OPEN-SOURCE WORK</text></g>
<text x="80" y="250" font-family="DejaVu Serif, serif" font-size="76" fill="#f2ecdf">${esc(d.name)}</text>
<text x="80" y="306" font-family="DejaVu Sans, sans-serif" font-size="30" fill="#a29a8a">${esc(d.handle)}</text>
<g transform="translate(80 350)"><rect width="${d.tierLabel.length * 18 + 64}" height="52" rx="26" fill="${tone}" fill-opacity=".14" stroke="${tone}" stroke-opacity=".6"/>
<text x="32" y="35" font-family="DejaVu Sans Mono, monospace" font-size="24" letter-spacing="3" fill="${tone}">${esc(d.tierLabel.toUpperCase())}</text></g>
${stats
  .map(
    ([v, l], i) => `<g transform="translate(${80 + i * 270} 500)"><text font-family="DejaVu Serif, serif" font-size="52" fill="#f2ecdf">${esc(v)}</text>
<text y="40" font-family="DejaVu Sans Mono, monospace" font-size="18" letter-spacing="3" fill="#8a8274">${l}</text></g>`,
  )
  .join('\n')}
${projects ? `<text x="1120" y="380" text-anchor="end" font-family="DejaVu Sans, sans-serif" font-size="24" fill="#d6cebe">${esc(projects)}</text>` : ''}
</svg>`;
}

export function renderPng(svg: string): Buffer {
  return new Resvg(svg, {
    font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' },
    fitTo: { mode: 'width', value: 1200 },
  })
    .render()
    .asPng();
}

/** Minimal page for crawlers: Open Graph tags, then a meta-refresh to the profile in the app (no inline script, so CSP-safe). */
export function shareHtml(o: { title: string; description: string; image: string; url: string }): string {
  const t = esc(o.title);
  const d = esc(o.description);
  return `<!doctype html><html><head><meta charset="utf-8">
<title>${t}</title>
<meta name="description" content="${d}">
<meta property="og:type" content="profile"><meta property="og:title" content="${t}"><meta property="og:description" content="${d}">
<meta property="og:image" content="${esc(o.image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:url" content="${esc(o.url)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${esc(o.image)}">
<meta http-equiv="refresh" content="0;url=${esc(o.url)}">
</head><body><a href="${esc(o.url)}">${t}</a></body></html>`;
}
