/* 面板版面與資料更新。左、中、右三欄的比例、面板位置、文字大小都記在這台電腦的瀏覽器。 */
(function () {
    const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
    const query = new URLSearchParams(location.search);
    // side：桌面程式的左、右兩個視窗各自只顯示一欄；沒有 side 就是單一視窗三欄
    const side = { left: 'l', right: 'r' }[query.get('side')], COLS = side ? 'lr' : 'lcr';
    const deck = $('#deck'), KEY = side ? 'sc-telemetry-wide-split' : 'sc-telemetry-wide';
    document.body.classList.toggle('side', !!side); document.body.dataset.side = side || '';

    const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

    /* ---------- 面板內容 ---------- */
    const stat = (k, label, unit = '') => `<div class="stat"><span>${label}</span><b data-t="${k}">—</b><small>${unit}</small></div>`;
    const meter = (k, label) => `<div class="meter" data-m="${k}"><span>${label}</span><b>—</b><div class="track"><i></i></div></div>`;
    const light = (k, label) => { const t = SWITCH[k] ? 'button' : 'div'; return `<${t} class="light off" data-l="${k}"><span>${label}</span><em>—</em></${t}>`; };
    // 遊戲允許切換的系統，燈號本身就是開關
    const SWITCH = { 'p.powerplants': 'v_power_toggle', 'p.engines': 'v_power_toggle_thrusters', 'p.weapons': 'v_power_toggle_weapons', 'p.shield_generators': 'v_power_toggle_shields', 's.ifcs_coupled': 'v_ifcs_vector_decoupling_toggle', 's.ifcs_g_safe': 'v_ifcs_toggle_gforce_safety', 's.ifcs_esp': 'v_ifcs_toggle_esp', 's.ifcs_gravity_compensation': 'v_ifcs_gravity_compensation_toggle', 's.ifcs_speed_limiter': 'v_ifcs_speed_limiter_toggle', 's.ifcs_cruise_mode': 'v_ifcs_throttle_swap_mode', 's.ifcs_proximity_assist': 'v_ifcs_proximity_assist_toggle' };
    const lights = (p, o) => `<div class="lights">${Object.entries(o).map(([k, v]) => light(p + k, v)).join('')}</div>`;
    const WARN = { hit: '受擊', misl: '飛彈', shld: '護盾', pwr: '電力', cool: '冷卻', thr: '推進', wpn: '武器', qdrv: '量子', radr: '雷達', prox: '接近' };
    const POWER = { powerplants: '電源', engines: '引擎', weapons: '武器', shield_generators: '護盾', coolers: '冷卻', sensors: '感測', life_support: '維生', gravity_generators: '重力' };
    const ASSIST = { ifcs_coupled: '耦合', ifcs_g_safe: 'G 力保護', ifcs_esp: 'ESP', ifcs_gravity_compensation: '重力補償', ifcs_speed_limiter: '限速', ifcs_cruise_mode: '巡航', ifcs_proximity_assist: '接近輔助' };
    const PANELS = {
        speed: ['速度', `<div class="big"><span data-t="speed">—</span><small>m/s</small></div><div><canvas class="spark" id="spark"></canvas><div class="cap"><span>近 60 秒</span><span data-t="peak"></span></div></div>${meter('boost', '加力儲量')}`, 'l'],
        nav: ['姿態', `<div class="stats">${stat('alt', '高度', '')}${stat('vsi', '升降率', 'm/s')}${stat('hdg', '航向', '°')}${stat('g', 'G 力', 'G')}${stat('gmax', '最大 G', 'G')}${stat('atm', '大氣密度', 'kg/m³')}</div>`, 'l'],
        fuel: ['燃料', meter('h2', '氫燃料') + meter('qf', '量子燃料'), 'l'],
        crew: ['人員', `${meter('hp', '生命')}${meter('o2', '血氧')}${meter('food', '飽食')}${meter('water', '水分')}<div class="stats">${stat('hr', '心率', 'bpm')}${stat('temp', '體溫', '°C')}${stat('ext', '外部溫度', '°C')}${stat('air', '空氣')}</div>`, 'l'],
        ship: ['', `<canvas id="holo" aria-label="飛船全像圖，可拖曳旋轉"></canvas><div class="name"><b data-t="ship">等待遊戲資料</b><span data-t="shipsub"></span></div><div class="tags"><span class="tag" id="mode"></span><span class="tag" id="gear"></span><span class="tag" id="door"></span></div><div class="hull">${meter('hull', '船體')}${meter('shield', '護盾總量')}</div>`, 'c'],
        body: ['人物與裝備', `<div class="figure"><canvas id="figure" aria-label="人物全像圖，可拖曳旋轉、滾輪縮放"></canvas></div><div class="wear"><div class="guns" id="wear"></div><p class="note" id="wearmsg"></p></div>`, 'l'],
        warn: ['警示', lights('a.', WARN), 'c'],
        qt: ['量子航行', `<div class="stats">${stat('qstate', '狀態')}${stat('qdest', '目的地')}${stat('qeta', '預計抵達')}${stat('qdist', '剩餘距離')}</div>${meter('spool', '充能')}${meter('calib', '校準')}`, 'c'],
        guns: ['武器', `<div class="guns" id="guns"></div><div class="stats">${stat('decoy', '熱誘彈')}${stat('noise', '干擾彈')}${stat('gimbal', '萬向節')}</div>`, 'r'],
        power: ['系統電源', lights('p.', POWER), 'r'],
        assist: ['飛行輔助', lights('s.', ASSIST), 'r'],
        job: ['合約', `<div class="text"><b data-t="job">沒有追蹤中的合約</b><p data-t="goal"></p><span data-t="jobsub"></span></div>`, 'r'],
        act: ['操作', '<div id="act"></div>', 'r'],
        perf: ['效能', `<div class="stats">${stat('fps', 'FPS')}${stat('ft', '影格時間', 'ms')}${stat('cpu', '主執行緒', 'ms')}${stat('gpu', 'GPU', 'ms')}${stat('ping', '延遲', 'ms')}${stat('sfps', '伺服器 FPS')}</div>`, 'r']
    };
    const SPLIT = { l: ['ship', 'body', 'warn', 'speed', 'nav', 'fuel'], r: ['act', 'qt', 'guns', 'power', 'assist', 'crew', 'job', 'perf'] };
    const DEFAULT = () => { if (side) return structuredClone(SPLIT); const o = { l: [], c: [], r: [] }; for (const [k, p] of Object.entries(PANELS)) o[p[2]].push(k); o.r.unshift(o.r.splice(o.r.indexOf('act'), 1)[0]); return o; };
    const home = k => side ? (SPLIT.l.includes(k) ? 'l' : 'r') : PANELS[k][2];
    const PRESETS = { '27/46/27': '標準', '33/34/33': '平均', '20/60/20': '飛船放大', '45/35/20': '左側加寬', '20/35/45': '右側加寬', '0/60/40': '只留右側', '40/60/0': '只留左側' };

    let ui = { ratio: [27, 46, 27], cols: DEFAULT(), hidden: [], font: null, fav: Actions.FAV, size: {}, zoom: {} };
    const read = () => { try {
        const s = JSON.parse(localStorage.getItem(KEY));
        const all = Object.keys(PANELS), seen = s && [...COLS.split('').flatMap(c => s.cols[c]), ...s.hidden];
        // 只有面板名單完全吻合才採用，避免改版後漏掉面板
        if (seen && seen.length === all.length && all.every(k => seen.includes(k)) && s.ratio.length === 3 && s.ratio.every(n => n >= 0 && n <= 100) && (s.font === null || (s.font >= 10 && s.font <= 30)) && Array.isArray(s.fav)) ui = { size: {}, zoom: {}, ...s };
    } catch { /* 沒有存檔或格式不符，用預設版面 */ } };
    read();
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ui)); } catch { /* 無法存檔時仍可使用 */ } };

    const nodes = {};
    for (const [k, [title, html]] of Object.entries(PANELS)) {
        const el = document.createElement('article');
        el.className = 'panel idle' + (k === 'ship' ? ' holo' : ''); el.dataset.id = k;
        el.innerHTML = `<h2><span>${title || '飛船'}</span><span class="tools"><button data-a="left" aria-label="往左移">◀</button><button data-a="up" aria-label="往前移">▲</button><button data-a="down" aria-label="往後移">▼</button><button data-a="right" aria-label="往右移">▶</button><button data-a="hide" aria-label="隱藏">✕</button></span></h2><div class="body">${html}</div><i class="grip" title="拖曳調整大小，按兩下恢復"></i>`;
        nodes[k] = el;
    }
    function place() {
        for (const c of side || 'lcr') { const col = $(`[data-col=${c}]`); col.replaceChildren(...ui.cols[c].map(k => nodes[k])); col.classList.toggle('free', ui.cols[c].some(k => ui.size[k])); }
        sizes();
        $('#hidden').replaceChildren(...ui.hidden.map(k => { const b = document.createElement('button'); b.textContent = '＋ ' + (PANELS[k][0] || '飛船'); b.onclick = () => { ui.hidden = ui.hidden.filter(x => x !== k); ui.cols[home(k)].push(k); place(); save(); }; return b; }));
    }
    deck.addEventListener('click', e => {
        const a = e.target.dataset.a; if (!a) return;
        const id = e.target.closest('.panel').dataset.id, c = COLS.split('').find(x => ui.cols[x].includes(id)), list = ui.cols[c], i = list.indexOf(id);
        if (a === 'hide') { list.splice(i, 1); ui.hidden.push(id); }
        if (a === 'up' && i > 0) list.splice(i - 1, 0, list.splice(i, 1)[0]);
        if (a === 'down') list.splice(i + 1, 0, list.splice(i, 1)[0]);
        const to = { left: COLS[COLS.indexOf(c) - 1], right: COLS[COLS.indexOf(c) + 1] }[a];
        if (to) { list.splice(i, 1); ui.cols[to].push(id); delete ui.size[id]; }
        place(); save(); const next = $(`[data-id=${id}] [data-a=${a}]`); if (next) next.focus();
    });

    /* ---------- 面板自由縮放 ---------- */
    // 大小記成欄寬、欄高的比例，視窗變大變小時會跟著走；GAP 是面板間距
    const GAP = 6;
    function sizes() {
        for (const [k, el] of Object.entries(nodes)) {
            const s = ui.size[k]; el.classList.toggle('sized', !!s);
            el.style.width = s ? `calc((100% + ${GAP}px) * ${s[0]} - ${GAP + .5}px)` : ''; el.style.height = s ? `calc((100% + ${GAP}px) * ${s[1]} - ${GAP}px)` : '';
            if (s) fit(el); else el.style.removeProperty('--z');
        }
    }
    // 找出內容放得下的最大倍率
    function fit(el) {
        const z = v => el.style.setProperty('--z', v), box = $('.wear', el) || $('.body', el);
        if (el.classList.contains('holo')) { const r = parseFloat(getComputedStyle(document.documentElement).fontSize); z(Math.max(.55, Math.min(2.4, el.clientWidth / r / 30, el.clientHeight / r / 20))); return; }
        let lo = .5, hi = 3;
        for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; z(mid); if (box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1) lo = mid; else hi = mid; }
        z(lo);
    }
    const watch = new ResizeObserver(list => list.forEach(x => { if (x.target.classList.contains('sized')) fit(x.target); }));
    for (const [k, el] of Object.entries(nodes)) {
        watch.observe(el);
        const grip = $('.grip', el); let from = null;
        grip.onpointerdown = e => {
            const col = el.parentElement, c = COLS.split('').find(x => ui.cols[x].includes(k)), W = col.clientWidth + GAP, H = col.clientHeight + GAP;
            // 先記住這一欄每個面板現在的大小，拖曳時其他面板才不會亂跳
            if (!col.classList.contains('free')) { const now = ui.cols[c].map(id => [id, (nodes[id].offsetWidth + GAP) / W, (nodes[id].offsetHeight + GAP) / H]); now.forEach(([id, w, h]) => { ui.size[id] = [w, h]; }); col.classList.add('free'); }
            ui.size[k] ||= [(el.offsetWidth + GAP) / W, (el.offsetHeight + GAP) / H];
            sizes(); from = { x: e.clientX, y: e.clientY, w: ui.size[k][0], h: ui.size[k][1], W, H }; grip.setPointerCapture(e.pointerId); el.classList.add('sizing');
        };
        grip.onpointermove = e => {
            if (!from) return;
            let w = from.w + (e.clientX - from.x) / from.W; const h = from.h + (e.clientY - from.y) / from.H;
            for (const n of [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]) if (Math.abs(w - n) < .02) w = n; // 靠近常用寬度時吸附
            ui.size[k] = [Math.max(.2, Math.min(1, w)), Math.max(.06, Math.min(1.5, h))]; sizes();
        };
        grip.onpointerup = grip.onpointercancel = () => { if (from) { from = null; el.classList.remove('sizing'); save(); } };
        grip.ondblclick = () => { ui.cols[COLS.split('').find(x => ui.cols[x].includes(k))].forEach(id => delete ui.size[id]); place(); save(); };
    }
    // 內容變多（例如換了武器比較多的船）就重新計算
    setInterval(() => { for (const el of Object.values(nodes)) if (el.classList.contains('sized') && !el.classList.contains('holo')) { const b = $('.wear', el) || $('.body', el); if (b.scrollHeight > b.clientHeight + 1 && !$('details[open]', el)) fit(el); } }, 2000);

    /* ---------- 左右比例 ---------- */
    const pick = $('#preset');
    pick.innerHTML = Object.entries(PRESETS).map(([v, n]) => `<option value="${v}">${n}</option>`).join('') + '<option value="custom" hidden>自訂</option>';
    function ratio() {
        const [l, c, r] = ui.ratio;
        for (const [k, v] of [['l', l], ['c', c], ['r', r]]) { deck.style.setProperty('--' + k, v + 'fr'); $(`[data-col=${k}]`).classList.toggle('gone', v === 0); }
        const text = `左 ${Math.round(l)}・中 ${Math.round(c)}・右 ${Math.round(r)}`;
        for (const b of $$('.bar')) { const v = b.dataset.bar === 'l' ? l : r; b.setAttribute('aria-valuenow', Math.round(v)); b.setAttribute('aria-valuemin', 0); b.setAttribute('aria-valuemax', 80); b.setAttribute('aria-valuetext', text); $('b', b).textContent = text; }
        const key = ui.ratio.map(Math.round).join('/'); pick.value = PRESETS[key] ? key : 'custom';
    }
    // 左、右視窗：拖曳內緣改變視窗寬度，由桌面程式移動視窗
    function edge(bar) {
        if (bar.dataset.bar !== side) return;
        let far = null, busy = false, last = 0;
        const send = async saveIt => {
            if (busy && !saveIt) return; busy = true;
            try { await post('api/window', { side: query.get('side'), width: Math.round(last * devicePixelRatio), save: saveIt }); } catch { /* 程式關閉時不用處理 */ }
            busy = false;
        };
        const width = e => side === 'l' ? e.screenX - far : far - e.screenX;
        bar.addEventListener('pointerdown', e => { far = side === 'l' ? e.screenX - innerWidth : e.screenX + innerWidth; bar.setPointerCapture(e.pointerId); bar.classList.add('on'); });
        bar.addEventListener('pointermove', e => { if (far !== null) { last = width(e); send(false); } });
        const end = e => { if (far !== null) { last = width(e); far = null; bar.classList.remove('on'); send(true); } };
        bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
        bar.addEventListener('keydown', e => { const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (d) { e.preventDefault(); last = innerWidth + (side === 'l' ? d : -d); send(true); } });
    }
    // side 欄設成 v%，中央吸收差額；小於 8% 收合，中央至少保留 12%
    function setSide(side, v) {
        const i = side === 'l' ? 0 : 2, other = ui.ratio[2 - i];
        v = Math.min(v, 88 - other); v = v < 8 ? 0 : v;
        ui.ratio[i] = v; ui.ratio[1] = 100 - v - other; ratio();
    }
    for (const bar of $$('.bar')) {
        const side = bar.dataset.bar; let grab = null;
        if (side) { edge(bar); continue; }
        bar.addEventListener('pointerdown', e => { grab = e.clientX - bar.getBoundingClientRect().left; bar.setPointerCapture(e.pointerId); bar.classList.add('on'); });
        bar.addEventListener('pointermove', e => {
            if (grab === null) return;
            const d = deck.getBoundingClientRect(), W = d.width - 32, x = e.clientX - grab - d.left - 6;
            setSide(side, side === 'l' ? x / W * 100 : (W + 10 - x) / W * 100);
        });
        const end = () => { if (grab !== null) { grab = null; bar.classList.remove('on'); save(); } };
        bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
        bar.addEventListener('dblclick', () => { ui.ratio = [27, 46, 27]; ratio(); save(); });
        bar.addEventListener('keydown', e => {
            const step = { ArrowLeft: -2, ArrowRight: 2 }[e.key]; if (!step) return;
            e.preventDefault(); const cur = ui.ratio[side === 'l' ? 0 : 2], d = side === 'l' ? step : -step;
            setSide(side, cur === 0 && d > 0 ? 8 : cur + d); save();
        });
    }
    pick.onchange = () => { ui.ratio = pick.value.split('/').map(Number); ratio(); save(); };
    $('#swap').onclick = () => { [ui.cols.l, ui.cols.r] = [ui.cols.r, ui.cols.l]; ui.ratio.reverse(); place(); ratio(); save(); };
    // 另一個視窗改了版面（例如把面板移過來）就跟著更新
    addEventListener('storage', e => { if (e.key === KEY) { read(); place(); font(0); acts.draw(); } });
    // 沒手動調過就依螢幕大小決定文字大小
    const autoFont = () => Math.round(side ? Math.max(13, Math.min(20, innerHeight / 77, innerWidth / 30)) : Math.max(14, Math.min(24, innerHeight / 68, innerWidth / 120)));
    const font = d => { if (d) { ui.font = Math.max(11, Math.min(28, (ui.font || autoFont()) + d)); save(); } document.documentElement.style.fontSize = (ui.font || autoFont()) + 'px'; };
    addEventListener('resize', () => font(0));
    $('#smaller').onclick = () => font(-1); $('#bigger').onclick = () => font(1);
    $('#edit').onclick = e => { const on = document.body.classList.toggle('editing'); e.target.setAttribute('aria-pressed', on); };
    $('#full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    const acts = Actions({ root: $('#act', nodes.act), favourites: () => ui.fav, onPin: n => { ui.fav = ui.fav.includes(n) ? ui.fav.filter(x => x !== n) : [...ui.fav, n]; save(); } });
    for (const [k, n] of Object.entries(SWITCH)) nodes[k[0] === 'p' ? 'power' : 'assist'].querySelector(`[data-l="${k}"]`).onclick = () => acts.fire(n);
    nodes.act.classList.remove('idle');
    // 玩家可能連線後才打開 Game Telemetry Actions，所以清單是空的就定時再問
    setInterval(() => { if (link === 'live' && !demo && acts.empty()) acts.load(); }, 10000);
    place(); ratio(); font(0);

    /* ---------- 更新數值 ---------- */
    const refs = {}; for (const a of ['t', 'm', 'l']) for (const el of Object.values(nodes).flatMap(n => $$(`[data-${a}]`, n))) refs[a + el.dataset[a]] = el;
    const put = (el, v) => { if (el.textContent !== v) el.textContent = v; };
    const text = (k, v) => put(refs['t' + k], v == null || v === '' ? '—' : String(v));
    const num = (v, d = 0) => v == null ? null : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    function bar(k, v, warn = 0, bad = 0) {
        const el = refs['m' + k], n = v == null ? 0 : Math.max(0, Math.min(1, v));
        $('i', el).style.width = n * 100 + '%'; put($('b', el), v == null ? '—' : Math.round(n * 100) + '%');
        el.className = 'meter' + (v == null ? '' : n < bad ? ' bad' : n < warn ? ' warn' : '');
    }
    const lamp = (k, cls, label) => { const el = refs['l' + k]; const c = 'light ' + cls; if (el.className !== c) el.className = c; put($('em', el), label); };
    const LAMP = { nominal: ['on', '正常'], off: ['off', '關'], minor_flashing: ['warn flash', '注意'], minor_on: ['warn', '注意'], major_flashing: ['bad flash', '警告'], major_on: ['bad', '警告'] };
    // 分母有值就用分母；4.10 的血氧是 0–1、其餘是 0–100
    const gauge = g => g ? g.current / (g.max || 100) : null;
    const dist = m => m == null ? null : m >= 1e9 ? num(m / 1e9, 1) + ' Gm' : m >= 1e6 ? num(m / 1e6, 1) + ' Mm' : m >= 1e4 ? num(m / 1e3, 1) + ' km' : num(m) + ' m';
    const tag = (id, v, cls = '') => { const el = $(id, nodes.ship); put(el, v || ''); el.className = 'tag ' + cls; };
    const holo = new Hologram($('#holo', nodes.ship)); window.holo = holo;
    const figure = new Hologram($('#figure', nodes.body), true);
    for (const [k, h] of [['ship', holo], ['body', figure]]) { h.zoom = ui.zoom[k] || 1; h.onzoom = z => { ui.zoom[k] = z; save(); }; }

    // 人物裝備不在官方遙測裡，由接收程式讀遊戲記錄檔
    let gear = { found: false, items: {} }, player = '';
    const askGear = async () => { if (demo || link !== 'live') return; try { gear = await (await fetch('api/gear?player=' + encodeURIComponent(player))).json(); } catch { /* 下次再試 */ } };
    setInterval(askGear, 3000);

    const trail = []; let peak = 0, contract = null;
    function spark(now, v) {
        if (v == null) trail.length = 0; else trail.push([now, v]);
        while (trail.length && now - trail[0][0] > 60000) trail.shift();
        const cv = $('#spark', nodes.speed), W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (!W) return;
        if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
        const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
        peak = trail.reduce((m, p) => Math.max(m, p[1]), 0); text('peak', trail.length ? `最高 ${num(peak)} m/s` : ' ');
        g.strokeStyle = '#17324a'; g.beginPath(); g.moveTo(0, H - .5); g.lineTo(W, H - .5); g.stroke();
        if (trail.length < 2) return;
        g.beginPath(); trail.forEach(([t, s], i) => { const x = W - (now - t) / 60000 * W, y = H - 2 - s / Math.max(peak, 10) * (H - 5); i ? g.lineTo(x, y) : g.moveTo(x, y); });
        g.strokeStyle = '#40d6ff'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
    }

    const pretty = s => s.replace(/_\d{9,}$/, '').replace(/^[A-Z]{4}_/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
    function shipInfo(cls) {
        for (let c = cls || ''; c; c = c.replace(/_?[^_]*$/, '')) if (SHIPS[c]) return SHIPS[c];
        return null;
    }
    const idle = (ids, on) => ids.forEach(k => nodes[k].classList.toggle('idle', on));

    function render(f) {
        const a = f.actor || {}, v = f.vehicle && f.vehicle.state, w = f.weapons, st = a.state || {}, vit = a.vitals || {}, env = a.environment;
        idle(['speed', 'nav', 'fuel', 'warn', 'power', 'assist'], !v); idle(['guns'], !w); idle(['crew'], !f.actor); idle(['ship'], !v); idle(['body'], !f.actor);

        const fl = (v && v.flight) || {}, ins = fl.instruments || {}, fs = fl.state || {}, gm = ins.g_meter;
        text('speed', num(ins.speed)); spark(performance.now(), v ? ins.speed : null);
        const alt = ins.altitude != null ? ins.altitude : ins.radar_altitude;
        text('alt', v ? dist(alt) : null); text('vsi', num(ins.vertical_speed_indicator, 1)); text('hdg', ins.heading == null ? null : num(ins.heading % 360)); text('atm', num(ins.atmospheric_density, 2));
        text('g', gm ? num(gm.current, 1) : null); text('gmax', gm ? num(gm.max, 1) : null);
        bar('boost', ins.boost && ins.boost.reserves, .3, .12); bar('h2', v ? ins.hydrogen_fuel : null, .25, .1); bar('qf', v ? ins.quantum_fuel : null, .25, .1);

        bar('hp', gauge(vit.health), .6, .3); bar('o2', vit.oxygen ? vit.oxygen.current / (vit.oxygen.max || 1) : null, .6, .3); bar('food', gauge(vit.hunger), .3, .1); bar('water', gauge(vit.thirst), .3, .1);
        text('hr', num(vit.heart_rate)); text('temp', vit.body_temperature ? num(vit.body_temperature.current, 1) : null); text('ext', env ? num(env.external_temperature) : null); text('air', env ? (env.breathable_atmosphere ? '可呼吸' : '不可呼吸') : null);

        const hp = gauge(vit.health), worn = demo ? Gear.demo : Gear.wear(gear.items), any = Object.keys(worn).length;
        player = st.player_name || '';
        figure.set({ health: hp == null ? 1 : hp, parts: any ? worn : null, dim: !f.actor });
        const wear = $('#wear', nodes.body), rows = JSON.stringify(worn);
        if (wear.dataset.v !== rows) {
            wear.dataset.v = rows;
            wear.replaceChildren(...Gear.SLOTS.map(([k, n]) => { const d = document.createElement('div'), a = document.createElement('span'), b = document.createElement('b'); d.className = 'gun'; a.textContent = n; b.textContent = worn[k] || '—'; b.title = worn[k] || ''; if (worn[k]) b.className = 'has'; d.append(a, b); return d; }));
        }
        put($('#wearmsg', nodes.body), any || !f.actor ? '' : gear.found ? '遊戲記錄裡還沒有裝備資料，換裝或重新進入遊戲後會出現。' : '找不到遊戲記錄，請在「連線說明」填入遊戲資料夾。');

        // 沒有開啟的面板（4.10 沒有護盾、船體等欄位）會顯示「—」，不假裝是 0
        const sh = v && v.shields, qt = v && v.quantum_travel;
        if (v) {
            const info = shipInfo(v.class_name);
            text('ship', info ? info[0] : pretty(v.name || v.class_name)); text('shipsub', pretty(v.class_name || ''));
            holo.set({ model: modelFor(v.class_name, info, v.type), health: v.health == null ? 1 : v.health, faces: sh ? sh.faces : null, dim: v.power && !v.power.powerplants, thrust: fs.is_landed || (v.power && !v.power.engines) ? 0 : Math.min(1, .25 + (ins.speed || 0) / 300) });
            const mm = v.master_mode && v.master_mode.mode; tag('#mode', { scm: 'SCM 戰鬥', nav: 'NAV 導航', stealth: '匿蹤' }[mm]);
            tag('#gear', fs.is_landed ? '已降落' : { deployed: '起落架放下', deploying: '起落架放下中', retracting: '起落架收起中' }[fs.gear], fs.gear === 'deployed' && !fs.is_landed ? 'warn' : '');
            tag('#door', v.doors && v.doors.open_state === 'opened' ? '艙門開啟' : '', 'warn');
        } else {
            // 下船後留著上一艘船的外型，調暗表示不是即時資料
            if (!f.actor) { text('ship', '等待遊戲資料'); text('shipsub', ' '); }
            else if (refs.tship.textContent === '等待遊戲資料') text('ship', '尚未登船');
            holo.set({ health: 1, faces: null, dim: true, thrust: 0 }); tag('#mode', f.actor ? '不在船上' : ''); tag('#gear', ''); tag('#door', '');
        }
        bar('hull', v ? v.health : null, .7, .35); bar('shield', sh ? sh.level : null, .6, .25);

        for (const k in WARN) { const s = v && v.annunciators && LAMP[v.annunciators[k]]; s ? lamp('a.' + k, ...s) : lamp('a.' + k, 'off', '—'); }
        for (const k in POWER) { const s = v && v.power; s ? lamp('p.' + k, s[k] ? 'on' : 'off', s[k] ? '開' : '關') : lamp('p.' + k, 'off', '—'); }
        for (const k in ASSIST) { const s = fl.settings && fl.settings[k]; s && s.enabled ? lamp('s.' + k, s.active ? 'on' : 'off', s.active ? '開' : '關') : lamp('s.' + k, 'off', '—'); }

        const danger = k => /^major/.test((v && v.annunciators && v.annunciators[k]) || ''), alert = danger('misl') ? '飛彈來襲' : danger('hit') ? '遭到攻擊' : '';
        document.body.classList.toggle('alert', !!alert); put($('#alert'), alert);

        idle(['qt'], !qt);
        text('qstate', qt ? { off: '關閉', idle: '待命', aligning: '對準中', traveling: '航行中', cooldown: '冷卻中' }[qt.state] : null); text('qdest', qt && qt.destination ? qt.destination.display_name : null);
        const eta = qt && qt.eta_seconds; text('qeta', eta == null ? null : `${Math.floor(eta / 60)}:${String(Math.floor(eta % 60)).padStart(2, '0')}`); text('qdist', qt ? dist(qt.remaining_distance_m) : null);
        bar('spool', qt ? qt.spool_ratio : null); bar('calib', qt ? qt.calibration_ratio : null);

        const list = (w && w.weapons) || [], guns = $('#guns', nodes.guns);
        while (guns.children.length > list.length) guns.lastChild.remove();
        while (guns.children.length < list.length) { const d = document.createElement('div'); d.className = 'gun'; d.append(document.createElement('span'), document.createElement('b')); guns.append(d); }
        list.forEach((x, i) => { const [n, s] = guns.children[i].children; put(n, pretty(x.name || '')); put(s, x.ready_to_fire ? '就緒' : x.is_powered ? '未就緒' : '未供電'); s.className = x.ready_to_fire ? 'ready' : ''; });
        const cm = t => { const c = w && (w.countermeasures || []).filter(x => x.type === t); return c && c.length ? num(c.reduce((s, x) => s + x.amount, 0)) : null; };
        text('decoy', cm('decoy')); text('noise', cm('noise')); text('gimbal', w && w.settings ? (w.settings.gimbals_locked ? '鎖定' : '自由') : null);

        const sw = (on, a, b) => on == null ? null : [on ? a : b, on], pw = v && v.power;
        acts.states({
            v_toggle_all_doors: v && v.doors && v.doors.open_state ? sw(v.doors.open_state === 'opened', '已開啟', '已關閉') : null, v_lights: v ? sw(v.lights_enabled, '開', '關') : null,
            v_toggle_landing_system: fs.gear ? [{ deployed: '已放下', deploying: '放下中', retracting: '收起中', retracted: '已收起' }[fs.gear], fs.gear !== 'retracted'] : null,
            v_vtol_toggle: fs.vtol ? sw(fs.vtol === 'deployed', '開', '關') : null, v_power_toggle: pw ? sw(pw.powerplants, '開', '關') : null, v_power_toggle_shields: pw ? sw(pw.shield_generators, '開', '關') : null,
            v_power_toggle_weapons: pw ? sw(pw.weapons, '開', '關') : null, v_power_toggle_thrusters: pw ? sw(pw.engines, '開', '關') : null
        });

        // 合約細節只在變動時送一次，要自己記住
        const tc = st.tracked_contract; if (!tc) contract = null; else if (tc.details) contract = tc.details;
        idle(['job'], !contract); text('job', contract ? contract.title : '沒有追蹤中的合約'); put(refs.tgoal, contract && contract.current_objective ? contract.current_objective.text : '');
        put(refs.tjobsub, contract ? [contract.giver_name, `目標 ${contract.objectives_completed}/${contract.objectives_total}`].filter(Boolean).join('・') : '');

        const d = f.game && f.game.debug; idle(['perf'], !d); text('fps', d ? num(d.fps) : null); text('ft', d ? num(d.frame_time_ms, 1) : null); text('cpu', d ? num(d.main_thread_ms, 1) : null); text('gpu', d ? num(d.gpu_ms, 1) : null); text('ping', d && d.network ? num(d.network.ping_ms) : null); text('sfps', d && d.server ? num(d.server.fps) : null);

        const loc = st.location, bits = loc ? (loc.hierarchy || []).map(x => x.display_name) : [];
        put($('#place'), [bits.join(' › '), loc && loc.armistice_zone ? '停火區' : '', st.crime_stat ? `通緝 ${st.crime_stat}` : ''].filter(Boolean).join('　'));
    }

    /* ---------- 資料來源 ---------- */
    const STATUS = { waiting: '等待遊戲', live: '已連線', auth: '需要遙測密碼', off: '接收程式未執行', demo: '展示資料' };
    const local = location.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    let demo = 0, link = 'waiting', prompted = false;
    function status() { const s = demo ? 'demo' : link, el = $('#status'); el.dataset.s = s; put($('span', el), STATUS[s]); }
    const room = side && 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;
    function setDemo(on, quiet) {
        if (room && !quiet) room.postMessage(on);
        clearInterval(demo); acts.demo(on); demo = 0; trail.length = 0; $('#demo').setAttribute('aria-pressed', on);
        if (on) { const t0 = performance.now() - (Number(query.get('t')) || 0) * 1000, tick = () => render(demoFrame((performance.now() - t0) / 1000, query.get('ship'))); demo = setInterval(tick, 50); tick(); } else { render({}); if (link === 'live') acts.load(); }
        status();
    }
    if (room) room.onmessage = e => { if (!!demo !== e.data) setDemo(e.data, true); };
    $('#demo').onclick = () => setDemo(!demo);
    const help = $('#help');
    $('#status').onclick = () => { help.showModal(); }; $('#close').onclick = () => help.close(); $('#trydemo').onclick = () => { help.close(); setDemo(true); };
    $('#passform').onsubmit = async e => {
        e.preventDefault(); const m = $('#passmsg');
        if (!local) { m.textContent = '這是網頁版展示，請下載 Windows 程式才能連接遊戲。'; return; }
        try {
            const r = await post('api/passphrase', { passphrase: $('#pass').value.trim() });
            m.textContent = r.ok ? '已儲存，正在連線。' : await r.text(); if (r.ok) $('#pass').value = '';
        } catch { m.textContent = '接收程式沒有回應，請確認它還開著。'; }
    };
    $('#quit').onclick = () => post('api/quit').catch(() => {}); $('#back').onclick = () => post('api/focus-game').catch(() => {});
    if (local) {
        fetch('api/info').then(r => r.json()).then(i => { document.body.classList.toggle('shell', i.shell); $('#back').title = `${i.hotkey} 叫出或收回游標`; $('#hotkey').textContent = i.hotkey; $('#folder').value = i.folder || ''; }).catch(() => {});
        const es = new EventSource('api/stream');
        es.addEventListener('status', e => {
            const was = link; link = e.data; status();
            if (link === 'live') acts.load(); else acts.drop();
            if (link !== 'live' && was === 'live' && !demo) render({});
            if (link === 'live' && help.open) help.close();
            if (link === 'auth' && !demo && !prompted && side !== 'l') { prompted = true; if (!help.open) help.showModal(); }
        });
        es.addEventListener('frame', e => { if (!demo) render(JSON.parse(e.data)); });
        es.onerror = () => { link = 'off'; status(); if (!demo) render({}); };
    }
    $('#folderform').onsubmit = async e => { e.preventDefault(); try { const r = await post('api/folder', { folder: $('#folder').value.trim() }); $('#foldermsg').textContent = r.ok ? '已儲存。' : (await r.text()).trim(); } catch { $('#foldermsg').textContent = '接收程式沒有回應。'; } };
    setDemo(!local || query.has('demo'), true);
})();
