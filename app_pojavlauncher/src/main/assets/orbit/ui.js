'use strict';
// The launcher's screen. OrbitApp (OrbitHome.java) is the phone's side: every call returns at once, slow answers come back
// through orbitEvent(name, data). Text from mods and servers only ever goes in with textContent.
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const icon = id => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#' + id); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; };
const app = window.OrbitApp, call = (name, ...a) => { try { return app[name](...a); } catch (e) { console.warn(name, e.message); return null; } };
let S = JSON.parse(call('state') || '{}'), mods = null, page = 'play', scene = null, tasks = [];

// ---------------------------------------------------------------- toast and sheet
let toastT = 0;
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), Math.max(2600, t.length * 60)); };
const sheet = $('#sheet');
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
function open(title, text, rows = [], buttons = []) {
  const box = $('#sheetIn'); box.replaceChildren(make('h2', '', title)); if (text) box.append(make('p', '', text));
  if (rows.length) { const l = make('div', 'rows'); rows.forEach(r => l.append(row({ ...r, tap: () => { sheet.close(); r.tap(); } }))); box.append(l); }
  if (buttons.length) { const l = make('div', 'two'); buttons.forEach(([t, f, yes]) => { const b = make('button', yes ? 'yes' : '', t); b.type = 'button'; b.onclick = () => { sheet.close(); f?.(); }; l.append(b); }); box.append(l); }
  if (!sheet.open) sheet.showModal(); sheet.focus(); sheet.scrollTop = 0;
}
const ask = (title, text, yes, f) => open(title, text, [], [['Cancel'], [yes, f, true]]);

// ---------------------------------------------------------------- rows
function row({ name, info, tap, sel, end }) {
  const r = make(tap ? 'button' : 'div', 'row' + (sel ? ' sel' : '')), d = make('div'); if (tap) { r.type = 'button'; r.onclick = tap; }
  d.append(make('b', '', name)); if (info) d.append(make('small', '', info)); r.append(d, ...(end ? [end] : tap ? [icon('i-go')] : [])); return r;
}
const pref = (key, or) => S.prefs?.[key] ?? or;
const setPref = (key, v) => { S.prefs[key] = v; call('setPref', key, JSON.stringify(v)); };
function toggle(name, info, on, change) {
  const s = make('span', 'sw'), r = row({ name, info, end: s, tap: () => { const v = r.getAttribute('aria-checked') !== 'true'; r.setAttribute('aria-checked', v); change(v); } });
  r.setAttribute('role', 'switch'); r.setAttribute('aria-checked', !!on); return r;
}
const prefSwitch = (key, or, name, info, after) => toggle(name, info, pref(key, or), v => { setPref(key, v); after?.(v); });
function slider(name, info, v, min, max, step, unit, change) {
  const out = make('output'), i = make('input'), r = row({ name, info, end: out }); r.classList.add('wide');
  Object.assign(i, { type: 'range', min, max, step, value: v }); i.setAttribute('aria-label', name);
  const show = () => { out.textContent = unit(+i.value); i.style.setProperty('--at', (i.value - min) / (max - min) * 100 + '%'); };
  // a thumb that lands on a slider while the page is being scrolled must not change it
  let from, up; const lift = scroll => { if (from && scroll) from.scroll = true; if (from?.scroll) { i.value = from.v; show(); } clearTimeout(up); up = setTimeout(() => from = null, 150); };
  i.onpointerdown = e => { clearTimeout(up); from = { x: e.clientX, y: e.clientY, v: i.value }; };
  i.onpointermove = e => { if (from && !from.slide && !from.scroll) { const x = Math.abs(e.clientX - from.x), y = Math.abs(e.clientY - from.y); if (x > 8 || y > 8) from[y > x ? 'scroll' : 'slide'] = true; } };
  i.onpointerup = () => lift(false); i.onpointercancel = () => lift(true);
  i.oninput = show; i.onchange = () => { if (from?.scroll) { i.value = from.v; show(); } else change(+i.value); }; show(); r.append(i); return r;
}
function choice(name, info, options, now, change) {
  const c = make('span', 'choice'), t = make('span', '', options.find(o => o[0] === now)?.[1] ?? ''); c.append(t, icon('i-down'));
  return row({ name, info, end: c, tap: () => open(name, info, options.map(([v, n, d]) => ({ name: n, info: d, sel: v === now, end: make('span'), tap: () => { now = v; t.textContent = n; change(v); } }))) });
}
const fill = (id, ...rows) => $(id).replaceChildren(...rows.filter(Boolean));

