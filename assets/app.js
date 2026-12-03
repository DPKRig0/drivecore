/* DriveCore Sentinel – projektoldal. Nincs külső függőség. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SVGNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent && parent.appendChild(e); return e; };

// A GitHub-repó linkje: írd át a sajátodra (vagy hagyd, és a lábléc linkje a repó főoldalára mutat, ha GitHub Pages-en fut)
const REPO_URL = '';
(() => {
  const a = $('#repo-link');
  let url = REPO_URL;
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  if (!url && m) url = `https://github.com/${m[1]}/${location.pathname.split('/')[1] || m[1] + '.github.io'}`;
  if (url) a.href = url; else a.remove();
})();

/* ================================================================ térkép */
// Magyarország vázlatos körvonala (hosszúság, szélesség)
const HU = [[17.16,48.01],[17.45,47.88],[17.75,47.76],[18.05,47.76],[18.45,47.76],[18.75,47.82],[18.9,47.86],[18.85,48.05],[19.1,48.08],[19.45,48.1],[19.65,48.23],[19.95,48.15],[20.15,48.25],[20.35,48.3],[20.55,48.55],[20.85,48.58],[21.2,48.52],[21.45,48.57],[21.72,48.4],[22.1,48.38],[22.35,48.22],[22.9,47.95],[22.45,47.78],[22.15,47.55],[21.98,47.3],[21.75,47.0],[21.45,46.66],[21.25,46.4],[20.75,46.15],[20.25,46.12],[19.9,46.17],[19.55,46.17],[19.1,46.03],[18.8,45.9],[18.45,45.75],[17.9,45.8],[17.6,45.95],[17.3,46.15],[17.0,46.4],[16.6,46.47],[16.35,46.65],[16.11,46.86],[16.35,46.99],[16.48,47.15],[16.65,47.45],[16.45,47.55],[16.65,47.62],[16.45,47.7],[16.75,47.69],[16.95,47.74],[17.08,47.87]];
const P = ([lon, lat]) => [(lon - 15.95) * 160 * 0.68, (48.75 - lat) * 160];
const SITES = {
  gy: { ll: [17.63, 47.68], name: 'Győr', sub: '10.30.0.0/16', lx: -26, ly: 34, a: 'end' },
  bp: { ll: [19.04, 47.5], name: 'Budapest', sub: '10.10.0.0/16', lx: 26, ly: 14, a: 'start' },
  deb: { ll: [21.63, 47.53], name: 'Debrecen', sub: '10.20.0.0/16', lx: 26, ly: 30, a: 'start' },
  isp: { ll: [20.1, 46.62], name: 'Szolgáltató', sub: '172.16.0.0/24', isp: true, lx: 0, ly: 46, a: 'middle' },
};
const LINKS = [
  { a: 'gy', b: 'isp', k: 'wan' }, { a: 'deb', b: 'isp', k: 'wan' }, { a: 'bp', b: 'isp', k: 'eth' },
  { a: 'bp', b: 'gy', k: 'vpn', bend: -120 }, { a: 'bp', b: 'deb', k: 'vpn', bend: -150 },
];
function drawMap() {
  const svg = $('#hu');
  $('#hu-shape').setAttribute('d', 'M' + HU.map(p => P(p).map(n => n.toFixed(1)).join(' ')).join('L') + 'Z');
  const lg = $('#links'), sg = $('#sites');
  const xy = k => P(SITES[k].ll);
  LINKS.forEach(l => {
    const [x1, y1] = xy(l.a), [x2, y2] = xy(l.b);
    let d = `M${x1} ${y1}L${x2} ${y2}`;
    if (l.bend) { const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + l.bend; d = `M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}`; }
    l.path = el('path', { d, class: 'lnk ' + l.k }, lg);
  });
  Object.entries(SITES).forEach(([k, s]) => {
    const [x, y] = xy(k);
    const g = el('g', { class: 'site-g', tabindex: 0, role: 'button', 'aria-label': `${s.name} – részletek` }, sg);
    if (s.isp) {
      el('rect', { x: x - 16, y: y - 16, width: 32, height: 32, rx: 4, class: 'isp-box' }, g);
      el('circle', { cx: x, cy: y, r: 5, class: 'site-dot' }, g);
    } else {
      el('circle', { cx: x, cy: y, r: 17, class: 'site-ring' }, g);
      el('circle', { cx: x, cy: y, r: 8, class: 'site-dot' }, g);
    }
    el('text', { x: x + s.lx, y: y + s.ly - 18, class: 'site-name', 'text-anchor': s.a }, g).textContent = s.name;
    el('text', { x: x + s.lx, y: y + s.ly, class: 'site-sub', 'text-anchor': s.a }, g).textContent = s.sub;
    const go = () => { selectSite(k); $('#telephelyek').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); };
    g.addEventListener('click', go);
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  if (RM) return;
  // csomagok: a VPN-csomagok a WAN-on és a szolgáltatón át haladnak valójában, itt az alagút logikai útját mutatjuk
  const pg = $('#packets');
  const flows = LINKS.map((l, i) => ({ l, len: l.path.getTotalLength(), dots: [0, 0.5].map(o => ({ o: o + i * 0.17, e: el('circle', { r: l.k === 'vpn' ? 5 : 4, class: 'pk ' + l.k }, pg), dir: (i % 2 ? 1 : -1) })) }));
  const t0 = performance.now();
  (function frame(now) {
    const t = (now - t0) / 1000;
    flows.forEach(f => f.dots.forEach((d, j) => {
      let u = (t * (f.l.k === 'vpn' ? 0.16 : 0.22) + d.o) % 1;
      if (j % 2) u = 1 - u;
      const p = f.l.path.getPointAtLength(u * f.len);
      d.e.setAttribute('cx', p.x); d.e.setAttribute('cy', p.y);
    }));
    requestAnimationFrame(frame);
  })(t0);
}

/* ================================================================ telephelyek */
const SITE_DATA = {
  bp: {
    c: 'var(--vpn)',
    intro: 'A központban dolgozik a vezetés, a HR és pénzügy, az IT, itt vannak a cég szerverei, és ide érkeznek a vendégek is. Minden csoport saját VLAN-t kapott, a forgalmukat a router listái és a tűzfal szabályozzák.',
    addr: [['IPv4', '10.10.0.0/16'], ['IPv6', '2001:DB8:1000:1000::/56']],
    devices: [['BP-R1', 'Cisco 2911 – inter-VLAN routing (router-on-a-stick), DHCP, ACL-ek'], ['BP-SW1', 'Cisco 2960 – hozzáférési switch, 7 VLAN'], ['ASA1', 'Cisco ASA 5506-X – tűzfal, címfordítás, VPN-végpont']],
    vlans: [[10, 'Menedzsment, ügyvezetés', '10.10.10.0/24'], [20, 'HR és pénzügy', '10.10.20.0/24'], [30, 'IT-adminisztráció', '10.10.30.0/24'], [40, 'Szerverek, köztük a BP-WEB', '10.10.40.0/24'], [50, 'Vendég – csak internet', '10.10.50.0/24'], [60, 'IoT és teszt', '10.10.60.0/24'], [90, 'Karantén, Sentinel honeypot', '10.10.90.0/24']],
    feature: ['Kívülről csak a weboldal látszik', 'A BP-WEB szerver a 172.16.0.13 nyilvános címen érhető el statikus NAT-tal; az ASA kívülről csak a HTTP-t és a pinget engedi be hozzá.'],
  },
  deb: {
    c: 'var(--lan)',
    intro: 'A szerverpark nem állhat le egy eszköz miatt. Két L3 switch adja az átjárót: ha az aktív kiesik, a másik másodpercek alatt átveszi a szerepét, a szerverek ebből egyetlen elveszett csomagot érzékelnek.',
    addr: [['IPv4', '10.20.0.0/16'], ['IPv6', '2001:DB8:1000:2000::/56']],
    devices: [['DEB-R1', 'Cisco 2911 – WAN, OSPF, PAT, VPN-végpont'], ['L3-SW1', 'Cisco 3650 – aktív HSRP-átjáró, STP root bridge'], ['L3-SW2', 'Cisco 3650 – tartalék HSRP-átjáró'], ['L2-SW1', 'Cisco 2960 – a szerverek switche, két uplinkkel']],
    vlans: [[40, 'Szerverek: Windows (DNS, később AD) és Linux', '10.20.40.0/24'], [99, 'Natív VLAN, nem használt', '–']],
    feature: ['Redundancia két rétegben', 'Harmadik réteg: HSRPv2 IPv4-re és IPv6-ra, OSPF két egyenrangú úttal, lebegő statikus útvonalak. Második réteg: háromszög topológia Rapid-PVST+-szal, tudatosan választott root bridge-dzsel.'],
  },
  gy: {
    c: 'var(--wan)',
    intro: 'A logisztikai munkatársak laptoppal és vonalkódolvasó táblagéppel, Wi-Fi-n dolgoznak. A GY-R1 egyszerre átjáró, DHCP-kiszolgáló, címfordító és VPN-végpont Budapest felé.',
    addr: [['IPv4', '10.30.0.0/16'], ['IPv6', '2001:DB8:1000:3000::/56']],
    devices: [['GY-R1', 'Cisco 1941 – DHCP, PAT, VPN, soros WAN PPP-vel'], ['GY-SW1', 'Cisco 2960 – hozzáférési switch'], ['GY-AP1', 'Hozzáférési pont – WPA2-PSK']],
    vlans: [[80, 'Logisztika – vezeték nélküli kliensek', '10.30.80.0/24']],
    feature: ['WAN, Wi-Fi és VPN egy helyen', 'A soros vonal PPP-vel, kétirányú CHAP-hitelesítéssel épül fel; a Budapest felé menő forgalmat a router nem fordítja le, hanem IPsec-alagútba csomagolja.'],
  },
  isp: {
    c: 'var(--ink2)',
    intro: 'A szolgáltatót egy router modellezi: hozzá csatlakozik mindhárom telephely és a szimulált internet. A vidéki belső hálózatokat nem ismeri – azok csak a VPN-en át érhetők el.',
    addr: [['IPv4', '172.16.0.0/24'], ['IPv6', '2001:DB8:1000:FFF0::/60']],
    devices: [['ISP-R1', 'Cisco 2911 – két soros WAN (PPP + CHAP) és Ethernet a tűzfal felé'], ['INTERNET-SRV', 'Szimulált internet: DNS (8.8.8.8) és weboldal']],
    vlans: [],
    links: [['Serial0/3/1', 'DEB-R1', '172.16.0.0/30, PPP + CHAP'], ['Serial0/3/0', 'GY-R1', '172.16.0.4/30, PPP + CHAP'], ['Gi0/2', 'ASA1', '172.16.0.8/29, Ethernet'], ['Gi0/0', 'INTERNET-SRV', '8.8.8.0/24']],
    feature: ['Miért CHAP?', 'HDLC-vel bárki felépíthetné a kapcsolatot, akit a vonalra kötnek. CHAP-pal a két router egy kihívás–válasz cserével igazolja, hogy ismeri a közös titkot, a jelszó maga nem halad át a vonalon.'],
  },
};
function selectSite(k) {
  $$('.sites button').forEach(b => { const on = b.dataset.site === k; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; b.style.setProperty('--c', SITE_DATA[b.dataset.site].c); });
  const d = SITE_DATA[k], p = $('#site-panel');
  p.style.setProperty('--c', d.c);
  const table = d.vlans.length
    ? `<table class="vlans"><thead><tr><th scope="col">VLAN</th><th scope="col">Kinek</th><th scope="col">Alhálózat</th></tr></thead><tbody>${d.vlans.map(v => `<tr><td>${v[0]}</td><td>${v[1]}</td><td><code>${v[2]}</code></td></tr>`).join('')}</tbody></table>`
    : `<table class="vlans"><thead><tr><th scope="col">Port</th><th scope="col">Túloldal</th><th scope="col">Hálózat</th></tr></thead><tbody>${d.links.map(v => `<tr><td style="font-size:15px;width:auto">${v[0]}</td><td>${v[1]}</td><td><code>${v[2]}</code></td></tr>`).join('')}</tbody></table>`;
  p.innerHTML = `<div class="intro"><p>${d.intro}</p>
      <p class="addr">${d.addr.map(a => `${a[0]}: <code>${a[1]}</code>`).join('<br>')}</p>
      <ul class="devlist">${d.devices.map(x => `<li><b>${x[0]}</b><span>${x[1]}</span></li>`).join('')}</ul></div>
    <div>${table}<div class="feature"><h3>${d.feature[0]}</h3><p>${d.feature[1]}</p></div></div>`;
}
$$('.sites button').forEach(b => {
  b.addEventListener('click', () => selectSite(b.dataset.site));
  b.addEventListener('keydown', e => {
    const all = $$('.sites button'), i = all.indexOf(b);
    const j = e.key === 'ArrowRight' ? (i + 1) % all.length : e.key === 'ArrowLeft' ? (i - 1 + all.length) % all.length : -1;
    if (j >= 0) { all[j].focus(); selectSite(all[j].dataset.site); }
  });
});

/* ================================================================ egy csomag útja */
const SCEN = [
  {
    title: 'Győri laptop a budapesti weboldalon', sub: 'VPN-en, titkosítva', c: 'var(--vpn)', ok: 'Kézbesítve – oda-vissza titkosítva',
    nodes: [['lap', 'Laptop', '10.30.80.x'], ['ap', 'GY-AP1', 'Wi-Fi'], ['gyr', 'GY-R1', '10.30.80.1'], ['isp', 'ISP-R1', '172.16.0.5'], ['asa', 'ASA1', '172.16.0.9'], ['bpr', 'BP-R1', '10.10.254.1'], ['web', 'BP-WEB', '10.10.40.20']],
    steps: [
      ['lap', 'A laptop WPA2-vel csatlakozik, a <b>GY-R1 DHCP-jétől</b> kapott címmel és átjáróval elküldi a kérést a <code>10.10.40.20</code>-ra.'],
      ['ap', 'A hozzáférési pont a <b>VLAN 80</b>-ba teszi a keretet, a GY-SW1 trunkön viszi tovább a routerig.'],
      ['gyr', 'A GY-R1 <b>nem fordítja le</b> a címet (a NAT-GY lista kivételt tesz a 10.10.0.0/16 felé), viszont a crypto ACL-re illeszkedik: <b>IPsec ESP</b>, AES + SHA, külső címek <code>172.16.0.6 → 172.16.0.9</code>.'],
      ['isp', 'A titkosított csomag a <b>PPP + CHAP</b>-pal hitelesített soros vonalon jut a szolgáltatóhoz. Az ISP-R1 csak a külső címeket látja, a tartalmat nem.'],
      ['asa', 'Az ASA a <b>crypto map 20</b> alapján visszafejti, az OUTSIDE-IN lista átengedi a szerver-VLAN felé.'],
      ['bpr', 'A BP-R1 a <code>Gi0/1.40</code> alinterfészen, a VLAN 40-ben kézbesíti.'],
      ['web', 'A BP-WEB válaszol; a válasz ugyanezen az úton, az alagútban titkosítva megy vissza Győrbe.'],
    ],
  },
  {
    title: 'Vendég a szerverek felé', sub: 'a router megállítja', c: 'var(--ink2)', deny: 'bpr', no: 'Tiltva – a vendég csak az internetet éri el',
    nodes: [['gst', 'Vendég PC', '10.10.50.x'], ['sw', 'BP-SW1', 'VLAN 50'], ['bpr', 'BP-R1', '10.10.50.1'], ['web', 'BP-WEB', '10.10.40.20']],
    steps: [
      ['gst', 'A vendég gép DHCP-vel a <b>VLAN 50</b>-ből kap címet, DNS-nek a nyilvános <code>8.8.8.8</code>-at – a belső tartomány neveit nem is látja.'],
      ['sw', 'A BP-SW1 a VLAN 50 címkéjével küldi tovább a trunkön a router felé.'],
      ['bpr', 'A BP-R1 <code>Gi0/1.50</code> bejövő listája a belső <code>10.0.0.0/8</code> tartomány felé <b>tilt</b>. A router „Destination host unreachable” üzenettel válaszol.'],
      ['bpr', 'Az internet felé ugyanez a lista enged: a csomag az ASA-n dinamikus PAT-tal, a tűzfal külső címével megy ki.'],
    ],
  },
  {
    title: 'Internetről: www.drivecore.hu', sub: 'statikus NAT a tűzfalon', c: 'var(--lan)', ok: 'Kézbesítve – csak HTTP és ping jut be',
    nodes: [['cli', 'Kliens', 'internet'], ['dns', 'INTERNET-SRV', '8.8.8.8'], ['isp', 'ISP-R1', '172.16.0.10'], ['asa', 'ASA1', '172.16.0.13'], ['bpr', 'BP-R1', '10.10.254.1'], ['web', 'BP-WEB', '10.10.40.20']],
    steps: [
      ['cli', 'A kliens a <code>www.drivecore.hu</code> nevet kérdezi meg a DNS-től.'],
      ['dns', 'A szimulált internet DNS-e a <b>nyilvános</b> címmel válaszol: <code>172.16.0.13</code>.'],
      ['isp', 'A szolgáltató egy <code>/32</code>-es útvonallal a tűzfalhoz irányítja ezt a címet.'],
      ['asa', 'Az ASA <b>statikus NAT</b>-tal <code>10.10.40.20</code>-ra fordítja. Az OUTSIDE-IN lista kívülről csak a HTTP-t és a pinget engedi ehhez a géphez.'],
      ['bpr', 'A BP-R1 a szerver-VLAN-ba továbbítja.'],
      ['web', 'A válasz visszafelé az ASA-n újra a nyilvános címre fordul – kívülről a belső cím sosem látszik.'],
    ],
  },
  {
    title: 'Debrecen: kiesik az átjáró', sub: 'HSRP-átállás', c: 'var(--wan)', deny: 'l31', ok: 'Átállt – egyetlen csomag veszett el',
    nodes: [['srv', 'Windows Szerver', '10.20.40.10'], ['l2', 'L2-SW1', 'VLAN 40'], ['l31', 'L3-SW1', 'aktív'], ['l32', 'L3-SW2', 'tartalék', 1], ['deb', 'DEB-R1', '10.20.0.x']],
    edges: [['srv', 'l2'], ['l2', 'l31'], ['l2', 'l32'], ['l31', 'deb'], ['l32', 'deb']],
    paths: { normal: ['srv', 'l2', 'l31', 'deb'], fail: ['srv', 'l2', 'l32', 'deb'] },
    steps: [
      ['l31', 'A szerver átjárója a <b>virtuális</b> <code>10.20.40.1</code>. Ezt a HSRP-csoport aktív tagja, az L3-SW1 birtokolja (magasabb prioritás, preempt).'],
      ['deb', 'Normál üzemben a forgalom az L3-SW1-en át, OSPF-fel megy a DEB-R1 felé.'],
      ['l31', 'Az L3-SW1 kiesik. A tartalék L3-SW2 nem kapja tovább a HSRP-hello üzeneteket.', 'fail'],
      ['l32', 'Az L3-SW2 <b>aktív</b> lesz, átveszi a virtuális IP- és MAC-címet. A szervernek semmit sem kell átállítania.'],
      ['deb', 'A forgalom az L3-SW2-n át folyik tovább. A folyamatos pingből egyetlen csomag veszett el.'],
    ],
  },
];
let SC = 0, ST = 0, pk = null, anim = null;
function buildScenarioTabs() {
  const box = $('.scenarios');
  box.innerHTML = SCEN.map((s, i) => `<button role="tab" aria-selected="${i === 0}" data-i="${i}">${s.title}<small>${s.sub}</small></button>`).join('');
  $$('button', box).forEach(b => b.addEventListener('click', () => { SC = +b.dataset.i; ST = 0; $$('button', box).forEach(x => x.setAttribute('aria-selected', x === b)); renderTrace(true); }));
}
function layout(s) {
  const main = s.nodes.filter(n => !n[3]);
  const gap = 1000 / main.length;
  const pos = {};
  main.forEach((n, i) => pos[n[0]] = [gap * (i + 0.5), s.nodes.some(m => m[3]) ? 52 : 75]);
  s.nodes.filter(n => n[3]).forEach(n => {
    const i = s.nodes.indexOf(n);
    const prev = pos[s.nodes[i - 1][0]];
    pos[n[0]] = [prev[0], 118];
  });
  return pos;
}
function visited(s, upto) {
  const seen = [];
  for (let i = 0; i <= upto; i++) { const id = s.steps[i][0]; if (!seen.includes(id)) seen.push(id); }
  return seen;
}
function renderTrace(reset) {
  const s = SCEN[SC], svg = $('#hops');
  $('.trace').style.setProperty('--c', s.c);
  const pos = layout(s);
  const vis = visited(s, ST);
  const failed = s.steps.slice(0, ST + 1).some(x => x[2] === 'fail') ? s.deny : (s.deny && !s.ok && ST >= 2 ? s.deny : null);
  svg.innerHTML = '';
  const edges = s.edges || s.nodes.slice(1).map((n, i) => [s.nodes[i][0], n[0]]);
  // útvonal a mostani lépésig (a kiesett eszköz után a kerülőút számít)
  const route = [];
  for (let i = 0; i <= ST; i++) { const id = s.steps[i][0]; if (route[route.length - 1] !== id) route.push(id); }
  const doneE = new Set();
  let order;
  if (s.paths) {
    const p = failed ? s.paths.fail : s.paths.normal;
    order = failed && s.steps[ST][0] === s.deny ? [] : p.slice(0, p.indexOf(s.steps[ST][0]) + 1);
  } else order = s.nodes.map(n => n[0]).slice(0, s.nodes.findIndex(n => n[0] === s.steps[ST][0]) + 1);
  for (let i = 1; i < order.length; i++) doneE.add(order[i - 1] + '>' + order[i]);
  edges.forEach(([a, b]) => {
    const [x1, y1] = pos[a], [x2, y2] = pos[b];
    const done = doneE.has(a + '>' + b) || doneE.has(b + '>' + a);
    el('line', { x1, y1, x2, y2, class: 'hop-line' + (done && !(failed && (a === failed || b === failed)) ? ' done' : ''), style: `--c:${s.c}` }, svg);
  });
  s.nodes.forEach(([id, label, ip]) => {
    const [x, y] = pos[id];
    const cur = s.steps[ST][0] === id;
    const g = el('g', { class: 'hop-node' + (cur ? ' on' : '') + (vis.includes(id) && !cur ? ' past' : '') + (failed === id ? ' deny' : '') }, svg);
    const w = Math.max(88, label.length * 8.6 + 20);
    el('rect', { x: x - w / 2, y: y - 22, width: w, height: 44, rx: 5 }, g);
    el('text', { x, y: y - 2 }, g).textContent = label;
    el('text', { x, y: y + 14, class: 'ip' }, g).textContent = ip;
    if (failed === id) { el('line', { x1: x - 12, y1: y - 34, x2: x + 12, y2: y - 54, class: 'hop-x' }, g); el('line', { x1: x - 12, y1: y - 54, x2: x + 12, y2: y - 34, class: 'hop-x' }, g); }
  });
  // csomag
  const target = pos[s.steps[ST][0]];
  const from = reset || !pk ? target : pk.to;
  const dot = el('circle', { r: 8, class: 'hop-pk', style: `--c:${s.c}`, cx: from[0], cy: from[1] - 30 }, svg);
  pk = { to: target };
  cancelAnimationFrame(anim);
  if (!RM && from !== target) {
    const t0 = performance.now();
    (function f(now) {
      const k = Math.min(1, (now - t0) / 550), e = 1 - Math.pow(1 - k, 3);
      dot.setAttribute('cx', from[0] + (target[0] - from[0]) * e);
      dot.setAttribute('cy', from[1] - 30 + (target[1] - from[1]) * e - Math.sin(e * Math.PI) * 16);
      if (k < 1) anim = requestAnimationFrame(f);
    })(t0);
  } else { dot.setAttribute('cx', target[0]); dot.setAttribute('cy', target[1] - 30); }
  // lépések
  $('#steps').innerHTML = s.steps.map((x, i) => `<li class="${i === ST ? 'on' : i < ST ? 'past' : ''}" style="--c:${s.c}"><div>${x[1]}</div></li>`).join('');
  $('#prev').disabled = ST === 0;
  const last = ST === s.steps.length - 1;
  $('#next').textContent = last ? 'Újra az elejéről' : 'Következő lépés';
  const v = $('#verdict');
  v.className = 'verdict ' + (last ? (s.no ? 'deny' : 'ok') : '');
  v.textContent = last ? (s.no || s.ok) : `${ST + 1}. lépés / ${s.steps.length}`;
}
$('#next').addEventListener('click', () => { const n = SCEN[SC].steps.length; const reset = ST === n - 1; ST = reset ? 0 : ST + 1; renderTrace(reset); });
$('#prev').addEventListener('click', () => { if (ST > 0) { ST--; renderTrace(false); } });

/* ================================================================ demó keret: a 1600×1000-es vezérlőpult a keret szélességére méretezve */
(() => {
  const view = $('.frame-view'); if (!view) return;
  const fit = () => view.style.setProperty('--s', view.clientWidth / 1600);
  new ResizeObserver(fit).observe(view); fit();
})();

/* ================================================================ követelmények */
const REQS = [
  ['Legalább három telephely', 'Budapest, Debrecen, Győr, közös szolgáltatói hálózattal', 1],
  ['Több VLAN egy telephelyen', 'Budapesten 7 VLAN, router-on-a-stick inter-VLAN routing', 1],
  ['Második rétegbeli redundancia', 'Debrecen: háromszög topológia, Rapid-PVST+, választott root bridge', 1],
  ['Harmadik rétegbeli redundancia', 'HSRPv2 IPv4-re és IPv6-ra, OSPF két egyenrangú úttal, lebegő statikus útvonalak', 1],
  ['IPv4 és IPv6', 'Dual-stack minden telephelyen és a WAN-on', 1],
  ['Vezeték nélküli hálózat', 'Győr: GY-AP1, WPA2, DHCP-vel címet kapó kliensek', 1],
  ['Statikus és dinamikus forgalomirányítás', 'Statikus és lebegő statikus útvonalak, OSPF', 1],
  ['Statikus és dinamikus címfordítás', 'ASA: statikus NAT (BP-WEB) és PAT; a vidéki routereken PAT', 1],
  ['WAN-összeköttetés', 'Soros vonalak PPP-vel és CHAP-hitelesítéssel, Ethernet a tűzfal felé', 1],
  ['VPN', 'Két site-to-site IPsec-alagút Budapestről Debrecenbe és Győrbe', 1],
  ['ACL a forgalomirányítón', 'Kiterjesztett, standard és IPv6 listák, vty-védelem', 1],
  ['Hardveres tűzfal', 'Cisco ASA 5506-X: zónák, szabálylisták, NAT, ICMP-inspection, VPN', 1],
  ['Programozott hálózatkonfiguráció', 'NetOps: configgenerálás, validálás, audit, felderítés SSH-n, telepítés', 1],
  ['Linux és Windows kiszolgáló', 'DNS és HTTP kész; AD, fájlmegosztás, mentés virtuális gépeken', 0],
];
$('#reqs').innerHTML = REQS.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td><span class="st ${r[2] ? '' : 'wip'}">${r[2] ? 'Kész' : 'Folyamatban'}</span></td></tr>`).join('');

/* ================================================================ képnagyító */
$$('.shot img').forEach(img => img.addEventListener('click', () => {
  const box = document.createElement('div');
  box.className = 'lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', img.alt); box.tabIndex = -1;
  box.innerHTML = `<img src="${img.src}" alt="${img.alt}">`;
  const close = () => { box.remove(); img.focus(); };
  box.addEventListener('click', close);
  box.addEventListener('keydown', e => e.key === 'Escape' && close());
  document.body.appendChild(box); box.focus();
}));
$$('.shot img').forEach(img => { img.tabIndex = 0; img.addEventListener('keydown', e => (e.key === 'Enter') && img.click()); });

drawMap();
selectSite('bp');
buildScenarioTabs();
renderTrace(true);
})();
