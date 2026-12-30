/* 展示資料：沒開遊戲也能看版面。數值是編的，欄位格式和遊戲串流相同。 */
window.demoFrame = function (t, forced) {
    const ships = ['AEGS_Gladius', 'MISC_Prospector', 'DRAK_Cutlass_Black', 'RSI_Perseus', 'ARGO_MOLE', 'ANVL_Lightning_F8C'];
    const T = 48, lap = Math.floor(t / T), p = forced ? 20 : t % T, cls = forced || ships[lap % ships.length];
    const wave = (s, a = 0) => .5 + .5 * Math.sin(t / s + a), foot = p < 6;
    const actor = {
        vitals: { health: { current: 92, max: 100 }, oxygen: { current: .97, max: 1 }, hunger: { current: 71, max: 100 }, thirst: { current: 58, max: 100 }, body_temperature: { current: 36.6, max: 100 }, heart_rate: 72 + 26 * wave(9), gravity: foot ? .86 : 1, pressure: 1, intoxication_level: 0 },
        state: { locomotion: foot ? 'on_foot' : 'seated', crew_role: foot ? '' : 'pilot', seat_name: '', uec_balance: 1284500, crime_stat: 0,
            location: { hierarchy: [{ display_name: '史坦頓' }, { display_name: '弧光星' }, { display_name: 'Wala' }], jurisdiction: { display_name: 'UEE' }, armistice_zone: foot },
            tracked_contract: { revision: 1, details: { title: '清除軌道海盜', giver_name: '展示合約', current_objective: { text: '前往標記地點並擊退敵機' }, objectives_completed: 1, objectives_total: 3 } } },
        environment: { external_temperature: foot ? -12 : 21, ambient_radiation_rate: 0, breathable_atmosphere: !foot }
    };
    const game = { state: 0, menu_open: false, game_mode: 'SC_Default', debug: { fps: 74 + 14 * wave(3), frame_time_ms: 12.4, main_thread_ms: 9.1 + wave(4), render_thread_ms: 6.8, gpu_ms: 11.2, network: { ping_ms: 38, packet_loss_percent: 0 }, server: { fps: 24 } } };
    if (foot) return { actor, game };
    const landed = p < 11, fight = p > 17 && p < 32, qt = p >= 34 && p < 45, travel = p >= 39 && p < 45, sp = landed ? 0 : travel ? 28000 : 90 + 190 * wave(5);
    const hit = fight ? .45 * wave(2.1) : 0, face = a => Math.max(.04, 1 - (fight ? .75 * wave(3.4, a) : 0));
    return {
        actor, game,
        vehicle: { state: {
            name: '', class_name: cls, manufacturer: '', type: 'spaceship', lights_enabled: true, doors: { open_state: landed ? 'opened' : 'closed' },
            annunciators: { pwr: 'nominal', wpn: 'nominal', thr: 'nominal', shld: fight && hit > .2 ? 'minor_on' : 'nominal', cool: fight ? 'minor_flashing' : 'nominal', qdrv: qt ? 'nominal' : 'off', radr: 'nominal', prox: landed ? 'minor_on' : 'nominal', hit: hit > .3 ? 'major_flashing' : 'off', misl: fight && p > 24 && p < 28 ? 'major_flashing' : 'off' },
            flight: {
                state: { is_landed: landed, gear: landed ? 'deployed' : p < 13 ? 'retracting' : 'retracted' },
                settings: { ifcs_coupled: { enabled: true, active: !fight }, ifcs_g_safe: { enabled: true, active: true }, ifcs_esp: { enabled: true, active: true }, ifcs_gravity_compensation: { enabled: true, active: true }, ifcs_cruise_mode: { enabled: true, active: false }, ifcs_speed_limiter: { enabled: true, active: false }, ifcs_proximity_assist: { enabled: true, active: landed } },
                instruments: { speed: sp, hydrogen_fuel: .91 - p * .003, quantum_fuel: travel ? .82 - (p - 39) * .02 : .82, g_meter: { current: landed ? 1 : 1 + 5 * wave(1.7), max: 7.4 }, boost: { engaged: fight && wave(2) > .6, output: .8, reserves: fight ? .3 + .6 * wave(4) : 1, critical: false }, altitude: qt ? null : landed ? 412 : 1800 + 1500 * wave(8), radar_altitude: qt ? null : landed ? 2 : 1500 + 1400 * wave(8), vertical_speed_indicator: landed || qt ? 0 : 38 * Math.cos(t / 8), atmospheric_density: 0, heading: (t * 6) % 360 }
            },
            power: { powerplants: true, engines: !landed || p > 9, weapons: !qt, coolers: true, life_support: true, gravity_generators: true, sensors: true, shield_generators: !qt, shield_emitters: !qt },
            shields: { level: (face(0) + face(2) + face(4) + face(5)) / 4, faces: [face(0), face(2), face(4), face(5)] }, health: fight ? 1 - (p - 17) * .016 : p >= 32 ? .76 : 1,
            master_mode: { mode: qt ? 'nav' : 'scm', spooled: true },
            quantum_travel: { state: travel ? 'traveling' : qt ? 'aligning' : 'idle', spool_ratio: qt ? Math.min(1, (p - 34) / 3) : 0, calibration_ratio: qt ? Math.min(1, (p - 34) / 5) : 0, ...(qt && { destination: { display_name: '哈德森 L1 站' } }), ...(travel && { eta_seconds: 45 - p, remaining_distance_m: (45 - p) * 4.1e9 }) }
        } },
        weapons: { settings: { gimbals_locked: false, staggered_fire: true }, preset_index: 0, preset_name: '', weapons: [['BEHR_LaserCannon_S3', 1], ['GATS_BallisticGatling_S3', 1], ['KLWE_LaserRepeater_S3', 1], ['BEHR_LaserCannon_S3', wave(1.2) > .3]].map(([name, r]) => ({ name, is_powered: !qt, ready_to_fire: !qt && !!r, contained_in_preset: true })), countermeasures: [{ type: 'decoy', amount: fight ? 48 - Math.floor((p - 17) / 3) : 48 }, { type: 'noise', amount: 6 }] }
    };
};