// ---------------------------------------------------------------- play
const current = () => S.instances?.find(i => i.key === S.current);
const who = () => S.accounts?.find(a => a.on);
const orbitPack = () => S.instances?.some(i => /orbit/i.test(i.name));
function drawPlay() {
  const i = current(), a = who();
  $('#insName').textContent = i ? i.name : 'Minecraft'; $('#insInfo').textContent = i ? [i.version, i.mods ? i.mods + ' mods' : ''].filter(Boolean).join(' · ') : 'No instance yet';
  $('#whoName').textContent = a ? a.name : 'Sign in'; $('#face').src = 'face.png?' + encodeURIComponent(a ? a.name : '');
  const rest = (S.instances || []).filter(x => x.key !== S.current).slice(0, 4);
  $('#others').replaceChildren(...rest.map(x => { const b = make('button', '', x.name); b.type = 'button'; b.onclick = () => choose(x.key); return b; }));
  const first = !orbitPack(), busy = tasks.length > 0;
  $('#goText').textContent = !a ? 'Sign in' : first ? 'Get the Orbit pack' : 'Play';
  $('#goInfo').textContent = !a ? 'With your Microsoft account' : first ? 'Minecraft 1.21.11, tuned for phones' : `${a.name} · ${S.renderer || 'OpenGL'}`;
  $('#go').disabled = busy;
}
function choose(key) { S.current = key; call('select', key); mods = null; drawPlay(); drawTune(); }
$('#go').onclick = () => {
  if (!who()) return call('addAccount');
  if (!orbitPack()) return call('getPack');
  const sodium = mods?.some(m => m.on && m.id === 'sodium');
  call('play', !!sodium);
};
$('#pick').onclick = () => open('Instances', 'Each one has its own mods, worlds and settings.', [
  ...(S.instances || []).map(i => ({ name: i.name, info: [i.version, i.mods ? i.mods + ' mods' : ''].filter(Boolean).join(' · '), sel: i.key === S.current, end: make('span'), tap: () => choose(i.key) })),
], [['Edit', () => call('editInstance')], ['New', () => newInstance(), true]]);
const newInstance = () => open('New instance', '', [
  { name: 'Orbit pack', info: 'Minecraft 1.21.11 with everything set up for phones', tap: () => call('getPack') },
  { name: 'Another version or modpack', info: 'Vanilla, Fabric, Forge, or a modpack from Modrinth', tap: () => call('newInstance') },
  { name: 'Import from Mojo or Pojav', info: 'Brings your worlds, mods and buttons over', tap: importOther },
]);
$('#who').onclick = () => { if (!S.accounts?.length) return call('addAccount'); open('Accounts', '', S.accounts.map(a => ({ name: a.name, info: a.online ? 'Microsoft' : 'Offline', sel: a.on, end: make('span'), tap: () => { S.accounts.forEach(x => { x.on = x === a; }); call('selectAccount', a.name); drawPlay(); skin(); } })), [['Remove', () => { const a = who(); if (a) ask(`Remove ${a.name}?`, 'Only from this device. Your Minecraft account stays as it is.', 'Remove', () => call('removeAccount', a.name)); }], ['Add', () => call('addAccount'), true]]); };
const importOther = () => ask('Import from another launcher', 'Copies profiles from MojoLauncher, PojavLauncher or Amethyst into Orbit: mods, packs, worlds, servers, settings and your on-screen buttons. Nothing is changed over there, and accounts are not copied. In the next screen, open the menu and pick the other launcher.', 'Pick folder', () => call('importOther'));
function drawTasks() {
  const box = $('#tasks'); box.hidden = !tasks.length;
  box.replaceChildren(...tasks.map(t => { const d = make('div', 'task', t.text || 'Working'), i = make('i'); i.style.setProperty('--p', Math.max(3, Math.min(100, t.pct < 0 ? 30 : t.pct)) + '%'); d.append(i); return d; })); $('#go').disabled = tasks.length > 0;
}

