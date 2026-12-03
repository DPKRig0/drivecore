// Egyszerű, beágyazott SVG ikonok az eszköztípusokhoz (internet nélkül is működik)
const ICONS = (() => {
  const wrap = (body, w = 64, h = 64) =>
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`);
  const arrow = 'stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"';
  return {
    router: wrap(`<circle cx="32" cy="32" r="29" fill="#0ea5e9" stroke="#7dd3fc" stroke-width="2"/>
      <path ${arrow} d="M14 26h14M24 21l5 5-5 5M50 38H36M40 33l-5 5 5 5M27 14v12M22 19l5-5 5 5M37 50V38M32 45l5 5 5-5"/>`),
    firewall: wrap(`<rect x="4" y="10" width="56" height="44" rx="6" fill="#ef4444" stroke="#fca5a5" stroke-width="2"/>
      <path stroke="#fff" stroke-width="2.4" fill="none" d="M4 25h56M4 39h56M22 10v15M42 10v15M14 25v14M32 25v14M50 25v14M22 39v15M42 39v15"/>`),
    switch: wrap(`<rect x="4" y="16" width="56" height="32" rx="6" fill="#0284c7" stroke="#7dd3fc" stroke-width="2"/>
      <path ${arrow} d="M14 27h28M36 22l6 5-6 5M50 37H22M28 32l-6 5 6 5"/>`),
    l3switch: wrap(`<rect x="6" y="6" width="52" height="52" rx="8" fill="#7c3aed" stroke="#c4b5fd" stroke-width="2"/>
      <path ${arrow} d="M16 32h32M22 26l-6 6 6 6M42 26l6 6-6 6M32 16v32M26 22l6-6 6 6M26 42l6 6 6-6"/>`),
    server: wrap(`<rect x="16" y="4" width="32" height="56" rx="4" fill="#475569" stroke="#cbd5e1" stroke-width="2"/>
      <path stroke="#cbd5e1" stroke-width="2.5" d="M22 16h20M22 24h20M22 32h20"/><circle cx="32" cy="48" r="3" fill="#22c55e"/>`),
    pc: wrap(`<rect x="6" y="8" width="52" height="34" rx="4" fill="#334155" stroke="#94a3b8" stroke-width="2"/>
      <rect x="11" y="13" width="42" height="24" fill="#0ea5e9" opacity=".55"/><path d="M24 50h16M32 42v8" stroke="#94a3b8" stroke-width="3"/>`),
    laptop: wrap(`<rect x="12" y="12" width="40" height="26" rx="3" fill="#334155" stroke="#94a3b8" stroke-width="2"/>
      <rect x="16" y="16" width="32" height="18" fill="#22d3ee" opacity=".5"/><path d="M4 44h56l-4 6H8z" fill="#94a3b8"/>`),
    honeypot: wrap(`<rect x="10" y="4" width="44" height="56" rx="6" fill="#3f0d18" stroke="#f43f5e" stroke-width="2.5"/>
      <path d="M16 30c5-8 27-8 32 0-5 8-27 8-32 0z" fill="none" stroke="#fb7185" stroke-width="3"/><circle cx="32" cy="30" r="5" fill="#fb7185"/>
      <path stroke="#fb7185" stroke-width="2" d="M18 48h28M18 53h20"/>`),
    ap: wrap(`<circle cx="32" cy="40" r="10" fill="#10b981" stroke="#6ee7b7" stroke-width="2"/>
      <path d="M18 26a20 20 0 0 1 28 0M11 19a30 30 0 0 1 42 0" stroke="#6ee7b7" stroke-width="3.5" fill="none" stroke-linecap="round"/>`),
    unknown: wrap(`<circle cx="32" cy="32" r="27" fill="#1e293b" stroke="#64748b" stroke-width="2.5" stroke-dasharray="6 5"/>
      <text x="32" y="43" font-size="30" font-family="Segoe UI,Arial" font-weight="700" fill="#94a3b8" text-anchor="middle">?</text>`),
    phone: wrap(`<rect x="18" y="6" width="28" height="52" rx="6" fill="#334155" stroke="#94a3b8" stroke-width="2"/>
      <rect x="22" y="12" width="20" height="30" rx="2" fill="#0ea5e9"/><circle cx="32" cy="50" r="3" fill="#94a3b8"/>`),
    printer: wrap(`<rect x="8" y="22" width="48" height="24" rx="4" fill="#475569" stroke="#94a3b8" stroke-width="2"/>
      <rect x="18" y="8" width="28" height="16" fill="#e2e8f0"/><rect x="18" y="40" width="28" height="16" fill="#f8fafc"/>`),
    cloud: wrap(`<path d="M18 46h30a10 10 0 0 0 0-20 14 14 0 0 0-27-3 11 11 0 0 0-3 23z" fill="#334155" stroke="#94a3b8" stroke-width="2.5"/>`),
  };
})();
