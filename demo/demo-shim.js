/* DriveCore NetOps – statikus demó.
   A dashboard változatlan kódja fut, de a szerver helyett ez a fájl válaszol: a valódi NetOps-ból rögzített
   válaszokat játssza vissza (data/demo-data.js), a hibaszimulációt (kábel kihúzása, eszköz kikapcsolása)
   pedig itt, a böngészőben számolja. Valódi eszközökhöz a NetOps-ot helyben kell futtatni. */
(() => {
'use strict';
const D = window.DEMO_DATA;
const clone = o => JSON.parse(JSON.stringify(o));
const W = { source: 'plan', inv: null, planVlan: 0, deployed: 0, replay: null, faults: { links: [], off: [] }, eff: { links: [], off: [] },
  monitor: false, log: [], evId: 0, sen: { t0: null, done: false, auto: null, thr: null } };
const now = () => new Date().toLocaleTimeString('hu-HU', { hour12: false });
const LONG = { Gi: 'GigabitEthernet', Fa: 'FastEthernet', Se: 'Serial' };
const ln = p => (p || '').replace(/^(Gi|Fa|Se)(\d)/, (m, a, b) => LONG[a] + b);
const SSH_MSG = 'Ez egy statikus demó rögzített adatokkal: valódi eszközökhöz töltsd le a NetOps-ot, és futtasd helyben (start_windows.bat).';

const planKey = () => 'p' + W.planVlan;
const liveKey = () => W.inv === 'file' ? 'f0' : 'l' + W.deployed;
const curKey = () => (W.source === 'live' && W.inv) ? liveKey() : planKey();
const set = k => D.sets[k];

function emit(level, msg, kind = 'log', extra = {}) { W.log.push({ id: ++W.evId, t: now(), level, msg, ip: '', dev: '', kind, ...extra }); }

/* ---------------------------------------------------------------- hibák alkalmazása a topológiára */
const linkKey = (a, ap, b, bp) => [`${a}|${ln(ap)}`, `${b}|${ln(bp)}`].sort().join('~');
function edgeDown(e, f) {
  if (f.off.includes(e.from) || f.off.includes(e.to)) return true;
  if (e.cable === 'vpn') return false;
  return f.links.includes(linkKey(e.from, e.fp, e.to, e.tp));
}
function applyTopo(topo, f = W.eff) {
  if (!topo || W.inv !== 'lab') return topo;
  topo.edges.forEach(e => { if (edgeDown(e, f)) e.state = 'down'; });
  topo.nodes.forEach(n => { if (f.off.includes(n.id)) { n.status = 'timeout'; n.error = 'nincs válasz (időtúllépés)'; } });
  return topo;
}
function faultFindings() {
  const st = set(liveKey()).state, out = [];
  W.eff.off.forEach(d => out.push({ level: 'error', msg: `${d}: nem elérhető – nincs válasz (időtúllépés)`, device: d }));
  st.topology.edges.forEach(e => { if (edgeDown(e, W.eff)) out.push({ level: 'error', msg: `Kapcsolat nem működik: ${e.from} ${short(e.fp || '?')} ↔ ${e.to} ${short(e.tp || '?')} (protokoll: down)`, device: e.from }); });
  if (W.eff.off.includes('L3-SW1')) out.push({ level: 'ok', msg: 'HSRP 40 (10.20.40.1): aktív átjáró L3-SW2, tartalék: nincs', device: 'L3-SW2' });
  return out;
}
const short = p => (p || '').replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Serial', 'Se');
const labState = () => (W.inv === 'lab') ? { down: W.faults.links.map(k => k.split('~')), off: [...W.faults.off] } : null;

/* ---------------------------------------------------------------- felderítés visszajátszása */
function startReplay(name, then) {
  W.replay = { name, t0: performance.now(), then };
  W.faults = { links: [], off: [] }; W.eff = { links: [], off: [] }; W.monitor = false;
}
function replayFrame() {
  const r = W.replay; if (!r) return null;
  const R = D.replays[r.name];
  const el = (performance.now() - r.t0) / 1000;
  let f = R.frames[0];
  for (const x of R.frames) if (x.t <= el) f = x;
  const last = R.frames[R.frames.length - 1];
  if (el > last.t + 0.2 && !r.finished) { r.finished = true; r.then && r.then(); }
  return { f, R };
}
function discState(since) {
  let st;
  const rf = replayFrame();
  if (rf) {
    const { f, R } = rf;
    st = { ...clone(f), topology: clone(R.topos[f.topo]) };
    delete st.topo; delete st.t;
    const r = W.replay;
    r.ptr = r.ptr || 0;
    while (r.ptr < R.events.length && R.events[r.ptr].id <= f.max_ev) { const e = R.events[r.ptr++]; W.log.push({ ...e, id: ++W.evId, t: now() }); }
  } else if (W.inv) {
    st = clone(set(liveKey()).disc_final);
  } else { st = clone(D.disc0); delete st.events; }
  st.monitor = { on: W.monitor, interval: 5 };
  st.lab = labState();
  st.source = W.source;
  if (st.topology) {
    applyTopo(st.topology);
    if (st.counts) st.counts.down = st.topology.edges.filter(e => e.state === 'down').length;
  }
  delete st.max_ev;
  st.events = W.log.filter(e => e.id > since);
  return st;
}

/* ---------------------------------------------------------------- hibaszimuláció + élő figyelés */
function monitorDetect(kind, a) {
  setTimeout(() => {
    W.eff = clone(W.faults);
    const nodes = set('l' + W.deployed).state.topology.nodes;
    const ip = id => (nodes.find(n => n.id === id) || {}).ip || '';
    if (kind === 'link') {
      const [x, y] = a.key.split('~');
      const down = W.faults.links.includes(a.key);
      [x, y].forEach(s => { const [d, p] = s.split('|'); emit(down ? 'error' : 'ok', `${d} ${p}: ${down ? 'up/up → down/down' : 'down/down → up/up'}`, 'alert', { dev: d, ip: ip(d), port: p }); });
      if ((a.key.includes('DEB-R1') && a.key.includes('L3-SW')) || a.key.includes('L3-SW1|GigabitEthernet1/0/23'))
        emit(down ? 'error' : 'ok', `${x.includes('DEB-R1') ? 'DEB-R1' : 'L3-SW1'}: OSPF-szomszéd ${down ? '2 → 1' : '1 → 2'}`, 'alert');
    } else {
      const off = W.faults.off.includes(a.dev);
      emit(off ? 'error' : 'ok', off ? `${a.dev} (${ip(a.dev)}) nem válaszol: nincs válasz (időtúllépés)` : `${a.dev} (${ip(a.dev)}) újra elérhető`, 'alert', { dev: a.dev });
      if (a.dev === 'L3-SW1') emit('warning', off ? 'HSRP 40 (L3-SW2 Vlan40): Standby → Active – ez az eszköz lett az aktív átjáró' : 'HSRP 40 (L3-SW1 Vlan40): Init → Active (preempt) – az L3-SW1 visszavette az aktív szerepet', 'alert');
      if (a.dev === 'L3-SW2' && off) emit('warning', 'HSRP 40 (L3-SW1 Vlan40): a tartalék átjáró kiesett – nincs redundancia', 'alert');
    }
  }, 1800 + Math.random() * 1500);
}

/* ---------------------------------------------------------------- Sentinel */
function sentinel() {
  let s;
  if (W.sen.t0 !== null) {
    const el = (performance.now() - W.sen.t0) / 1000;
    let f = D.sen_frames[0];
    for (const x of D.sen_frames) if (x.t <= el) f = x;
    s = clone(f.s);
    if (el > D.sen_frames[D.sen_frames.length - 1].t) W.sen.done = true;
  } else s = clone(D.sen0);
  if (W.sen.auto !== null) s.auto = W.sen.auto;
  if (W.sen.thr !== null) s.threshold = W.sen.thr;
  return s;
}

/* ---------------------------------------------------------------- válaszok */
function stateResp() {
  if (W.source === 'live' && W.inv) {
    const s = clone(set(liveKey()).state);
    applyTopo(s.topology);
    s.monitor = W.monitor; s.lab = labState();
    const add = faultFindings().filter(x => x.level === 'error').length;
    s.kpi.down = s.topology.edges.filter(e => e.state === 'down').length;
    s.kpi.validation = { ...s.kpi.validation, error: s.kpi.validation.error + add };
    return s;
  }
  const s = clone(set(planKey()).state);
  s.live_available = !!W.inv;
  return s;
}
function validateResp() {
  const v = clone(set(curKey()).validate);
  if (W.source === 'live' && W.inv === 'lab') {
    const f = faultFindings();
    v.results = f.concat(v.results.filter(r => !(W.eff.links.length || W.eff.off.length) || !/Minden kapcsolat él|Mind a\(z\)/.test(r.msg)));
    v.summary = { ok: v.results.filter(r => r.level === 'ok').length, warning: v.results.filter(r => r.level === 'warning').length, error: v.results.filter(r => r.level === 'error').length };
  }
  return v;
}
function deviceResp(name) {
  const d = clone((set(liveKey()).device || {})[name] || { error: 'nincs ilyen eszköz' });
  if (W.eff.off.includes(name)) { d.status = 'timeout'; d.error = 'nincs válasz (időtúllépés)'; }
  const lv = d.live || {};
  if (lv.ipbrief) {
    for (const [ifc, st] of Object.entries(lv.ipbrief)) {
      const hit = W.eff.links.some(k => k.split('~').includes(`${name}|${ifc}`)) || W.eff.off.includes(name);
      if (hit) { st.status = 'down'; st.protocol = 'down'; }
    }
  }
  if (lv.standby && W.eff.off.includes('L3-SW1') && name === 'L3-SW2') lv.standby.forEach(h => h.state = 'Active');
  return d;
}

const ROUTES = [
  ['GET', /^\/api\/state$/, () => stateResp()],
  ['GET', /^\/api\/configs$/, () => set(curKey()).configs],
  ['GET', /^\/api\/configs\/compare\/(.+)$/, m => (set(liveKey()).compare || {})[decodeURIComponent(m[1])] || {}],
  ['GET', /^\/api\/validate$/, () => validateResp()],
  ['GET', /^\/api\/validate\/demos$/, () => D.demos],
  ['GET', /^\/api\/validate\/demo\/(.+)$/, m => D.demo[m[1]]],
  ['GET', /^\/api\/audit\/sets$/, () => set(W.inv ? liveKey() : planKey()).audit_sets],
  ['GET', /^\/api\/audit\?set=(.*)$/, m => { const k = m[1] === 'elo' && W.inv ? liveKey() : (W.inv ? liveKey() : planKey()); return set(k).audit[m[1]] || set('p0').audit[m[1]]; }],
  ['GET', /^\/api\/discover\/defaults$/, () => ({ ...D.defaults, netmiko: false })],
  ['GET', /^\/api\/discover\/state\?since=(\d+)$/, m => discState(+m[1])],
  ['GET', /^\/api\/discover\/device\/(.+)$/, m => deviceResp(decodeURIComponent(m[1]))],
  ['GET', /^\/api\/discover\/snapshots$/, () => W.inv ? set(liveKey()).snapshots : []],
  ['GET', /^\/api\/discover\/snapshot\/(.+)\/change\/(\d+)$/, m => D.changes[`${m[1]}/${m[2]}`] || {}],
  ['GET', /^\/api\/sentinel$/, () => sentinel()],
  ['POST', /^\/api\/source$/, (m, b) => {
    if (b.source === 'live' && !W.inv) return [409, { error: 'Még nincs felderített hálózat.' }];
    W.source = b.source; return { ok: true, source: W.source };
  }],
  ['POST', /^\/api\/discover\/start$/, (m, b) => {
    if (W.replay && !W.replay.finished) return [400, { error: 'Már fut egy felderítés.' }];
    if (b.mode === 'ssh' || b.append) return [400, { error: SSH_MSG }];
    const name = b.mode === 'sample' ? 'file' : 'lab';
    W.inv = name; W.deployed = 0; W.log = [];
    startReplay(name, () => { W.replay = null; });
    W.source = 'live';
    return { ok: true };
  }],
  ['POST', /^\/api\/discover\/upload$/, () => [400, { error: 'A demóban nincs fájlfeltöltés – próbáld a „Mintaadat” gombot. ' + SSH_MSG }]],
  ['POST', /^\/api\/discover\/stop$/, () => ({ ok: true })],
  ['POST', /^\/api\/discover\/monitor$/, (m, b) => {
    if (b.on && W.inv !== 'lab') return [409, { error: 'Élő figyelés csak SSH-s vagy szimulált labor felderítés után indítható.' }];
    if (b.on !== W.monitor) emit('info', b.on ? 'Élő figyelés bekapcsolva (5 mp-enként)' : 'Élő figyelés kikapcsolva', 'monitor');
    W.monitor = !!b.on; return { ok: true, on: W.monitor };
  }],
  ['POST', /^\/api\/discover\/lab$/, (m, b) => {
    if (W.inv !== 'lab') return [409, { error: 'Csak szimulált labor módban.' }];
    if (b.action === 'link') {
      const key = linkKey(b.a, b.ap, b.b, b.bp), i = W.faults.links.indexOf(key);
      i >= 0 ? W.faults.links.splice(i, 1) : W.faults.links.push(key);
      const down = i < 0;
      emit(down ? 'warning' : 'ok', `[szimuláció] ${b.a} ${ln(b.ap)} ↔ ${b.b} ${ln(b.bp)}: kábel ${down ? 'kihúzva' : 'visszadugva'}`, 'sim');
      if (!W.monitor) { W.monitor = true; emit('info', 'Élő figyelés bekapcsolva (5 mp-enként)', 'monitor'); }
      monitorDetect('link', { key });
    } else {
      const i = W.faults.off.indexOf(b.dev);
      i >= 0 ? W.faults.off.splice(i, 1) : W.faults.off.push(b.dev);
      emit(i < 0 ? 'warning' : 'ok', `[szimuláció] ${b.dev} ${i < 0 ? 'kikapcsolva' : 'bekapcsolva'}`, 'sim');
      if (!W.monitor) { W.monitor = true; emit('info', 'Élő figyelés bekapcsolva (5 mp-enként)', 'monitor'); }
      monitorDetect('power', { dev: b.dev });
    }
    return { ok: true };
  }],
  ['POST', /^\/api\/discover\/snapshot\/.+\/load$/, () => [409, { error: 'A demóban a régebbi pillanatképek nem tölthetők be – a változáslistájuk viszont megnyitható.' }]],
  ['POST', /^\/api\/discover\/adopt$/, () => D.adopt],
  ['POST', /^\/api\/plan\/vlan$/, (m, b) => sameForm(b) ? D.plan_vlan : [400, { error: 'A demóban a tervező az előre kitöltött javaslattal próbálható ki (VLAN 70, Marketing, Fa0/9). ' + SSH_MSG }]],
  ['POST', /^\/api\/plan\/apply$/, (m, b) => {
    if (!sameForm(b)) return [400, { error: 'A demóban csak az előre kitöltött javaslat alkalmazható.' }];
    W.planVlan = 1; return { ok: true, delta: D.plan_vlan.delta };
  }],
  ['POST', /^\/api\/deploy$/, (m, b) => {
    if (W.inv !== 'lab') return [409, { error: 'Telepíteni csak SSH-s vagy szimulált labor felderítés után lehet (a Felderítés fülön).' }];
    if (!sameForm(b)) return [400, { error: 'A demóban csak az előre kitöltött javaslat telepíthető.' }];
    if (W.deployed) return [409, { error: 'A VLAN 70 már telepítve van.' }];
    startReplay('deploy', () => { W.replay = null; W.deployed = 1; W.planVlan = 1; });
    return { ok: true, devices: D.deploy_resp.devices };
  }],
  ['POST', /^\/api\/plan\/remove_vlan$/, () => [400, { error: 'A demóban VLAN nem törölhető. ' + SSH_MSG }]],
  ['POST', /^\/api\/reset$/, () => { W.planVlan = W.deployed; return { ok: true }; }],
  ['POST', /^\/api\/save$/, () => [400, { error: 'A demó nem ír fájlba – helyben futtatva ez a gomb menti a halozat.yaml-t.' }]],
  ['POST', /^\/api\/audit\/upload$/, () => [400, { error: 'A demóban nincs fájlfeltöltés. ' + SSH_MSG }]],
  ['POST', /^\/api\/sentinel\/simulate$/, () => { W.sen.t0 = performance.now(); W.sen.done = false; return { ok: true }; }],
  ['POST', /^\/api\/sentinel\/reset$/, () => { W.sen.t0 = null; W.sen.done = false; return { ok: true }; }],
  ['POST', /^\/api\/sentinel\/settings$/, (m, b) => { if ('auto' in b) W.sen.auto = !!b.auto; if ('threshold' in b) W.sen.thr = +b.threshold; return { ok: true }; }],
  ['POST', /^\/api\/sentinel\/(block|unblock)$/, () => [400, { error: 'A demóban a tiltólista nem módosítható – a támadót az automatikus válasz már kitiltotta.' }]],
];
function sameForm(b) {
  const f = D.form;
  return ['site', 'id', 'name', 'net4', 'port', 'endpoint'].every(k => String(b[k] ?? '').trim().toUpperCase() === String(f[k] ?? '').trim().toUpperCase());
}

const realFetch = window.fetch.bind(window);
window.fetch = async (url, opt = {}) => {
  const u = typeof url === 'string' ? url : url.url;
  if (!u.startsWith('/api/')) return realFetch(url, opt);
  const method = (opt.method || 'GET').toUpperCase();
  let body = {};
  try { body = opt.body && typeof opt.body === 'string' ? JSON.parse(opt.body) : {}; } catch { body = {}; }
  for (const [m, re, fn] of ROUTES) {
    const mm = m === method && u.match(re);
    if (mm) {
      let r = fn(mm, body), status = 200;
      if (Array.isArray(r) && r.length === 2 && typeof r[0] === 'number') [status, r] = r;
      await new Promise(res => setTimeout(res, 25 + Math.random() * 60));
      return new Response(JSON.stringify(r ?? {}), { status, headers: { 'Content-Type': 'application/json' } });
    }
  }
  return new Response(JSON.stringify({ error: 'A demóban ez a funkció nem érhető el.' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
};

// kis jelzés, hogy ez rögzített adatokkal futó demó
addEventListener('DOMContentLoaded', () => {
  const b = document.createElement('div');
  b.className = 'demo-ribbon';
  b.innerHTML = 'Demó · rögzített adatok, valódi eszközök nélkül';
  b.title = SSH_MSG;
  document.body.appendChild(b);
});
})();