// ---------------------------------------------------------------- mods
let seg = 'here', query = '', searchT = 0, found = 0;
const LEVEL = { ok: ['', 'Safe'], check: ['check', 'Check server'], risk: ['risk', 'Ban risk'] };
const picture = (src, name) => { if (!src) return make('span', 'none', (name || '?')[0].toUpperCase()); const i = make('img'); i.src = src; i.alt = ''; i.loading = 'lazy'; i.onerror = () => i.replaceWith(make('span', 'none', (name || '?')[0].toUpperCase())); return i; };
function drawMods() {
  const list = $('#modList'); $('#modSearch').placeholder = seg === 'here' ? 'Search installed mods' : 'Search Modrinth';
  if (seg === 'get') return search();
  if (!mods) { $('#modCount').textContent = 'Reading your mods'; list.replaceChildren(); return call('listMods'); }
  const on = mods.filter(m => m.on).length; $('#modCount').textContent = mods.length ? `${on} on, ${mods.length - on} off in ${current()?.name || 'this instance'}` : '';
  const q = query.toLowerCase(), some = mods.filter(m => !q || (m.name + ' ' + m.id).toLowerCase().includes(q));
  if (!some.length) return list.replaceChildren(make('p', 'empty', mods.length ? 'No mod with that name.' : 'No mods here yet. Look on Modrinth.'));
  list.replaceChildren(...some.map(m => {
    const c = make('div', 'mod' + (m.on ? '' : ' off')), d = make('div'), s = make('small'), b = make('button', 'sw'), safe = typeof modSafety === 'function' ? modSafety(m.id, m.name) : null, l = LEVEL[safe?.level || safe];
    if (l) s.append(make('span', 'tag ' + l[0], l[1])); s.append(m.version || ''); d.append(make('b', '', m.name), s);
    b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', m.on); b.setAttribute('aria-label', m.name);
    b.onclick = () => { m.on = !m.on; b.setAttribute('aria-checked', m.on); c.classList.toggle('off', !m.on); const file = call('setMod', m.file, m.on); if (file) m.file = file; else { m.on = !m.on; drawMods(); toast('That file could not be changed.'); } $('#modCount').textContent = `${mods.filter(x => x.on).length} on, ${mods.filter(x => !x.on).length} off in ${current()?.name}`; };
    d.onclick = () => open(m.name, m.about || m.file, [], [['Delete', () => ask(`Delete ${m.name}?`, 'The file is removed from this instance. You can get it again from Modrinth.', 'Delete', () => { if (call('deleteMod', m.file)) { mods.splice(mods.indexOf(m), 1); drawMods(); } })], ['Close', null, true]]);
    c.append(picture(m.icon, m.name), d, b); return c;
  }));
}
const API = 'https://api.modrinth.com/v2', get = async u => { const r = await fetch(API + u); if (!r.ok) throw new Error('Modrinth answered ' + r.status); return r.json(); };
async function search() {
  const n = ++found, list = $('#modList'), v = current()?.mc; $('#modCount').textContent = v ? `For Minecraft ${v}, Fabric` : '';
  if (!v || !current().fabric) return list.replaceChildren(make('p', 'empty', 'Pick a Fabric instance on the Play page first.'));
  list.replaceChildren(make('p', 'empty', 'Looking on Modrinth'));
  try {
    const f = JSON.stringify([['project_type:mod'], ['categories:fabric'], [`versions:${v}`], ['client_side:required', 'client_side:optional']]);
    const r = await get(`/search?limit=40&index=${query ? 'relevance' : 'downloads'}&query=${encodeURIComponent(query)}&facets=${encodeURIComponent(f)}`); if (n !== found) return;
    if (!r.hits.length) return list.replaceChildren(make('p', 'empty', 'Nothing found for this version.'));
    list.replaceChildren(...r.hits.map(h => {
      const c = make('div', 'mod'), d = make('div'), have = mods?.some(m => m.id === h.slug || m.name.toLowerCase() === h.title.toLowerCase()), b = make('button', 'get', have ? 'Added' : 'Get');
      d.append(make('b', '', h.title), make('small', '', h.description)); b.type = 'button'; b.disabled = !!have;
      b.onclick = () => { const said = typeof modWarning === 'function' && modWarning(h.slug, h.title), why = said && !said.startsWith('Does not work with VulkanMod') ? said : null, go = () => { b.disabled = true; b.textContent = 'Adding'; install(h, v).then(() => { b.textContent = 'Added'; }, e => { b.disabled = false; b.textContent = 'Get'; toast(e.message); }); };
        const phone = /^(sodium|iris|nvidium|vulkanmod|distanthorizons|voxy)$/.test(h.slug) ? 'Not made for phones: it can crash the game or show wrong pictures here.' : null; phone || why ? ask(h.title, phone || why, 'Add anyway', go) : go(); };
      c.append(picture(h.icon_url, h.title), d, b); return c;
    }));
  } catch (e) { if (n === found) list.replaceChildren(make('p', 'empty', navigator.onLine === false ? 'No internet.' : 'Modrinth cannot be reached right now.')); }
}
/** The newest file for this version and everything it needs; the phone checks each file's SHA-512 before it goes in. */
async function install(hit, v) {
  const files = [], seen = new Set(), q = `loaders=${encodeURIComponent('["fabric"]')}&game_versions=${encodeURIComponent(JSON.stringify([v]))}`;
  const add = async (id, needed) => {
    if (seen.has(id)) return; seen.add(id); if (needed) { const p = await get(`/project/${id}`); if (mods?.some(m => m.id === p.slug || m.id === p.slug.replace(/-/g, '_') || m.name.toLowerCase() === p.title.toLowerCase())) return; }
    const all = await get(`/project/${id}/version?${q}`), best = all.find(x => x.version_type === 'release') || all[0]; if (!best) throw new Error('No file for Minecraft ' + v);
    const f = best.files.find(x => x.primary) || best.files[0]; files.push({ url: f.url, name: f.filename, sha512: f.hashes.sha512 });
    for (const d of best.dependencies) if (d.dependency_type === 'required' && d.project_id) await add(d.project_id, true);
  };
  await add(hit.project_id, false);
  const r = await new Promise(ok => { const id = 'i' + Date.now() + Math.random(); waiting.set(id, ok); call('installMods', id, JSON.stringify(files)); });
  if (r.error) throw new Error(r.error); mods = null; call('listMods'); toast(files.length > 1 ? `${hit.title} and ${files.length - 1} more it needs are in.` : `${hit.title} is in.`);
}
const waiting = new Map();
$$('#modSeg button').forEach(b => { b.onclick = () => { seg = b.dataset.v; $$('#modSeg button').forEach(x => x.setAttribute('aria-selected', x === b)); query = $('#modSearch').value = ''; drawMods(); }; });
$('#modSearch').oninput = e => { query = e.target.value.trim(); clearTimeout(searchT); searchT = setTimeout(drawMods, seg === 'here' ? 60 : 350); };

