// DriveCore NetOps – kliensoldal
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const api = async (url, opt = {}) => {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opt });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && !j.validation) throw new Error(j.error || r.statusText);
  return j;
};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const toast = (msg, err = false) => {
  const t = document.createElement('div'); t.className = 'tmsg' + (err ? ' err' : ''); t.textContent = msg;
  $('#toast').appendChild(t); setTimeout(() => t.remove(), 4200);
};

let ST = null, NET = null, NODES = null, EDGES = null, PLAN = null, CONFIGS = {}, CUR_CFG = null, DISC = null;

// ------------------------------------------------------------------ fejléc, fülek
setInterval(() => $('#clock').textContent = new Date().toLocaleTimeString('hu-HU'), 1000);
$$('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
function showTab(t) {
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  $$('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + t));
  if (t === 'cfg') loadConfigs();
  if (t === 'val') loadValidation();
  if (t === 'aud') loadAuditSets();
  if (t === 'topo' && NET) setTimeout(() => { NET.redraw(); if (MAIN.needFit) { MAIN.needFit = false; NET.fit({ animation: { duration: 500 } }); } }, 60);
  if (t === 'sen' && SEN) renderSentinel();
  if (t === 'disc') { loadSnapshots(); if (DISC) setTimeout(() => DISC.net.redraw(), 50); }
}
const MODE_TXT = { ssh: 'élő SSH', lab: 'szimulált labor', file: 'config-fájlok', snapshot: 'pillanatkép' };
$$('.srcsw button').forEach(b => b.onclick = async () => {
  try { await api('/api/source', { method: 'POST', body: JSON.stringify({ source: b.dataset.src }) }); await loadState(); refreshActiveTab(); }
  catch (e) { toast(e.message, true); }
});
function refreshActiveTab() {
  const t = ($('.tabs button.active') || {}).dataset?.tab;
  if (t === 'cfg') loadConfigs(); if (t === 'val') loadValidation(); if (t === 'aud') loadAuditSets();
}
let LS_BUSY = false;
async function loadState() {
  if (LS_BUSY) return; LS_BUSY = true;
  try { ST = await api('/api/state'); } finally { LS_BUSY = false; }
  const k = ST.kpi, v = k.validation, live = ST.source === 'live';
  $$('.srcsw button').forEach(b => b.classList.toggle('active', b.dataset.src === ST.source));
  $('.srcsw button[data-src=live]').disabled = !live && !ST.live_available;
  document.body.classList.toggle('live', live);
  const okPlan = v.error === 0;
  $('#planStatus').className = 'pill ' + (okPlan ? 'ok' : 'err');
  $('#planStatus').textContent = live ? (okPlan ? '✓ A hálózat rendben' : `✗ ${v.error} hiba a hálózatban`) : (okPlan ? '✓ A terv érvényes' : `✗ ${v.error} hiba a tervben`);
  $('#kpis').innerHTML = (live ? [
    ['Felderített eszközök', k.devices, `${MODE_TXT[k.mode] || k.mode}${k.time ? ' · ' + k.time.slice(11) : ''}${k.ghosts ? ` · +${k.ghosts} ismeretlen` : ''}`],
    ['Végpontok', k.endpoints, k.mode === 'file' ? 'portleírások alapján' : 'MAC- és ARP-tábla alapján'],
    ['Élő interfészek', k.mode === 'file' ? '–' : k.up_ifaces, k.mode === 'file' ? 'fájlból nem látszik' : 'up/up állapotban'],
    ['Kapcsolatok', k.links, k.down ? `${k.down} nem működik!` : `${k.vpn} IPsec VPN-alagút`, k.down ? 'err' : ''],
    ['Ellenőrzés', `${v.ok}/${v.ok + v.warning + v.error}`, v.error ? `${v.error} hiba · ${v.warning} figyelmeztetés` : `${v.warning} figyelmeztetés`, v.error ? 'err' : 'ok'],
    ['Audit (élő)', k.audit_live + '%', 'a futó konfigurációk alapján', k.audit_live >= 85 ? 'ok' : 'err'],
  ] : [
    ['Hálózati eszközök', k.devices, '3 telephely + szolgáltató'],
    ['Végpontok', k.endpoints, 'switchportra kötve'],
    ['VLAN-ok', k.vlans, 'IPv4 + IPv6 dual-stack'],
    ['Kapcsolatok', k.links, `${k.vpn} IPsec VPN-alagút`],
    ['Validálás', `${v.ok}/${v.ok + v.warning + v.error}`, v.error ? `${v.error} hiba` : 'minden ellenőrzés rendben', v.error ? 'err' : 'ok'],
    ['Audit (célállapot)', k.audit_generated + '%', 'biztonsági alapszabályok', 'ok'],
  ]).map(([t, val, s, c = '']) => `<div class="kpi ${c} ${live ? 'lv' : ''}"><div class="k">${t}</div><div class="v">${val}</div><div class="s">${s}</div></div>`).join('');
  drawTopology(ST.topology);
  renderPlanner();
}

// ------------------------------------------------------------------ topológia (terv és élő nézet közös rajzolója)
const CABLE = {
  straight: { color: '#94a3b8', width: 2 }, cross: { color: '#94a3b8', width: 2, dashes: [8, 6] },
  serial: { color: '#ef4444', width: 3.5 }, wifi: { color: '#60a5fa', width: 2, dashes: [2, 6] },
  vpn: { color: '#f43f5e', width: 2.5, dashes: [12, 8] },
};
const STATUS_TXT = { ok: 'elérhető', timeout: 'nem válaszol', auth: 'hibás belépési adatok', file: 'fájlból', ghost: 'még nem felderített', inferred: 'leírásból következtetett', endpoint: 'végpont' };
function hexA(hex, a) { const n = parseInt((hex || '#888888').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
const edgeId = e => `${e.from}|${e.fp || ''}|${e.to}|${e.tp || ''}|${e.cable}`;

function visNode(n, prev) {
  const bad = ['timeout', 'auth'].includes(n.status), ghost = n.ghost, inf = n.inferred;
  const big = ['router', 'firewall', 'l3switch'].includes(n.kind) ? 28 : n.kind === 'switch' ? 26 : 20;
  const lbl = n.label + (n._showIp && n.ip ? '\n' + n.ip : '');
  const o = {
    id: n.id, label: lbl, shape: 'image', image: ICONS[n.kind] || ICONS.pc, size: ghost ? big - 4 : big,
    font: { color: ghost ? '#94a3b8' : bad ? '#fecaca' : '#e2e8f0', size: 13, face: 'Segoe UI', strokeWidth: 4, strokeColor: '#081120', multi: false },
    shapeProperties: { useBorderWithImage: !!(n.highlight || bad || ghost || inf), borderDashes: ghost || inf ? [4, 4] : false },
    color: { border: bad ? '#ef4444' : ghost ? '#64748b' : inf ? '#475569' : '#f59e0b', background: 'rgba(0,0,0,0)', highlight: { border: '#38bdf8', background: 'rgba(56,189,248,.15)' } },
    borderWidth: n.highlight || bad ? 3 : ghost || inf ? 1.5 : 0, opacity: ghost ? 0.55 : inf ? 0.8 : 1,
    shadow: n.highlight ? { enabled: true, color: 'rgba(245,158,11,.9)', size: 25, x: 0, y: 0 } : bad ? { enabled: true, color: 'rgba(239,68,68,.9)', size: 22, x: 0, y: 0 } : false,
    title: n.ip || n.model ? `${n.id}${n.ip ? ' · ' + n.ip : ''}${n.model ? '\n' + n.model : ''}${n.status ? '\nÁllapot: ' + (STATUS_TXT[n.status] || n.status) : ''}` : undefined,
    _site: n.site, _hl: n.highlight, _ip: n.ip, _status: n.status, _ghost: ghost,
  };
  if (n.x !== null && n.x !== undefined) { if (!prev || n.fixed) { o.x = n.x; o.y = n.y; } o.physics = false; }
  else o.physics = true;
  return o;
}
function visEdge(e, opt) {
  const base = CABLE[e.cable] || CABLE.straight;
  const down = e.state === 'down', adm = e.state === 'admin';
  const col = e.highlight ? '#f59e0b' : down ? '#ef4444' : adm ? '#475569' : base.color;
  return {
    id: edgeId(e), from: e.from, to: e.to, ...base, _cable: e.cable, _state: e.state,
    label: (opt.labels || e.cable === 'vpn') ? (down ? '✕ ' : '') + (e.label || '') : (down ? '✕' : undefined),
    color: { color: col, highlight: '#38bdf8', opacity: e.inferred ? 0.6 : 1 },
    dashes: down || adm ? [4, 6] : base.dashes || false,
    width: e.highlight ? 3.5 : down ? 2.6 : base.width,
    smooth: e.cable === 'vpn' ? { enabled: true, type: 'curvedCW', roundness: 0.18 } : false,
    title: e.evidence ? `Bizonyíték: ${e.evidence.join(', ')}${e.state ? '\nÁllapot: ' + e.state : ''}${e.subnet ? '\nAlhálózat: ' + e.subnet : ''}` : undefined,
    font: { color: down ? '#fca5a5' : e.cable === 'vpn' ? '#fda4af' : '#b6c5da', size: e.cable === 'vpn' ? 12 : 10, strokeWidth: 4, strokeColor: '#081120', align: 'middle' },
    _raw: e,
  };
}
// a DataSet frissítése helyben (nem ugrálnak a csomópontok, az új elemek „beúsznak”)
function syncData(ds, items, onAdd) {
  const ids = new Set(items.map(i => i.id));
  const rm = ds.getIds().filter(id => !ids.has(id));
  if (rm.length) ds.remove(rm);
  const add = [], upd = [];
  items.forEach(i => (ds.get(i.id) ? upd : add).push(i));
  if (upd.length) ds.update(upd);
  if (add.length) { ds.add(add); onAdd && add.forEach(onAdd); }
}
const PHYSICS = { enabled: true, solver: 'forceAtlas2Based', forceAtlas2Based: { gravitationalConstant: -70, springLength: 120, springConstant: 0.05, avoidOverlap: 0.6 },
  stabilization: { enabled: false }, maxVelocity: 30, minVelocity: 0.5 };

function makeNet(el, onClick) {
  const nodes = new vis.DataSet(), edges = new vis.DataSet();
  const net = new vis.Network(el, { nodes, edges }, {
    physics: PHYSICS, interaction: { hover: true, multiselect: false, dragView: true, zoomView: true, tooltipDelay: 250 },
    nodes: { labelHighlightBold: true }, edges: { selectionWidth: 1.5, hoverWidth: 0.5 },
  });
  if (onClick) net.on('click', onClick);
  return { net, nodes, edges, added: {}, sites: {} };
}

function drawSitesOn(G, ctx) {
  const pos = G.net.getPositions();
  const groups = {};
  G.nodes.forEach(n => { if (n._site) (groups[n._site] = groups[n._site] || []).push(pos[n.id]); });
  for (const [site, pts] of Object.entries(groups)) {
    const s = G.sites[site]; if (!s || !pts.length) continue;
    const xs = pts.filter(Boolean).map(p => p.x), ys = pts.filter(Boolean).map(p => p.y), pad = 70;
    if (!xs.length) continue;
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad - 18, w = Math.max(...xs) - x + pad, h = Math.max(...ys) - y + pad + 10;
    ctx.save();
    ctx.fillStyle = hexA(s.color, 0.07); ctx.strokeStyle = hexA(s.border, 0.7); ctx.lineWidth = 1.5; ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 22); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = s.color || '#cbd5e1'; ctx.font = '700 17px Segoe UI'; ctx.fillText(site === 'ISP' ? 'Szolgáltató / internet' : site, x + 16, y + 26);
    ctx.fillStyle = '#7f93ad'; ctx.font = '12px Consolas'; ctx.fillText([s.prefix4, s.prefix6].filter(Boolean).join('  ·  '), x + 16, y + 44);
    ctx.restore();
  }
}
// csomag-animáció, kiesett kapcsolatok jelölése, új elemek „pop” effektje, szkennelés radarja
function drawFx(G, ctx, live, scanning) {
  const t = (performance.now() - T0) / 1000, pos = G.net.getPositions();
  const anim = !$('#tAnim') || $('#tAnim').checked;
  G.edges.forEach(e => {
    const a = pos[e.from], b = pos[e.to]; if (!a || !b) return;
    const ed = G.net.body.edges[e.id];
    const at = f => (ed && ed.edgeType && ed.edgeType.getPoint) ? ed.edgeType.getPoint(f) : { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    if (e._state === 'down') {
      const m = at(0.5), k = 0.6 + 0.4 * Math.sin(t * 6);
      ctx.save(); ctx.strokeStyle = `rgba(239,68,68,${k})`; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(m.x - 7, m.y - 7); ctx.lineTo(m.x + 7, m.y + 7); ctx.moveTo(m.x + 7, m.y - 7); ctx.lineTo(m.x - 7, m.y + 7); ctx.stroke(); ctx.restore();
      return;
    }
    if (!anim) return;
    const special = ['vpn', 'serial'].includes(e._cable);
    if (!special && !(live && e._state === 'up')) return;
    const n = e._cable === 'vpn' ? 3 : special ? 2 : 1;
    const hash = [...e.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7);
    for (let k = 0; k < n; k++) {
      let f = ((t * (e._cable === 'vpn' ? 0.25 : special ? 0.35 : 0.22)) + k / n + hash * 0.013) % 1;
      if ((k + hash) % 2) f = 1 - f;
      const p = at(f);
      ctx.save();
      ctx.shadowColor = e._cable === 'vpn' ? '#f43f5e' : special ? '#fca5a5' : '#38bdf8'; ctx.shadowBlur = special ? 14 : 8;
      ctx.fillStyle = e._cable === 'vpn' ? '#fb7185' : special ? '#fecaca' : 'rgba(125,211,252,.85)';
      ctx.beginPath(); ctx.arc(p.x, p.y, e._cable === 'vpn' ? 5 : special ? 3.5 : 2.4, 0, Math.PI * 2); ctx.fill();
      if (e._cable === 'vpn') { ctx.font = '10px Segoe UI'; ctx.fillText('🔒', p.x - 6, p.y - 8); }
      ctx.restore();
    }
  });
  const now = performance.now();
  for (const [id, t0] of Object.entries(G.added)) {
    const k = (now - t0) / 1100; const p = pos[id];
    if (k > 1 || !p) { if (k > 1) delete G.added[id]; continue; }
    ctx.save(); ctx.strokeStyle = `rgba(56,189,248,${1 - k})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, 18 + k * 50, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  if (scanning && scanning.size) {
    G.nodes.forEach(n => {
      if (!n._ip || !scanning.has(n._ip)) return;
      const p = pos[n.id]; if (!p) return;
      for (let r = 0; r < 2; r++) {
        const k = ((now / 1000 + r / 2) % 1);
        ctx.save(); ctx.strokeStyle = `rgba(245,158,11,${0.9 - k * 0.9})`; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, 20 + k * 38, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
    });
  }
}

let MAIN = null;
function drawTopology(topo) {
  const live = !!topo.live, showLbl = $('#tLbl').checked, showVpn = $('#tVpn').checked;
  if (!MAIN) {
    MAIN = makeNet($('#net'), p => { if (p.nodes.length) showDevice(p.nodes[0]); else if (p.edges.length) showEdge(p.edges[0]); });
    NET = MAIN.net; NODES = MAIN.nodes; EDGES = MAIN.edges;
    NET.on('beforeDrawing', ctx => drawSitesOn(MAIN, ctx));
    NET.on('afterDrawing', drawPackets);
    NET.once('afterDrawing', () => NET.fit({ animation: false }));
    animate();
  }
  if (MAIN.live !== live) { NODES.clear(); EDGES.clear(); MAIN.live = live; MAIN.needFit = true; }
  if (MAIN.needFit && $('#tab-topo').classList.contains('active')) { MAIN.needFit = false; setTimeout(() => NET.fit({ animation: { duration: 500 } }), 120); }
  MAIN.sites = topo.sites;
  syncData(NODES, topo.nodes.map(n => visNode(n, NODES.get(n.id))), n => { if (live) MAIN.added[n.id] = performance.now(); });
  syncData(EDGES, topo.edges.filter(e => showVpn || e.cable !== 'vpn').map(e => visEdge(e, { labels: showLbl })));
  $('.legend').innerHTML = `<span><i class="l straight"></i>réz, egyenes</span><span><i class="l cross"></i>réz, kereszt</span>
    <span><i class="l serial"></i>soros WAN</span><span><i class="l wifi"></i>Wi-Fi</span><span><i class="l vpn"></i>IPsec VPN</span>` +
    (live ? `<span><i class="l down"></i>nem működik</span><span><i class="dot dghost"></i>még nem felderített</span><span><i class="dot dbad"></i>nem válaszol</span>` : '');
  $('#tMonWrap').style.display = live && ['ssh', 'lab'].includes(ST.kpi.mode) ? '' : 'none';
  $('#tMon').checked = !!ST.monitor;
}
$('#tLbl').onchange = $('#tVpn').onchange = () => drawTopology(ST.topology);
$('#fitBtn').onclick = () => NET.fit({ animation: { duration: 600 } });
$('#tMon').onchange = async () => {
  try { await api('/api/discover/monitor', { method: 'POST', body: JSON.stringify({ on: $('#tMon').checked, interval: 8 }) }); toast($('#tMon').checked ? 'Élő figyelés bekapcsolva – az állapotváltozások azonnal megjelennek' : 'Élő figyelés kikapcsolva'); }
  catch (e) { toast(e.message, true); $('#tMon').checked = false; }
};

let T0 = performance.now();
function drawPackets(ctx) {
  if (typeof SEN !== 'undefined' && SEN && SEN.active) {
    const p = NET.getPositions(['SENTINEL-HP'])['SENTINEL-HP'];
    if (p) {
      const k = (performance.now() / 900) % 1;
      ctx.save(); ctx.strokeStyle = `rgba(244,63,94,${1 - k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, 22 + k * 45, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fb7185'; ctx.font = '700 12px Segoe UI'; ctx.fillText('⚠ TÁMADÁS', p.x - 34, p.y - 34); ctx.restore();
    }
  }
  drawFx(MAIN, ctx, MAIN.live, null);
}
function animate() {
  if ($('#tab-topo').classList.contains('active') && NET) {
    const pulse = 18 + 10 * Math.sin(performance.now() / 300);
    NODES.forEach(n => { if (n._hl) NODES.update({ id: n.id, shadow: { enabled: true, color: 'rgba(245,158,11,.9)', size: pulse, x: 0, y: 0 } }); });
    NET.redraw();
  }
  if (DISC && $('#tab-disc').classList.contains('active')) DISC.net.redraw();
  requestAnimationFrame(animate);
}

function ifaceRows(name) {
  const d = ST.devices[name] || {}, rows = [];
  (d.interfaces || []).forEach(i => rows.push([i.name, i.ipv4 || (i.mode ? i.mode + (i.allowed ? '' : '') : (i.shutdown ? 'lezárva' : '')), i.ipv6 || '', i.description || i.nameif || '']));
  (d.svis || []).forEach(s => rows.push(['Vlan' + s.vlan, s.ipv4, s.ipv6 || '', (s.hsrp || []).map(h => 'HSRP ' + h.group + (h.ip ? ' ' + h.ip : ' IPv6')).join(', ')]));
  if (d.mgmt) rows.push(['Vlan' + d.mgmt.vlan, d.mgmt.ipv4, d.mgmt.ipv6 || '', 'menedzsment']);
  if (d.host) rows.push(['NIC', d.host.ipv4 || '', d.host.ipv6 || '', 'átjáró: ' + (d.host.gw || '')]);
  Object.entries(ST.sites).forEach(([sn, s]) => {
    if (s.roas && s.roas.router === name) s.vlans.forEach(v => rows.push([`${s.roas.parent}.${v.id}`, v.net4 ? v.net4.replace(/\.0\//, '.1/') : '', v.net6 ? v.net6.replace('::/', '::1/') : '', `VLAN ${v.id} ${v.name}` + (v.acl_in || v.acl_profile ? ' · ACL' : '')]));
  });
  return rows;
}
function showDevice(name) {
  if (ST.source === 'live') return showLiveDevice(name);
  const d = ST.devices[name] || {}, node = ST.topology.nodes.find(n => n.id === name) || {};
  const site = d.site || node.site;
  const rows = ifaceRows(name);
  const s = ST.sites[site] || {};
  const vl = (s.roas && (s.roas.router === name || s.roas.switch === name)) || ['L3-SW1', 'L3-SW2', 'L2-SW1'].includes(name)
    ? (s.vlans || []).map(v => `<span class="chip">VLAN ${v.id} · ${esc(v.name)}</span>`).join('') : '';
  $('#side').innerHTML = `
    <h3>${esc(name)}</h3><div class="sub">${esc(d.model || node.model || '')} · ${esc(site || '')}${node.vlan ? ' · VLAN ' + node.vlan : ''}</div>
    ${d.ospf ? `<span class="chip">OSPF RID ${d.ospf.rid}</span>` : ''}${d.nat ? '<span class="chip">NAT</span>' : ''}${(d.svis || []).some(x => x.hsrp) ? '<span class="chip">HSRP</span>' : ''}${d.stp ? `<span class="chip">${d.stp.mode}</span>` : ''}
    ${vl ? `<h4 style="margin:14px 0 6px;color:var(--muted);font-size:12px">VLAN-ok</h4>${vl}` : ''}
    ${rows.length ? `<h4 style="margin:14px 0 6px;color:var(--muted);font-size:12px">Interfészek és címek</h4>
      <table class="tbl"><tr><th>Interfész</th><th>IPv4</th><th>Megjegyzés</th></tr>${rows.map(r => `<tr><td class="mono">${esc(r[0])}</td><td class="mono">${esc(r[1])}${r[2] ? '<br><span class="muted">' + esc(r[2]) + '</span>' : ''}</td><td>${esc(r[3])}</td></tr>`).join('')}</table>` : ''}
    ${ST.devices[name] && ST.devices[name].platform !== 'host' ? `<div class="btns" style="margin-top:14px"><button class="primary" onclick="openConfig('${esc(name)}')">Konfiguráció megnyitása</button></div>` : ''}`;
}
const SH = p => (p || '').replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Serial', 'Se').replace('Ethernet', 'Eth');
const dotSt = s => !s ? '<i class="sd unk"></i>' : s.status && s.status.startsWith('admin') ? '<i class="sd adm" title="lezárva"></i>' : s.protocol === 'up' ? '<i class="sd up" title="up/up"></i>' : '<i class="sd dn" title="down"></i>';
let CUR_SIDE = null;
async function showLiveDevice(name) {
  CUR_SIDE = name;
  const node = ST.topology.nodes.find(n => n.id === name) || {};
  const lab = ST.lab;
  if (node.ghost || node.endpoint || node.kind === 'unknown' && !node.ip) {
    $('#side').innerHTML = `<h3>${esc(name)}</h3><div class="sub">${esc(node.model || (node.endpoint ? 'végpont' : 'nem felderített eszköz'))} · ${esc(node.site || '')}</div>
      <span class="pill ${node.ghost ? '' : 'ok'}" style="border-color:#334155;color:#cbd5e1">${STATUS_TXT[node.status] || node.status || ''}</span>
      <table class="tbl" style="margin-top:12px">${node.ip ? `<tr><td>IP-cím</td><td class="mono">${esc(node.ip)}</td></tr>` : ''}${node.mac ? `<tr><td>MAC</td><td class="mono">${esc(node.mac)}</td></tr>` : ''}${node.vlan ? `<tr><td>VLAN</td><td>${node.vlan}</td></tr>` : ''}</table>
      <p class="muted" style="font-size:12.5px">${node.endpoint ? (node.inferred ? 'A végpontot a switchport leírása alapján jelöltük – élő lekérdezésnél a MAC-tábla igazolja.' : 'A switch MAC-táblája és a router ARP-táblája alapján azonosítva.')
        : node.ghost ? 'Egy felderített eszköz hivatkozik rá (CDP-szomszéd, next-hop vagy VPN-társ), de nem jelentkeztünk be rá – lehet, hogy a hatókörön kívül van, vagy nincs rajta SSH.' : ''}</p>
      ${node.ghost && node.ip && ['ssh', 'lab'].includes(ST.kpi.mode) ? `<div class="btns"><button class="primary" onclick="discoverMore('${esc(node.ip)}')">Felderítés ezen a címen</button></div>` : ''}`;
    return;
  }
  $('#side').innerHTML = '<div class="empty">Betöltés…</div>';
  let d;
  try { d = await api('/api/discover/device/' + encodeURIComponent(name)); } catch (e) { $('#side').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const lv = d.live || {}, ib = lv.ipbrief || {}, a = d.audit;
  const ver = (lv.version || {});
  const off = lab && lab.off.includes(name);
  const ifs = (d.interfaces || []).filter(i => i.kind !== 'svi' || i.ipv4).map(i => {
    const st = ib[i.name];
    const what = i.ipv4 || (i.mode === 'trunk' ? `trunk ${i.allowed || 'összes'}${i.native ? ' · natív ' + i.native : ''}` : i.mode === 'access' ? 'VLAN ' + i.vlan : i.shutdown ? 'lezárva' : '');
    return `<tr><td class="mono">${dotSt(st)}${esc(SH(i.name))}</td><td class="mono">${esc(what)}${i.ipv6 ? '<br><span class="muted">' + esc(i.ipv6) + '</span>' : ''}</td><td>${esc(i.description || i.nameif || '')}</td></tr>`;
  }).join('');
  $('#side').innerHTML = `
    <h3>${esc(name)}</h3><div class="sub">${esc(ver.model || d.model || '')}${ver.version ? ' · ' + esc(ver.version) : ''} · ${esc(node.site || '')}</div>
    <span class="pill ${d.status === 'ok' ? 'ok' : d.status === 'file' ? '' : 'err'}" ${d.status === 'file' ? 'style="border-color:#334155;color:#cbd5e1"' : ''}>● ${STATUS_TXT[d.status] || d.status}</span>
    ${d.mgmt_ip ? `<span class="chip">${esc(d.mgmt_ip)}</span>` : ''}${ver.uptime ? `<span class="chip">uptime: ${esc(ver.uptime)}</span>` : ''}${d.polled ? `<span class="chip">lekérdezve ${esc(d.polled)}</span>` : ''}
    ${(lv.standby || []).map(h => `<span class="chip ${h.state === 'Active' ? 'g' : ''}">HSRP ${h.group}: ${h.state}</span>`).join('')}
    ${(lv.ospf || []).map(o => `<span class="chip ${o.state.startsWith('FULL') ? 'g' : 'r'}">OSPF ${esc(o.rid)} ${esc(o.state)}</span>`).join('')}
    ${(lv.isakmp || []).map(o => `<span class="chip g">IKE ${esc(o.dst)} ${esc(o.state)}</span>`).join('')}
    <div class="mini">
      ${a ? `<div class="ring sm" style="background:conic-gradient(${scoreColor(a.score)} ${a.score * 3.6}deg,#1e3050 0)"><span>${a.score}%</span></div><div><b>Biztonsági audit</b><div class="muted">✓${a.pass} · !${a.warning} · ✕${a.fail}</div></div>` : ''}
      ${d.drift !== null && d.drift !== undefined ? `<div class="drift ${d.drift ? 'w' : 'ok'}"><b>${d.drift}</b><span>eltérés<br>a tervtől</span></div>` : ''}
    </div>
    ${lv.cdp && lv.cdp.length ? `<h4 class="sh">CDP-szomszédok</h4><table class="tbl">${lv.cdp.map(c => `<tr><td class="mono">${esc(SH(c.local))}</td><td>→ <b>${esc(c.device)}</b> ${esc(SH(c.remote))}</td><td class="mono muted">${esc(c.ip || '')}</td></tr>`).join('')}</table>` : ''}
    <h4 class="sh">Interfészek ${Object.keys(ib).length ? '(élő állapot)' : ''}</h4>
    <table class="tbl"><tr><th>Interfész</th><th>Cím / mód</th><th>Leírás</th></tr>${ifs}</table>
    <div class="btns" style="margin-top:14px"><button class="primary" onclick="openConfig('${esc(name)}')">Futó konfiguráció</button>
      ${d.drift ? `<button class="ghost" onclick="openConfig('${esc(name)}', true, 'drift')">Eltérés a tervtől</button>` : ''}
      ${lab ? `<button class="danger-btn" onclick="labPower('${esc(name)}')">${off ? '⏻ Bekapcsolás' : '⏻ Kikapcsolás'} (szimuláció)</button>` : ''}</div>`;
}
function showEdge(id) {
  const e = (EDGES.get(id) || {})._raw; if (!e) return;
  const lab = ST.lab;
  const down = lab && lab.down.some(k => k.includes(`${e.from}|${e.fp}`) && k.includes(`${e.to}|${e.tp}`));
  $('#side').innerHTML = `<h3>${esc(e.from)} ↔ ${esc(e.to)}</h3><div class="sub">${esc(SH(e.fp || '?'))} – ${esc(SH(e.tp || '?'))} · ${e.cable === 'vpn' ? 'IPsec VPN-alagút' : ({ straight: 'egyenes kábel', cross: 'keresztkábel', serial: 'soros WAN', wifi: 'Wi-Fi' }[e.cable] || e.cable)}</div>
    ${e.state ? `<span class="pill ${e.state === 'up' ? 'ok' : 'err'}">● ${e.state === 'up' ? 'működik' : e.state === 'admin' ? 'lezárva' : 'nem működik'}</span>` : ''}
    ${e.evidence ? `<h4 class="sh">Honnan tudjuk?</h4>${e.evidence.map(x => `<span class="chip">${esc(x)}</span>`).join('')}
      <p class="muted" style="font-size:12.5px">${e.evidence.includes('cdp') ? 'A CDP-szomszédtábla közvetlenül igazolja a kapcsolatot és a portokat.' : e.evidence.includes('alhálózat') ? 'A két interfész ugyanabban a pont-pont alhálózatban van (a tűzfal nem küld CDP-t).' : e.evidence.includes('mac') ? 'A switch ezen a porton tanulta meg a végpont MAC-címét.' : 'Az interfészleírás hivatkozik a túloldalra.'}</p>` : ''}
    ${e.subnet ? `<div class="muted">Alhálózat: <span class="mono">${esc(e.subnet)}</span></div>` : ''}
    ${lab && e.fp && e.tp && e.cable !== 'vpn' && ST.devices[e.from] && ST.devices[e.to] && ST.devices[e.to].platform ? `<div class="btns" style="margin-top:14px"><button class="danger-btn" onclick='labLink(${JSON.stringify([e.from, e.fp, e.to, e.tp])})'>${down ? '🔌 Kábel visszadugása' : '✂ Kábel kihúzása'} (szimuláció)</button></div>` : ''}`;
}
window.labLink = async ([a, ap, b, bp]) => { await api('/api/discover/lab', { method: 'POST', body: JSON.stringify({ action: 'link', a, ap, b, bp }) }); toast('Szimulált hiba – az élő figyelés néhány másodpercen belül észleli'); };
window.labPower = async dev => { await api('/api/discover/lab', { method: 'POST', body: JSON.stringify({ action: 'power', dev }) }); toast('Szimulált hiba – az élő figyelés néhány másodpercen belül észleli'); };
window.discoverMore = async ip => {
  try { await api('/api/discover/start', { method: 'POST', body: JSON.stringify({ ...discBody(), seeds: [ip], append: true }) }); showTab('disc'); }
  catch (e) { toast(e.message, true); }
};

// ------------------------------------------------------------------ VLAN-tervező
function expandPorts(ranges) {
  const out = [];
  (ranges || []).forEach(r => { const m = r.match(/^(.*?)(\d+)-(\d+)$/); if (m) for (let i = +m[2]; i <= +m[3]; i++) out.push(m[1] + i); else out.push(r); });
  return out;
}
const SHORT = p => p.replace('FastEthernet', 'Fa').replace('GigabitEthernet', 'Gi');
function freePorts(site) {
  const s = ST.sites[site]; if (!s || !s.roas) return [];
  const sw = ST.devices[s.roas.switch];
  const used = new Set((sw.interfaces || []).map(i => i.name));
  Object.values(ST.sites).forEach(x => (x.vlans || []).forEach(v => (v.ports || []).forEach(p => used.add(p.port.replace(/^Fa(?=\d)/, 'FastEthernet').replace(/^Gi(?=\d)/, 'GigabitEthernet')))));
  return expandPorts(sw.ports).filter(p => !used.has(p) && p.startsWith('FastEthernet'));
}
function suggest() {
  const site = $('#fSite').value, id = +$('#fId').value || 0;
  const oct = ((ST.sites[site] || {}).prefix4 || '10.10.0.0/16').split('.')[1];
  $('#fNet4').value = `10.${oct}.${Math.min(id, 255)}.0/24`;
  const h = id <= 99 ? String(id).padStart(2, '0') : (id % 256).toString(16).padStart(2, '0').toUpperCase();
  const s6 = { Budapest: 1, Debrecen: 2, 'Győr': 3 }[site] || 1;
  $('#fNet6').value = `2001:DB8:1000:${s6}0${h}::/64`;
  const fp = freePorts(site);
  $('#fPort').innerHTML = '<option value="">– nincs végpont –</option>' + fp.map(p => `<option value="${p}">${SHORT(p)}</option>`).join('');
  if (fp.length) $('#fPort').value = fp[0];
  PLAN = null; $('#applyBtn').disabled = true;
}
$('#fSite').onchange = $('#fId').oninput = suggest;

function renderPlanner() {
  const roasSites = Object.entries(ST.sites).filter(([, s]) => s.roas && s.roas.router).map(([k]) => k);
  if ($$('#fSite option').map(o => o.value).join() !== roasSites.join()) {
    const cur = $('#fSite').value;
    $('#fSite').innerHTML = roasSites.map(k => `<option>${esc(k)}</option>`).join('');
    if (roasSites.includes(cur)) $('#fSite').value = cur;
    $('#fNet4').value = '';
  }
  if (!$('#fNet4').value) suggest();
  const canDeploy = ST.source === 'live' && ['ssh', 'lab'].includes(ST.kpi.mode);
  $('#deployBtn').style.display = canDeploy ? '' : 'none';
  $('#deployBtn').disabled = $('#applyBtn').disabled;
  $('#planOrigin').innerHTML = `Tervezési alap: <b>${esc(ST.plan_origin || 'halozat.yaml')}</b>` + (canDeploy ? ` · kitolás: <b>${MODE_TXT[ST.kpi.mode]}</b>` : '');
  const site = $('#fSite').value, s = ST.sites[site];
  $('#vlanTable').innerHTML = '<tr><th>ID</th><th>Név</th><th>IPv4</th><th>DNS</th><th></th></tr>' + s.vlans.map(v =>
    `<tr><td>${v.id}</td><td>${esc(v.name)}</td><td class="mono">${esc(v.net4 || '')}</td><td class="mono">${esc(v.dns || '')}</td>
     <td><button class="ghost danger" style="padding:2px 8px" title="VLAN törlése" onclick="removeVlan('${site}',${v.id})">✕</button></td></tr>`).join('');
  $('#history').innerHTML = (ST.history || []).slice().reverse().map(h => `<li><b>${h.time}</b> ${esc(h.action)}${h.devices.length ? ' – ' + h.devices.join(', ') : ''}</li>`).join('') || '<li class="muted">Még nincs változás.</li>';
}
const formBody = () => Object.fromEntries(new FormData($('#vlanForm')).entries());

$('#vlanForm').onsubmit = async ev => {
  ev.preventDefault();
  try {
    const r = await api('/api/plan/vlan', { method: 'POST', body: JSON.stringify(formBody()) });
    PLAN = r; renderPlan(r);
    $('#applyBtn').disabled = $('#deployBtn').disabled = r.validation.summary.error > 0;
  } catch (e) { toast(e.message, true); }
};
$('#applyBtn').onclick = async () => {
  try {
    const r = await api('/api/plan/apply', { method: 'POST', body: JSON.stringify(formBody()) });
    if (r.error) return toast(r.error, true);
    toast(`Alkalmazva: ${Object.keys(r.delta).join(', ')} konfigurációja frissült`);
    $('#applyBtn').disabled = true;
    await loadState(); showTab('topo');
  } catch (e) { toast(e.message, true); }
};
$('#deployBtn').onclick = async () => {
  const devs = PLAN ? Object.keys(PLAN.delta) : [];
  if (!confirm(`A parancsok most kikerülnek ${devs.length} eszközre (${devs.join(', ')}) és elmentődnek (write memory).\n\n` +
    (ST.kpi.mode === 'lab' ? 'Szimulált labor – valódi eszköz nem változik.' : 'FIGYELEM: ez valódi eszközökön történik!') + '\n\nFolytatod?')) return;
  try {
    await api('/api/deploy', { method: 'POST', body: JSON.stringify(formBody()) });
    toast('Telepítés elindítva – a folyamatot a Felderítés fül naplója mutatja');
    $('#deployBtn').disabled = $('#applyBtn').disabled = true;
    showTab('disc');
  } catch (e) { toast(e.message, true); }
};
window.removeVlan = async (site, id) => {
  if (!confirm(`Biztosan törlöd a VLAN ${id}-et (${site})? A változás csak a memóriában történik, amíg nem mented.`)) return;
  const r = await api('/api/plan/remove_vlan', { method: 'POST', body: JSON.stringify({ site, id }) });
  toast(`VLAN ${id} törölve – érintett eszközök: ${Object.keys(r.delta).join(', ') || 'nincs'}`);
  await loadState(); suggest();
};
$('#resetBtn').onclick = async () => { await api('/api/reset', { method: 'POST' }); toast('Visszaállítva a halozat.yaml alapján'); await loadState(); suggest(); };
$('#saveBtn').onclick = async () => { await api('/api/save', { method: 'POST' }); toast('Elmentve: halozat.yaml (másolat: halozat.yaml.bak)'); await loadState(); };

function checksHtml(v) {
  const ic = { ok: '✓', warning: '!', error: '✕' };
  return `<ul class="checks">${v.results.map(r => `<li class="${r.level}"><span class="ic">${ic[r.level]}</span><span>${esc(r.msg)}</span></li>`).join('')}</ul>`;
}
function hl(text) {
  return text.split('\n').map(l => {
    let e = esc(l);
    if (/^\s*[!:]/.test(l)) return `<span class="c">${e}</span>`;
    e = e.replace(/\b(\d{1,3}(?:\.\d{1,3}){3}(?:\/\d+)?|[0-9A-F]{1,4}(?::[0-9A-F]{0,4}){2,7}(?:\/\d+)?)\b/gi, '<span class="ip">$1</span>');
    if (/^(interface|router|ip access-list|ipv6 access-list|vlan|line|crypto map|object|policy-map|ip dhcp pool|tunnel-group|class)/.test(l)) return `<span class="h">${e}</span>`;
    if (/^\s*no /.test(l) && !/no shutdown/.test(l)) return `<span class="no">${e}</span>`;
    return e;
  }).join('\n');
}
function diffHtml(lines) {
  return lines.map(l => {
    const e = esc(l);
    if (l.startsWith('+++') || l.startsWith('---') || l.startsWith('@@')) return `<span class="meta">${e}</span>`;
    if (l.startsWith('+')) return `<span class="add">${e}</span>`;
    if (l.startsWith('-')) return `<span class="del">${e}</span>`;
    return e;
  }).join('\n');
}
function renderPlan(r) {
  const devs = Object.keys(r.delta);
  let html = checksHtml(r.validation);
  if (r.validation.summary.error) html += `<p class="muted">A terv hibás, ezért nem készült konfiguráció. Javítsd a fenti hibákat.</p>`;
  else if (!devs.length) html += '<p class="muted">Nincs változás.</p>';
  else {
    const total = devs.reduce((a, d) => a + r.delta[d].commands.length - 4, 0);
    html += `<p><b>${devs.length}</b> eszköz konfigurációja változik, összesen <b>${total}</b> parancs.</p>
      <div class="dev-tabs">${devs.map((d, i) => `<button data-d="${d}" class="${i ? '' : 'active'}">${d}<span class="n">${r.delta[d].commands.length - 4}</span></button>`).join('')}</div>
      <div class="sub-tabs"><button data-v="cmd" class="active">Beírandó parancsok</button><button data-v="diff">Diff (régi → új)</button>
      <button class="ghost copy" id="copyCmd" style="margin-left:auto;padding:5px 12px">Másolás</button></div>
      <pre class="code" id="planCode"></pre>`;
  }
  $('#planOut').innerHTML = html;
  if (!devs.length || r.validation.summary.error) return;
  let cur = devs[0], view = 'cmd';
  const paint = () => {
    $('#planCode').innerHTML = view === 'cmd' ? hl(r.delta[cur].commands.join('\n')) : diffHtml(r.delta[cur].diff);
    $$('.dev-tabs button').forEach(b => b.classList.toggle('active', b.dataset.d === cur));
    $$('.sub-tabs button[data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === view));
  };
  $$('.dev-tabs button').forEach(b => b.onclick = () => { cur = b.dataset.d; paint(); });
  $$('.sub-tabs button[data-v]').forEach(b => b.onclick = () => { view = b.dataset.v; paint(); });
  $('#copyCmd').onclick = () => { navigator.clipboard.writeText(r.delta[cur].commands.join('\n')); toast(`${cur} parancsai a vágólapon`); };
  paint();
}

// ------------------------------------------------------------------ konfigurációk
let CFG_VIEW = 'run', CMP = null;
async function loadConfigs() {
  CONFIGS = await api('/api/configs');
  const live = ST.source === 'live';
  $('#cfgList').innerHTML = Object.keys(CONFIGS).map(n => `<button data-n="${esc(n)}">${esc(n)}<span class="m">${esc((ST.devices[n] || {}).model || '')} · ${CONFIGS[n].split('\n').length} sor</span></button>`).join('');
  $$('#cfgList button').forEach(b => b.onclick = () => openConfig(b.dataset.n, false));
  $('#cfgViews').style.display = live ? '' : 'none';
  if (!CONFIGS[CUR_CFG]) CUR_CFG = Object.keys(CONFIGS)[0];
  openConfig(CUR_CFG, false, live ? CFG_VIEW : 'run');
}
window.openConfig = async (n, switchTab = true, view) => {
  if (view) CFG_VIEW = view;
  if (switchTab) { CUR_CFG = n; showTab('cfg'); return; }
  CUR_CFG = n;
  $$('#cfgList button').forEach(b => b.classList.toggle('active', b.dataset.n === n));
  const live = ST.source === 'live';
  if (!live) { $('#cfgTitle').textContent = n + ' – generált konfiguráció'; $('#cfgView').innerHTML = hl(CONFIGS[n] || ''); return; }
  CMP = await api('/api/configs/compare/' + encodeURIComponent(n));
  $$('#cfgViews button').forEach(b => {
    b.classList.toggle('active', b.dataset.v === CFG_VIEW);
    const cnt = { drift: CMP.drift ? CMP.drift.length : null, change: CMP.change ? CMP.change.diff.filter(l => /^[+-][^+-]/.test(l)).length : 0 }[b.dataset.v];
    b.querySelector('.n') && (b.querySelector('.n').textContent = cnt ?? '');
    b.disabled = (b.dataset.v === 'plan' || b.dataset.v === 'drift') && !CMP.plan;
  });
  const T = { run: 'futó konfiguráció (az eszközről)', plan: 'a terv szerinti konfiguráció', drift: 'eltérés a tervtől – ezekkel a parancsokkal hozható tervszerű állapotba', change: 'változás az előző felderítés óta' };
  $('#cfgTitle').textContent = `${n} – ${T[CFG_VIEW]}`;
  let html;
  if (CFG_VIEW === 'run') html = hl(CMP.running || '');
  else if (CFG_VIEW === 'plan') html = hl(CMP.plan || 'Ez az eszköz nem szerepel a tervben.');
  else if (CFG_VIEW === 'drift') html = CMP.drift && CMP.drift.length ? hl(['enable', 'configure terminal', ...CMP.drift, 'end', 'write memory'].join('\n')) + '\n\n<span class="c">! ---- részletes diff (futó → terv) ----</span>\n' + diffHtml(CMP.drift_diff || []) : '<span class="add">✓ A futó konfiguráció megegyezik a tervvel.</span>';
  else html = CMP.change ? diffHtml(CMP.change.diff) : '<span class="c">Nincs változás az előző felderítés óta (vagy ez az első pillanatkép).</span>';
  $('#cfgView').innerHTML = html;
};
$$('#cfgViews button').forEach(b => b.onclick = () => openConfig(CUR_CFG, false, b.dataset.v));
const cfgText = () => ST.source === 'live' && CMP ? ({ run: CMP.running, plan: CMP.plan, drift: (CMP.drift || []).join('\n'), change: CMP.change ? CMP.change.diff.join('\n') : '' }[CFG_VIEW] || '') : CONFIGS[CUR_CFG];
$('#cfgCopy').onclick = () => { navigator.clipboard.writeText(cfgText()); toast('Vágólapra másolva'); };
$('#cfgDl').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([cfgText()], { type: 'text/plain' }));
  a.download = CUR_CFG + (CFG_VIEW !== 'run' && ST.source === 'live' ? '_' + CFG_VIEW : '') + '.txt'; a.click();
};

// ------------------------------------------------------------------ validálás
async function loadValidation() {
  const v = await api('/api/validate');
  $('#valTitle').textContent = v.live ? 'A felderített hálózat ellenőrzése' : 'A jelenlegi terv ellenőrzése';
  $('#valSummary').innerHTML = `<div class="ok"><b>${v.summary.ok}</b>rendben</div><div class="w"><b>${v.summary.warning}</b>figyelmeztetés</div><div class="e"><b>${v.summary.error}</b>hiba</div>`;
  $('#valList').innerHTML = checksHtml(v).replace(/^<ul class="checks">|<\/ul>$/g, '');
  const demos = await api('/api/validate/demos');
  $('#demos').innerHTML = Object.entries(demos).map(([k, d]) => `<div class="demo" data-k="${k}"><b>⚠ ${esc(d.title)}</b><span>${esc(d.story)}</span></div>`).join('');
  $$('.demo').forEach(el => el.onclick = async () => {
    const r = await api('/api/validate/demo/' + el.dataset.k);
    $('#demoOut').innerHTML = `<h4>${esc(r.demo.title)} – a validátor eredménye</h4>` + checksHtml({ results: r.results.filter(x => x.level !== 'ok') });
  });
}

// ------------------------------------------------------------------ audit
async function loadAuditSets() {
  const sets = await api('/api/audit/sets');
  const cur = $('#audSet').value;
  $('#audSet').innerHTML = sets.map(s => `<option value="${s.id}">${esc(s.title)}</option>`).join('');
  $('#audSet').value = (ST.source === 'live' && sets.find(s => s.id === 'elo') && !AUD_PICKED) ? 'elo' : cur || (sets.find(s => s.id === 'regi') ? 'regi' : 'generalt');
  loadAudit();
}
let AUD_PICKED = false;
$('#audSet').onchange = () => { AUD_PICKED = true; loadAudit(); };
$('#audUp').onchange = async ev => {
  const fd = new FormData(); [...ev.target.files].forEach(f => fd.append('files', f));
  const r = await fetch('/api/audit/upload', { method: 'POST', body: fd }).then(x => x.json());
  toast(`${r.count} fájl feltöltve`); await loadAuditSets(); $('#audSet').value = 'feltoltott'; loadAudit();
};
const scoreColor = s => s >= 85 ? '#22c55e' : s >= 60 ? '#f59e0b' : '#ef4444';
async function loadAudit() {
  const set = $('#audSet').value;
  const [cur, old, gen] = await Promise.all([api('/api/audit?set=' + set), api('/api/audit?set=regi').catch(() => null), api('/api/audit?set=generalt')]);
  $('#audCompare').innerHTML = old ? `
    <div class="cmp"><div class="big" style="color:${scoreColor(old.avg)}">${old.avg}%</div><div><b>A projekt eleje</b><div class="t">az eredeti running-configok átlaga</div></div></div>
    <div class="arrow">➜</div>
    <div class="cmp"><div class="big" style="color:${scoreColor(gen.avg)}">${gen.avg}%</div><div><b>Célállapot</b><div class="t">a generált konfigurációk átlaga</div></div></div>` : '';
  $('#audTiles').innerHTML = cur.results.map((r, i) => `
    <div class="tile" data-i="${i}"><div class="ring" style="background:conic-gradient(${scoreColor(r.score)} ${r.score * 3.6}deg,#1e3050 0)"><span>${r.score}%</span></div>
    <div><div class="n">${esc(r.hostname)}</div><div class="f">${esc(r.file)}</div><div class="f">✓${r.pass} · !${r.warning} · ✕${r.fail}</div></div></div>`).join('');
  $('#audDetail').innerHTML = '';
  $$('.tile').forEach(t => t.onclick = () => {
    $$('.tile').forEach(x => x.classList.remove('active')); t.classList.add('active');
    const r = cur.results[+t.dataset.i], ic = { pass: '✓', warning: '!', fail: '✕' };
    $('#audDetail').innerHTML = `<div class="rules"><h4>${esc(r.hostname)} (${esc(r.file)}) – ${r.score}%</h4>` + r.rules.map(x =>
      `<div class="rule ${x.status}"><span class="ic">${ic[x.status]}</span><span><b>${esc(x.rule)}</b>${x.detail ? ' – ' + esc(x.detail) : ''}</span>${x.why ? `<span class="why">${esc(x.why)}</span>` : ''}</div>`).join('') + '</div>';
  });
}

loadState().catch(e => toast('Nem sikerült betölteni: ' + e.message, true));

// ------------------------------------------------------------------ Felderítés
let D_MODE = 'lab', D_SINCE = 0, D_ST = null, D_DEF = null, D_SCAN = new Set(), D_LAST_GRAPH = '', D_LAST_LS = 0, D_FILES = null;
const D_CNT = { devices: 0, ifaces: 0, links: 0, endpoints: 0, vlans: 0, vpn: 0 };
$$('.dmodes button').forEach(b => b.onclick = () => setDMode(b.dataset.m));
function setDMode(m) {
  D_MODE = m;
  $$('.dmodes button').forEach(b => b.classList.toggle('active', b.dataset.m === m));
  $$('.dpanel').forEach(p => p.style.display = p.dataset.m === m ? '' : 'none');
  $('#dStart').textContent = m === 'file' ? '▶ Fájlok feldolgozása' : '▶ Felderítés indítása';
}
async function initDiscovery() {
  D_DEF = await api('/api/discover/defaults');
  $('#dSeeds').value = D_DEF.seeds.join('\n'); $('#dScope').value = D_DEF.scope.join(', ');
  $('#dLabSeeds').value = D_DEF.seeds.join('\n');
  $('#dUser').value = D_DEF.username;
  if (D_DEF.has_password) $('#dPass').placeholder = '(a secrets.yaml-ből)';
  $('#dNetmiko').innerHTML = D_DEF.netmiko ? '<span class="g">✓ Netmiko telepítve</span>' : '<span class="r">✕ A Netmiko nincs telepítve – <code>pip install netmiko</code></span>';
  setDMode('lab');
  pollDiscovery();
}
const discBody = () => D_MODE === 'ssh'
  ? { mode: 'ssh', seeds: $('#dSeeds').value.split(/[\s,;]+/).filter(Boolean), scope: $('#dScope').value.split(/[\s,;]+/).filter(Boolean),
      username: $('#dUser').value, password: $('#dPass').value, secret: $('#dSecret').value, follow: $('#dFollow').checked, telnet: $('#dTelnet').checked }
  : { mode: 'lab', seeds: $('#dLabSeeds').value.split(/[\s,;]+/).filter(Boolean), scope: ['10.0.0.0/8', '172.16.0.0/12'], follow: $('#dLabFollow').checked };
$('#dStart').onclick = async () => {
  try {
    resetDiscView();
    if (D_MODE === 'file') {
      if (!D_FILES || !D_FILES.length) return toast('Előbb válaszd ki vagy húzd ide a config-fájlokat.', true);
      const fd = new FormData(); [...D_FILES].forEach(f => fd.append('files', f));
      const r = await fetch('/api/discover/upload', { method: 'POST', body: fd }).then(x => x.json());
      if (r.error) throw new Error(r.error);
    } else await api('/api/discover/start', { method: 'POST', body: JSON.stringify(discBody()) });
    pollDiscovery();
  } catch (e) { toast(e.message, true); }
};
$('#dSample').onclick = async () => { resetDiscView(); await api('/api/discover/start', { method: 'POST', body: JSON.stringify({ mode: 'sample', sample: 'regi' }) }); pollDiscovery(); };
$('#dStop').onclick = () => api('/api/discover/stop', { method: 'POST' });
const dz = $('#dDrop');
dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
dz.ondragleave = () => dz.classList.remove('over');
dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); D_FILES = e.dataTransfer.files; showFiles(); };
$('#dFiles').onchange = e => { D_FILES = e.target.files; showFiles(); };
function showFiles() { $('#dFileList').innerHTML = [...D_FILES].map(f => `<span class="chip">${esc(f.name)}</span>`).join(''); }
$('#dMon').onchange = async () => {
  try { await api('/api/discover/monitor', { method: 'POST', body: JSON.stringify({ on: $('#dMon').checked, interval: +$('#dMonInt').value }) }); }
  catch (e) { toast(e.message, true); $('#dMon').checked = false; }
};
$('#dToTopo').onclick = async () => { await api('/api/source', { method: 'POST', body: JSON.stringify({ source: 'live' }) }); await loadState(); showTab('topo'); };
$('#dAdopt').onclick = async () => {
  try {
    const r = await api('/api/discover/adopt', { method: 'POST' });
    toast(`A felderített hálózat lett a tervezés alapja: ${r.devices} eszköz, ebből ${r.identical} configja pontosan visszaállítható a modellből`);
    await loadState();
  } catch (e) { toast(e.message, true); }
};
function resetDiscView() {
  if (DISC) { DISC.nodes.clear(); DISC.edges.clear(); }
  $('#dLog').innerHTML = ''; D_SINCE = 0; D_LAST_GRAPH = '';
  Object.keys(D_CNT).forEach(k => D_CNT[k] = 0);
}
function countUp(el, to) {
  const from = +el.dataset.v || 0; if (from === to) return;
  el.dataset.v = to; const t0 = performance.now();
  const step = () => { const k = Math.min(1, (performance.now() - t0) / 600); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
  step(); el.parentElement.classList.remove('bump'); void el.offsetWidth; el.parentElement.classList.add('bump');
}
const LV_IC = { ok: '✓', info: '›', warning: '!', error: '✕', muted: '·' };
function logLine(e) {
  const d = document.createElement('div');
  d.className = `ll ${e.level} k-${e.kind}`;
  d.innerHTML = `<span class="tm">${e.t}</span><span class="ic">${LV_IC[e.level] || '›'}</span><span>${esc(e.msg)}</span>`;
  const box = $('#dLog'), stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.appendChild(d);
  while (box.children.length > 900) box.firstChild.remove();
  if (stick) box.scrollTop = box.scrollHeight;
}
$('#dVerbose').onchange = () => $('#dLog').classList.toggle('verbose', $('#dVerbose').checked);
function ensureDiscNet() {
  if (DISC) return;
  DISC = makeNet($('#dnet'), p => { if (p.nodes.length) { showTab('topo'); setTimeout(() => showDevice(p.nodes[0]), 80); } });
  DISC.net.on('beforeDrawing', ctx => drawSitesOn(DISC, ctx));
  DISC.net.on('afterDrawing', ctx => drawFx(DISC, ctx, true, D_SCAN));
}
let D_TIMER = null, NEED_LS = false;
// a fő nézet frissítése, ha a felderített gráf változott (nem vész el, ha épp fut egy másik lekérés)
setInterval(() => { if (NEED_LS && !LS_BUSY && ST && (ST.source === 'live' || (D_ST && !D_ST.running))) { NEED_LS = false; loadState(); } }, 900);
async function pollDiscovery() {
  clearTimeout(D_TIMER);
  let st;
  try { st = await api('/api/discover/state?since=' + D_SINCE); } catch { D_TIMER = setTimeout(pollDiscovery, 2000); return; }
  D_ST = st;
  ensureDiscNet();
  let alerts = false, done = false;
  st.events.forEach(e => {
    D_SINCE = Math.max(D_SINCE, e.id); logLine(e);
    if (e.kind === 'alert' || e.kind === 'sim') { alerts = true; if (CUR_SIDE && ST && ST.source === 'live') setTimeout(() => showLiveDevice(CUR_SIDE), 1500); if (e.level === 'error' || e.level === 'warning') toast(e.msg, e.level === 'error'); }
    if (e.kind === 'done' || e.kind === 'snapshot') done = true;
    if (e.kind === 'deploy' && e.level !== 'info') toast(e.msg, e.level === 'error');
  });
  D_SCAN = new Set(st.scanning);
  $('#dScan').innerHTML = st.scanning.map(ip => `<span class="scan"><i></i>${esc(ip)}</span>`).join('');
  const p = st.progress || {};
  $('#dBar').style.width = (p.total ? Math.min(100, 100 * p.done / p.total) : st.running ? 5 : 100) + '%';
  $('#dBar').parentElement.classList.toggle('run', st.running);
  $('#dPhase').textContent = st.running ? `${p.phase} · ${p.done}/${p.total}` : st.mode ? `${MODE_TXT[st.mode] || st.mode} · ${p.phase || 'kész'}` : 'Még nem futott felderítés.';
  $('#dStart').disabled = st.running; $('#dStop').disabled = !st.running;
  $('#dAfter').style.display = !st.running && st.counts && st.counts.devices ? '' : 'none';
  $('#dMonWrap').style.display = ['ssh', 'lab'].includes(st.mode) ? '' : 'none';
  $('#dMon').checked = st.monitor.on;
  if (st.topology) {
    const sig = JSON.stringify([st.topology.nodes.map(n => [n.id, n.status, n.ghost, n.x]), st.topology.edges.map(e => [edgeId(e), e.state])]);
    if (sig !== D_LAST_GRAPH) {
      D_LAST_GRAPH = sig; NEED_LS = true;
      DISC.sites = st.topology.sites;
      syncData(DISC.nodes, st.topology.nodes.map(n => {
        const prev = DISC.nodes.get(n.id); const o = visNode({ ...n, _showIp: !n.endpoint }, prev);
        if (prev && prev._ghost && !n.ghost) DISC.added[n.id] = performance.now();
        if (!prev && n.x === null) { // fizikai elhelyezés: a szülő mellől indul
          const par = st.topology.edges.find(e => e.to === n.id || e.from === n.id);
          const pp = par && DISC.net.getPositions([par.from === n.id ? par.to : par.from]);
          const q = pp && Object.values(pp)[0];
          if (q) { o.x = q.x + (Math.random() - 0.5) * 80; o.y = q.y + 60 + Math.random() * 40; }
        }
        return o;
      }), n => DISC.added[n.id] = performance.now());
      syncData(DISC.edges, st.topology.edges.map(e => visEdge(e, { labels: false })));
      if (DISC.nodes.length && (!DISC.fitted || st.running)) { DISC.net.fit({ animation: { duration: 400 } }); DISC.fitted = true; }
    }
    const c = st.counts;
    countUp($('#cDev'), c.devices); countUp($('#cIf'), st.ifaces); countUp($('#cLink'), c.links);
    countUp($('#cEp'), c.endpoints); countUp($('#cVlan'), st.vlans); countUp($('#cVpn'), c.vpn);
  }
  if (done) setTimeout(() => DISC.net.fit({ animation: { duration: 600 } }), 300);
  if (done || alerts) { loadSnapshots(); loadFindings(); NEED_LS = true; }
  if (st.running && Date.now() - (window.D_LF || 0) > 2500) { window.D_LF = Date.now(); loadFindings(); }
  D_TIMER = setTimeout(pollDiscovery, st.running ? 350 : st.monitor.on ? 1000 : 2500);
}
async function loadFindings() {
  if (!D_ST || !D_ST.mode) return;
  const v = await api('/api/validate').catch(() => null); if (!v || !v.live) return;
  const ic = { ok: '✓', warning: '!', error: '✕' };
  const items = v.results.slice().sort((a, b) => ({ error: 0, warning: 1, ok: 2 }[a.level] - { error: 0, warning: 1, ok: 2 }[b.level]));
  $('#dFindSum').innerHTML = `<span class="g">${v.summary.ok} rendben</span> · <span class="y">${v.summary.warning} figyelmeztetés</span> · <span class="r">${v.summary.error} hiba</span>`;
  $('#dFind').innerHTML = items.map(r => `<li class="${r.level}"><span class="ic">${ic[r.level]}</span><span>${esc(r.msg)}</span></li>`).join('');
}
const CH_IC = { 'device+': ['＋', 'g'], 'device-': ['－', 'r'], config: ['✎', 'y'], 'link+': ['⇄', 'g'], 'link-': ['⇸', 'r'], state: ['⚡', 'y'] };
async function loadSnapshots() {
  const list = await api('/api/discover/snapshots').catch(() => []);
  $('#dSnaps').innerHTML = list.map((m, i) => `<div class="snap ${i ? '' : 'cur'}">
      <div class="sh1"><b>${esc(m.time)}</b><span class="tag man">${esc(MODE_TXT[m.mode] || m.mode)}</span>${m.label ? `<span class="muted"> ${esc(m.label)}</span>` : ''}
        <span class="muted" style="margin-left:auto">${m.counts.devices} eszköz · ${m.counts.links} kapcsolat · ${m.counts.endpoints} végpont</span>
        <button class="ghost sm" onclick="loadSnap('${m.id}')">Megnyitás</button></div>
      ${m.prev ? (m.n_changes ? `<details ${i ? '' : 'open'}><summary>${m.n_changes} változás az előző pillanatkép óta</summary>
        ${m.changes.map((c, j) => `<div class="chg ${CH_IC[c.type][1]}" ${c.type === 'config' ? `onclick="showChange('${m.id}',${j})"` : ''}><span class="ci">${CH_IC[c.type][0]}</span>${esc(c.msg)}
          ${c.stanzas ? `<div class="st">${c.stanzas.slice(0, 6).map(([op, h]) => `<code class="${op === '+' ? 'g' : op === '-' ? 'r' : 'y'}">${op} ${esc(h)}</code>`).join(' ')}${c.stanzas.length > 6 ? ' …' : ''}</div>` : ''}</div>`).join('')}
        </details>` : '<div class="muted" style="font-size:12.5px">Nincs változás az előző pillanatkép óta.</div>') : '<div class="muted" style="font-size:12.5px">Első pillanatkép – ehhez hasonlít a következő felderítés.</div>'}
    </div>`).join('') || '<div class="muted">Még nincs pillanatkép. Minden felderítés után automatikusan készül egy.</div>';
}
window.loadSnap = async id => { await api(`/api/discover/snapshot/${id}/load`, { method: 'POST' }); toast('Pillanatkép betöltve – a Topológia és a többi fül ezt mutatja'); D_LAST_GRAPH = ''; pollDiscovery(); loadState(); };
window.showChange = async (id, j) => {
  const c = await api(`/api/discover/snapshot/${id}/change/${j}`);
  $('#modal').innerHTML = `<div class="mbox"><div class="cfg-head"><h3>${esc(c.msg)}</h3><button class="ghost" onclick="$('#modal').classList.remove('on')">Bezárás</button></div><pre class="code">${diffHtml(c.diff || [])}</pre></div>`;
  $('#modal').classList.add('on');
};
$('#modal').onclick = e => { if (e.target.id === 'modal') $('#modal').classList.remove('on'); };
initDiscovery().catch(e => console.error(e));

// ------------------------------------------------------------------ Sentinel
let SEN = null, SEEN = new Set(), SEN_FIRST = true;
const EV_TXT = e => {
  switch (e.type) {
    case 'connect': return e.service === 'decoy' ? `kapcsolódás a(z) ${e.port}-es csaliportra` : `kapcsolódás (${e.port})`;
    case 'disconnect': return 'kapcsolat bontva';
    case 'login': return `belépési kísérlet: <code>${esc(e.user)}</code> / <code>${esc(e.password)}</code>${e.success ? ' – <b style="color:#fca5a5">„sikeres” (csapda)</b>' : ''}`;
    case 'command': return `parancs: <code>${esc(e.cmd)}</code>`;
    case 'enable': return `enable jelszó: <code>${esc(e.password)}</code>`;
    case 'request': return `${esc(e.method)} <code>${esc(e.path)}</code>`;
    case 'portscan': return `<b>portszkennelés</b>: ${e.ports.join(', ')}`;
    case 'banner': return `SSH-kliens: <code>${esc(e.client)}</code>`;
    case 'blocked': return '<b style="color:#86efac">blokkolt IP – kapcsolat eldobva</b>';
    case 'block-on': return '<b style="color:#86efac">felvéve a tiltólistára</b>';
    case 'block-off': return 'törölve a tiltólistáról';
    default: return esc(e.type);
  }
};
async function pollSentinel() {
  try { SEN = await api('/api/sentinel'); } catch { return; }
  $('#senDot').classList.toggle('on', SEN.active);
  if ($('#tab-sen').classList.contains('active')) renderSentinel();
}
setInterval(pollSentinel, 1500);
function renderSentinel() {
  const s = SEN;
  $('#senStatus').innerHTML = s.online
    ? `<span style="color:#86efac">● online</span> · ${esc(s.url)} · telnet ${s.status.ports.telnet}, http ${s.status.ports.http}, ftp ${s.status.ports.ftp}, ssh ${s.status.ports.ssh}`
    : `<span style="color:#fca5a5">● nem elérhető</span> · ${esc(s.url)} – indítsd el: <code>python sentinel/honeypot.py</code>`;
  $('.sen-bar').classList.toggle('alert', s.active);
  if (document.activeElement !== $('#senThr')) { $('#senThr').value = s.threshold; }
  $('#senThrV').textContent = $('#senThr').value;
  $('#senAuto').checked = s.auto;
  $('#senSim').disabled = s.sim_running || !s.online;
  $('#senSim').textContent = s.sim_running ? '⏳ Támadás folyamatban…' : '▶ Demó támadás indítása';
  const blockedN = Object.keys(s.blocked).length;
  $('#senK').innerHTML = [['Események', s.total, 'a honeypot naplójából'], ['Támadók', s.attackers.length, 'egyedi forrás IP'],
    ['Elfogott jelszavak', s.cred_count, 'Telnet / web / FTP'], ['Blokkolt IP-k', blockedN, s.auto ? 'automatikus válasz bekapcsolva' : 'kézi válasz']]
    .map(([t, v, x], i) => `<div class="kpi ${i === 3 && blockedN ? 'ok' : i < 3 && v ? 'err' : ''}"><div class="k">${t}</div><div class="v">${v}</div><div class="s">${x}</div></div>`).join('');
  // eseményfolyam
  const evs = s.events.filter(e => e.type !== 'disconnect');
  $('#senFeed').innerHTML = evs.map(e => `<div class="ev ${e.type} ${!SEN_FIRST && !SEEN.has(e.id) ? 'new' : ''}"><span class="tm">${e.time}</span><span class="ip">${esc(e.src)}</span><span class="sv">${esc(e.service)}</span><span>${EV_TXT(e)}</span></div>`).join('')
    || '<div class="muted">Még nincs esemény. Indíts egy demó támadást, vagy csatlakozz a honeypothoz.</div>';
  evs.forEach(e => SEEN.add(e.id)); SEN_FIRST = false;
  // támadók
  $('#senAtt').innerHTML = s.attackers.map(a => {
    const b = s.blocked[a.ip], pct = Math.min(100, a.score / (s.threshold * 1.6) * 100), thr = 100 / 1.6;
    return `<div class="att ${b ? 'blocked' : ''}">
      <div class="att-h"><span class="ip">${esc(a.ip)}</span><span class="pill ${b ? 'ok' : 'err'}">${b ? '✓ blokkolva' : 'fenyegetettség ' + a.score}</span></div>
      <div class="bar"><i style="width:${pct}%"></i><b style="left:${thr}%" title="automatikus blokkolási küszöb"></b></div>
      <div class="meta">${esc(a.where)} · első: ${a.first} · utolsó: ${a.last} · ${a.events} esemény${a.blocked_hits ? ` · <b style="color:#86efac">${a.blocked_hits} eldobott próbálkozás</b>` : ''}</div>
      <div>${a.services.map(x => `<span class="chip">${x}</span>`).join('')}${a.scan.length ? '<span class="chip" style="color:#d8b4fe;border-color:#6b21a8;background:#2e1065">portszken</span>' : ''}</div>
      <details><summary>Részletek</summary>
        ${a.creds.length ? `<div>Jelszavak: ${a.creds.map(c => `<code>${esc(c.user)}:${esc(c.password)}</code>`).join(' ')}</div>` : ''}
        ${a.commands.length ? `<div>Parancsok: ${a.commands.map(c => `<code>${esc(c)}</code>`).join(' ')}</div>` : ''}
        ${a.paths.length ? `<div>Webes útvonalak: ${a.paths.map(c => `<code>${esc(c)}</code>`).join(' ')}</div>` : ''}
      </details>
      <div class="btns">${b ? `<button class="ghost" onclick="senUnblock('${a.ip}')">Feloldás</button>` :
        `<button class="danger-btn" onclick="senBlock('${a.ip}','firewall')">Tiltás generálása</button>` +
        (a.ports.length ? `<select id="q-${a.ip.replace(/\W/g, '')}">${a.ports.map(p => `<option>${p}</option>`).join('')}</select><button class="ghost" onclick="senBlock('${a.ip}','quarantine')">Port karanténba (VLAN 90)</button>` : '')}</div>
    </div>`;
  }).join('') || '<div class="muted">Nincs támadó.</div>';
  // válaszok
  const bl = Object.values(s.blocked);
  $('#senResp').innerHTML = bl.length ? bl.map(r => `<div class="resp"><h4>${esc(r.ip)} <span class="tag ${r.auto ? 'auto' : 'man'}">${r.auto ? 'AUTOMATIKUS' : 'KÉZI'}</span>
      <span class="muted" style="font-weight:400"> · ${r.time} · ${esc(r.where)} · ${r.mode === 'quarantine' ? 'karantén' : 'tiltás'}</span></h4>
      ${Object.entries(r.commands).map(([d, c]) => `<div class="muted" style="margin-top:6px">${d}: <button class="ghost" style="padding:2px 10px" onclick='navigator.clipboard.writeText(${JSON.stringify(c.join('\n'))});toast("${d} parancsai a vágólapon")'>Másolás</button></div><pre class="code">${hl(c.join('\n'))}</pre>`).join('')}
      <div class="muted" style="font-size:12px">A honeypot a tiltólista alapján azonnal eldobja az IP-cím további kapcsolatait.</div></div>`).join('') : '<span class="muted">Még nincs blokkolt támadó.</span>';
  $('#senCreds').innerHTML = '<tr><th>Szolgáltatás</th><th>Felhasználó</th><th>Jelszó</th></tr>' +
    (s.creds.map(c => `<tr><td>${esc(c.service)}</td><td class="mono">${esc(c.user)}</td><td class="mono">${esc(c.password)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">–</td></tr>');
}
window.senBlock = async (ip, mode) => {
  const sel = $('#q-' + ip.replace(/\W/g, ''));
  const r = await api('/api/sentinel/block', { method: 'POST', body: JSON.stringify({ ip, mode, port: sel ? sel.value : null }) });
  toast(`${ip} blokkolva – ${Object.keys(r.commands).join(', ')} parancsai elkészültek`); pollSentinel();
};
window.senUnblock = async ip => { await api('/api/sentinel/unblock', { method: 'POST', body: JSON.stringify({ ip }) }); toast(`${ip} feloldva`); pollSentinel(); };
$('#senAuto').onchange = () => api('/api/sentinel/settings', { method: 'POST', body: JSON.stringify({ auto: $('#senAuto').checked }) });
$('#senThr').oninput = () => $('#senThrV').textContent = $('#senThr').value;
$('#senThr').onchange = () => api('/api/sentinel/settings', { method: 'POST', body: JSON.stringify({ threshold: +$('#senThr').value }) });
$('#senSim').onclick = async () => { try { await api('/api/sentinel/simulate', { method: 'POST' }); toast('Demó támadás elindítva'); } catch (e) { toast(e.message, true); } };
$('#senReset').onclick = async () => { await api('/api/sentinel/reset', { method: 'POST' }); SEEN.clear(); SEN_FIRST = true; toast('Események törölve'); pollSentinel(); };
