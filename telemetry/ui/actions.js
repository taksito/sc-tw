/* 操作按鈕：送出官方遙測 API 允許的操作。清單由遊戲提供，每次都要玩家自己按。 */
(function () {
    const NAMES = {
        v_atc_request: '呼叫塔台', v_toggle_all_doors: '開關艙門', v_toggle_all_doorlocks: '艙門上鎖', v_toggle_landing_system: '起落架', v_lights: '外部燈光', v_power_toggle: '全船電源',
        v_power_toggle_thrusters: '推進電源', v_power_toggle_weapons: '武器電源', v_power_toggle_shields: '護盾電源', v_vtol_toggle: 'VTOL', v_transform_deploy: '展開變形', v_transform_retract: '收起變形',
        v_ifcs_vector_decoupling_toggle: '耦合切換', v_ifcs_toggle_gforce_safety: 'G 力保護', v_ifcs_toggle_esp: 'ESP', v_ifcs_gravity_compensation_toggle: '重力補償', v_ifcs_speed_limiter_toggle: '限速器',
        v_ifcs_throttle_swap_mode: '巡航模式', v_ifcs_proximity_assist_toggle: '接近輔助', v_light_amplification_toggle: '夜視', v_invoke_ping: '雷達掃描', v_weapon_gimbals_state_toggle: '萬向節',
        v_weapon_staggered_fire_toggle: '交錯射擊', v_eject: '彈射', v_emergency_exit: '緊急離座', v_self_destruct: '自毀'
    };
    const FAV = ['v_atc_request', 'v_toggle_all_doors', 'v_toggle_all_doorlocks', 'v_toggle_landing_system', 'v_lights', 'v_power_toggle', 'v_power_toggle_shields', 'v_vtol_toggle'];
    const RESULT = {
        ok: '已送出', unknown_action: '遊戲沒有開放這個操作', map_inactive: '目前狀況不能使用', rate_limited: '按太快了，請稍等', failed: '遊戲沒有執行', filtered: '遊戲暫時擋下（選單或過場中）',
        hold_not_allowed: '不支援長按', offline: '還沒連上遊戲', unsupported: '這個遊戲版本只能讀取，需要 5.0', disabled: '請在遊戲選項把 Game Telemetry Actions 設為 Yes', error: '送出失敗，請確認 Game Telemetry Actions 已開啟', demo: '展示模式，沒有送出'
    };
    const DANGER = /eject|emergency_exit|self_destruct/;
    const label = n => NAMES[n] || n.replace(/^v_/, '').replace(/_/g, ' ');

    window.Actions = function ({ root, favourites, onPin }) {
        root.innerHTML = '<div class="acts"></div><p class="result" role="status"></p><details><summary>全部操作</summary><input type="search" placeholder="搜尋操作" aria-label="搜尋操作"><div class="all"></div></details>';
        const grid = root.querySelector('.acts'), out = root.querySelector('.result'), all = root.querySelector('.all'), search = root.querySelector('input');
        let list = new Map(), why = 'offline', demo = false, states = {}, clear = 0;

        // 塔台操作的代號可能隨版本改名，找不到時用清單裡的 ATC 請求代替
        const resolve = n => list.has(n) ? n : n === 'v_atc_request' ? [...list.keys()].find(k => /atc/i.test(k) && !/load|cargo/i.test(k)) : undefined;
        const say = (text, cls = '') => { out.textContent = text; out.className = 'result ' + cls; clearTimeout(clear); if (cls === 'ok') clear = setTimeout(hint, 2500); };
        const hint = () => say(list.size ? '' : RESULT[why]);

        async function fire(name) {
            const real = resolve(name) || name;
            if (demo) return say(`${label(name)}：${RESULT.demo}`, 'ok');
            say(`${label(name)}…`);
            try {
                const r = await fetch('api/trigger', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: real }) }), { status } = await r.json();
                say(`${label(name)}：${RESULT[status] || RESULT.error}`, status === 'ok' ? 'ok' : 'warn');
            } catch { say('接收程式沒有回應。', 'warn'); }
        }
        // 危險操作要按住 1.5 秒
        function button(name, cls) {
            const b = document.createElement('button'), t = document.createElement('span'), s = document.createElement('em');
            b.className = cls; b.dataset.name = name; t.textContent = label(name); b.append(t, s); b.disabled = !resolve(name);
            if (DANGER.test(name)) {
                let timer = 0; b.classList.add('danger'); s.textContent = '按住';
                const stop = () => { clearTimeout(timer); b.classList.remove('holding'); };
                b.onpointerdown = () => { b.classList.add('holding'); timer = setTimeout(() => { stop(); fire(name); }, 1500); };
                b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
            } else b.onclick = () => fire(name);
            return b;
        }
        function draw() {
            grid.replaceChildren(...favourites().map(n => button(n, 'act')));
            const q = search.value.trim().toLowerCase();
            all.replaceChildren(...[...list].filter(([n, a]) => (n + label(n) + (a.category || '')).toLowerCase().includes(q)).map(([n]) => {
                const row = document.createElement('div'), pin = document.createElement('button'), on = favourites().includes(n);
                pin.textContent = on ? '★' : '☆'; pin.className = 'pin'; pin.setAttribute('aria-label', (on ? '取消常用：' : '加到常用：') + label(n)); pin.onclick = () => { onPin(n); draw(); };
                row.append(button(n, 'mini'), pin); return row;
            }));
            show();
        }
        function show() { for (const b of grid.children) { const s = states[b.dataset.name]; if (!b.classList.contains('danger')) b.lastChild.textContent = b.disabled && list.size ? '未開放' : s ? s[0] : ''; b.classList.toggle('on', !!(s && s[1])); } }
        search.oninput = draw; draw(); hint();

        return {
            fire, draw, empty: () => !list.size,
            async load() {
                if (demo) return;
                try { const r = await (await fetch('api/actions')).json(); list = new Map((r.actions || []).map(a => [a.name, a])); why = r.error || 'disabled'; } catch { list = new Map(); why = 'offline'; }
                draw(); hint();
            },
            drop() { if (!demo) { list = new Map(); why = 'offline'; draw(); hint(); } },
            demo(on) { demo = on; list = new Map(on ? Object.keys(NAMES).map(name => [name, { name }]) : []); draw(); hint(); },
            states(s) { states = s; show(); }
        };
    };
    window.Actions.FAV = FAV;
})();