// ---------------------------------------------------------------- tune
const TIERS = ['Low end', 'Mid range', 'Upper mid range', 'Flagship'];
const PICTURES = [['auto', 'Automatic', 'Only gets smaller while the frame rate is under its goal'], ['1', 'Full', 'Sharpest'], ['0.8', '80%'], ['0.65', '65%'], ['0.5', '50%', 'Fastest']];
function drawTune() {
  const d = S.device || {}, o = S.options || {}, m = S.mobile || {};
  $('#device').textContent = [TIERS[d.tier], d.ram && Math.round(d.ram / 1024) + ' GB memory', d.cores && d.cores + ' cores', d.hz && Math.round(d.hz) + ' Hz'].filter(Boolean).join(' · ');
  $$('[data-opt]').forEach(b => b.classList.toggle('on', b.dataset.opt === S.preset && b.classList.contains('tap')));
  const opt = (k, v) => { o[k] = v; call('setOption', k, String(v)); }, mob = (k, v) => { m[k] = v; call('setMobile', k, String(v)); };
  drawLast(o, m, d, opt, mob);
  fill('#tuneMain',
    slider('Render distance', 'The strongest setting for frame rate', +(o.renderDistance ?? 8), 2, 16, 1, v => v + ' chunks', v => opt('renderDistance', v)),
    slider('Frame rate goal', 'Orbit works to hold this', +(m.goal || Math.min(120, Math.round(d.hz || 60))), 30, Math.max(60, Math.round(d.hz || 60)), 5, v => v + ' FPS', v => { mob('goal', v); opt('maxFps', v); }));
  fill('#tuneGame',
    choice('World picture', 'The world in fewer pixels. The HUD and text stay sharp.', PICTURES, m.picture ?? 'auto', v => mob('picture', v)),
    toggle('Lighter crowds', 'Far mobs and floods of particles step back while the game is under its goal', (m.load ?? 'true') !== 'false', v => mob('load', v)),
    toggle('Quick reactions', 'At most one finished picture waits for the screen', (m['low-latency'] ?? 'true') !== 'false', v => mob('low-latency', v)),
    toggle('Heat guard', 'Steps back a little before the phone gets hot and slows itself down', (m.heat ?? 'true') !== 'false', v => mob('heat', v)),
    toggle('Lighter HUD', 'Hearts, hotbar and chat are drawn 30 times a second, and at once when your slot or hearts change', (m.hud ?? '30') !== '0', v => mob('hud', v ? 30 : 0)));
  fill('#tuneDevice',
    slider('Memory', 'Too much makes Android close the game', pref('allocation', 2048), 512, Math.max(1536, Math.min(6144, (d.ram || 4096) - 1536)), 128, v => (v / 1024).toFixed(1) + ' GB', v => setPref('allocation', v)),
    slider('Screen resolution', 'Everything, with the HUD. Try World picture first.', pref('resolutionRatio', 100), 30, 100, 5, v => v + '%', v => setPref('resolutionRatio', v)),
    S.renderers?.length ? choice('Renderer', 'MobileGlues suits most phones', S.renderers.map(r => [r.id, r.name, r.info]), S.rendererId, v => { S.rendererId = v; S.renderer = S.renderers.find(r => r.id === v).name; call('setRenderer', v); drawPlay(); }) : null,
    prefSwitch('lowLatency', true, 'Low-latency mode', 'Keeps Wi-Fi awake, uses the fastest screen speed and skips picture processing'),
    prefSwitch('perfHint', true, 'Processor boost', 'Tells Android how fast frames must be, so it raises the clock in time (Android 12 and newer)'),
    prefSwitch('alternate_surface', true, 'Direct screen', 'One step less between the game and the screen. Turn off if the picture is wrong.'),
    prefSwitch('force_vsync', false, 'VSync', 'No tearing, but slower reactions'),
    prefSwitch('sustainedPerformance', false, 'Steady speed', 'A lower top speed that does not drop when the phone gets hot. For long sessions.'),
    prefSwitch('bigCoreAffinity', false, 'Fast cores only', 'Helps some phones, slows others. Try it.'),
    row({ name: 'Free up memory', info: 'Asks Android to close other apps in the background', tap: () => call('freeRam') }));
}
/** What the last game tells, and the one change that would help most: [text, button, what it does]. */
function advice(l, chunks) {
  const to = [120, 90, 60, 45].find(f => f < l.goal) || 30, late = l.fps < l.goal * .85;
  if (l.heat >= 2 && l.goal > 60) return [`Your phone got hot. A goal of ${to} FPS stays steady for longer.`, `Set ${to} FPS`, { goal: to }];
  if (late && chunks > 3) return [`Its goal was ${l.goal}. A shorter render distance helps the most.`, `Set ${Math.max(3, chunks - 2)} chunks`, { chunks: Math.max(3, chunks - 2) }];
  if (late && l.goal > 45) return [`Its goal was ${l.goal}. A goal of ${to} FPS would feel steadier.`, `Set ${to} FPS`, { goal: to }];
  if (!late && l.low >= l.goal * .8 && l.picture >= 98 && !l.heat && chunks < 10) return ['There is room to spare. You could see further.', `Set ${chunks + 2} chunks`, { chunks: chunks + 2 }];
  return [l.heat ? 'Your phone got warm, so Orbit stepped back a little.' : late ? '' : 'It ran well. Nothing to change.', null, null];
}
function drawLast(o, m, d, opt, mob) {
  const l = S.last, box = $('#last'); box.hidden = !l?.fps; if (!l?.fps) return;
  const done = localStorage.getItem('lastDone') === String(l.at), [text, name, change] = advice(l, +(o.renderDistance ?? 8)), b = $('#lastDo'), min = Math.round(l.minutes);
  $('#lastText').textContent = `${l.fps} FPS, ${l.low} in the slowest moments${min ? `, ${min} minute${min === 1 ? '' : 's'}` : ''}. ${done ? 'Changed. Play again to see the difference.' : text}`;
  b.hidden = done || !name; b.textContent = name || '';
  b.onclick = () => { if (change.goal) { mob('goal', change.goal); opt('maxFps', change.goal); } if (change.chunks) opt('renderDistance', change.chunks); localStorage.setItem('lastDone', l.at); drawTune(); };
}
$$('.fold').forEach(b => { b.onclick = () => { const on = b.getAttribute('aria-expanded') !== 'true', e = $('#' + b.dataset.fold); b.setAttribute('aria-expanded', on); $('span', b).textContent = on ? 'Fewer options' : 'More options'; e.hidden = !on; if (on) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });
$$('[data-opt]').forEach(b => { b.onclick = () => { S.preset = b.dataset.opt; const r = JSON.parse(call('optimize', b.dataset.opt) || 'null'); if (r) { S = { ...r.state, preset: S.preset }; toast(r.text); } drawTune(); }; });

// ---------------------------------------------------------------- controls
const LAYOUTS = { 'orbit_simple.json': 'A stick, jump, sneak, hit and use. The rest is under More.', 'orbit_wasd.json': 'Everything on the screen, W A S D to move', 'default.json': 'Everything on the screen, a stick to move' };
function drawControls() {
  const gyro = pref('enableGyro', false), pct = v => v + '%', order = Object.keys(LAYOUTS), at = l => (order.indexOf(l.file) + 9) % 9;
  fill('#ctlMain',
    S.layouts?.length ? choice('Buttons', 'What is on the screen while you play', [...S.layouts].sort((a, b) => (order.includes(b.file) - order.includes(a.file)) || at(a) - at(b)).map(l => [l.file, l.name, LAYOUTS[l.file]]), S.layout, v => { S.layout = v; call('setLayout', v); }) : null,
    slider('Button size', '', pref('buttonscale', 100), 80, 250, 5, pct, v => setPref('buttonscale', v)),
    row({ name: 'Move buttons', info: 'Drag them where your thumbs are', tap: () => call('editControls') }),
    prefSwitch('enableGyro', false, 'Gyro aim', 'Turn the phone to aim', () => drawControls()),
    gyro ? slider('Gyro speed', '', pref('gyroSensX', 100), 10, 300, 5, pct, v => { setPref('gyroSensX', v); setPref('gyroSensY', v); }) : null);
  fill('#ctlTouch',
    slider('Hold to break', 'How long a touch counts as a hold', pref('timeLongPressTrigger', 300), 100, 1000, 10, v => v + ' ms', v => setPref('timeLongPressTrigger', v)),
    prefSwitch('snapTap', true, 'Last key wins', 'Pressing the opposite direction lets go of the one you hold'),
    prefSwitch('fastTouch', true, 'Fast touch', 'Touches go to the game at once instead of waiting for the next screen update'),
    prefSwitch('disableGestures', false, 'Only buttons', 'No tap to place or hold to break on the world itself'),
    prefSwitch('phoneHud', true, 'Phone overlay', 'Clicks a second, battery and heat in the corner'));
  $('#gyroHead').hidden = $('#ctlGyro').hidden = !gyro;
  fill('#ctlGyro',
    slider('Up and down', 'On its own, if you want it slower or faster than left and right', pref('gyroSensY', 100), 10, 300, 5, pct, v => setPref('gyroSensY', v)), slider('Deadzone', 'Ignores shaky hands', pref('gyroDeadzone', 0), 0, 50, 1, v => v, v => setPref('gyroDeadzone', v)),
    prefSwitch('gyroSmoothing', true, 'Smoothing', 'Off reacts quicker, on is steadier'), prefSwitch('gyroTouchToAim', false, 'Touch to aim', 'Only aims while a finger is on the screen'), prefSwitch('gyroFlickBoost', false, 'Flick boost', 'Fast turns go up to 1.8 times further'));
  fill('#ctlKeys',
    row({ name: 'Gamepad', info: 'Choose what each button does', tap: () => call('gamepad') }),
    row({ name: 'Reset keys', info: 'If a button does nothing or the wrong thing', tap: () => ask('Reset keys?', 'Minecraft\'s own keys come back and mods lose theirs, so every on-screen button works. Zoom stays on C and free look on V.', 'Reset', () => toast(call('plainKeys') ? 'Keys are back to normal.' : 'Start this instance once, then try again.')) }));
}

// ---------------------------------------------------------------- more
function drawMore() {
  $('#version').textContent = `Orbit ${S.version || ''}`;
  fill('#moreA',
    row({ name: 'Check for updates', tap: () => call('update') }), row({ name: 'New instance', info: 'Other versions, modpacks, or your old launcher', tap: newInstance }),
    row({ name: 'Game folder', info: 'Worlds, packs and screenshots', tap: () => call('files') }), row({ name: 'Run a .jar installer', info: 'Forge, OptiFine and others', tap: () => call('installJar') }),
    row({ name: 'All settings', info: 'Java, video, controls and experimental', tap: () => call('settings') }));
  fill('#moreB',
    row({ name: 'Share the log', info: 'Send this when something breaks', tap: () => call('shareLog') }), row({ name: 'Website', info: 'orbitmc.netlify.app', tap: () => call('open', 'https://orbitmc.netlify.app') }), row({ name: 'Source code', info: 'LGPL-3.0', tap: () => call('open', 'https://github.com/nxtltxkiller/orbit-android') }));
}

// ---------------------------------------------------------------- pages
const DRAW = { play: drawPlay, mods: drawMods, tune: drawTune, controls: drawControls, more: drawMore };
function go(p) {
  page = p; $$('.page').forEach(e => { e.hidden = e.id !== 'p-' + p; }); $$('#nav button').forEach(b => b.dataset.page === p ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  document.documentElement.classList.toggle('deep', p !== 'play'); DRAW[p](); if (scene) p === 'play' && !document.hidden ? scene.go() : scene.stop();
}
$$('#nav button').forEach(b => { b.onclick = () => { if (b.dataset.page === page) $('#p-' + page).scrollTo({ top: 0, behavior: 'smooth' }); else go(b.dataset.page); }; });
/** Android's back: closes the sheet, then goes to Play. False = leave the app. */
window.orbitBack = () => { if (sheet.open) { sheet.close(); return true; } if (page !== 'play') { go('play'); return true; } return false; };
window.orbitEvent = (name, data) => {
  if (name === 'state') { S = { ...data, preset: S.preset }; mods = page === 'mods' ? mods : null; DRAW[page](); if (page !== 'play') drawPlay(); skin(); }
  else if (name === 'tasks') { const had = tasks.length; tasks = data; drawTasks(); if (had && !tasks.length) { S = { ...JSON.parse(call('state')), preset: S.preset }; mods = null; DRAW[page](); drawPlay(); } }
  else if (name === 'mods') { mods = data; if (page === 'mods') drawMods(); }
  else if (name === 'done') { waiting.get(data.id)?.(data); waiting.delete(data.id); }
  else if (name === 'toast') toast(data);
  else if (name === 'show') { if (scene) data && page === 'play' ? scene.go() : scene.stop(); }
};

// ---------------------------------------------------------------- the 3D player
let worn = '';
const skin = () => { const a = who()?.name || ''; if (scene && a !== worn) { worn = a; scene.skin('skin.png?' + encodeURIComponent(a)).catch(() => {}); } };
const layout = (w, h) => w > h && h <= 560 ? { x: .42, y: .06, dist: 150, px: .72, py: .42, size: .46 } : w > h ? { x: .40, y: .02, dist: 168, px: .70, py: .42, size: .48 } : { x: .02, y: .30, dist: w / h < .6 ? 214 : 190, px: .36, py: .66, size: w / h < .6 ? .24 : .30 };
addEventListener('DOMContentLoaded', () => {
  go('play'); worn = who()?.name || '';
  try { scene = OrbitScene.start($('#scene'), { pad: $('#spin'), skin: 'skin.png?' + encodeURIComponent(worn), home: -.42, layout, every: [60, 30, 16, 14][S.device?.tier ?? 3], glass: $$('[data-glass]') }); } catch (e) { console.warn(e.message); }
  if (scene) { scene.go(); scene.ready.then(() => { $('#stage').classList.add('on'); document.documentElement.classList.add('gl-glass'); }).catch(() => {}); }
  document.addEventListener('visibilitychange', () => { if (scene) !document.hidden && page === 'play' ? scene.go() : scene.stop(); });
  tasks = JSON.parse(call('tasks') || '[]'); drawTasks(); call('ready');
});
