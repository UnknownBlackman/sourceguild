/** Shields-style README badge: "sourceguild | Tier II · 1,240 XP". Pure SVG, no external fonts or images. */

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Rough Verdana 11px advance widths, good enough to size the badge. */
function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    if ('iljI.,:;|!\' '.includes(ch)) w += 3.6;
    else if ('mwMW'.includes(ch)) w += 10;
    else if (/[A-Z0-9]/.test(ch)) w += 7.4;
    else if (ch === '·') w += 4.4;
    else w += 6.4;
  }
  return Math.ceil(w);
}

export function badgeSvg(label: string, message: string, opts: { muted?: boolean } = {}): string {
  const padX = 7;
  const lw = textWidth(label) + padX * 2;
  const mw = textWidth(message) + padX * 2;
  const w = lw + mw;
  const right = opts.muted ? '#5c564c' : '#e2b04a';
  const rightText = opts.muted ? '#f2ecdf' : '#1a1408';
  const title = esc(`${label}: ${message}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${title}">
<title>${title}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#151310"/><rect x="${lw}" width="${mw}" height="20" fill="${right}"/><rect width="${w}" height="20" fill="url(#s)"/></g>
<g text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="14" fill="#f2ecdf">${esc(label)}</text>
<text x="${lw + mw / 2}" y="14" fill="${rightText}" font-weight="bold">${esc(message)}</text>
</g></svg>`;
}
