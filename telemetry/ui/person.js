/* 人物全像圖與裝備名稱。人形是本專案自己用幾何拼的，不含遊戲模型。 */
(function () {
    // 每個部位可以單獨點亮；武器只有帶著時才畫。座標：y 向上，z 面向前方，x 為人物的左手側
    window.PERSON = m => {
        const part = (slot, f) => { const from = m.faces.length; f(m); for (let i = from; i < m.faces.length; i++) m.faces[i].slot = slot; };
        part('helmet', a => a.limb([[.7, .07, .08], [.74, .115, .125, 0, .005], [.8, .13, .14, 0, .01], [.88, .128, .138, 0, .005], [.95, .09, .1], [.985, .035, .04]]));
        part('visor', a => a.limb([[.755, .07, .03, 0, .125], [.79, .1, .035, 0, .132], [.87, .1, .03, 0, .128], [.905, .06, .02, 0, .11]]));
        part('undersuit', a => a.limb([[.6, .075, .075], [.71, .06, .065]]).limb([[-.06, .15, .1], [.06, .135, .095], [.18, .14, .095]])
            .limb([[.3, .05, .055, .315, -.01], [.24, .052, .056, .322, -.005]], true).limb([[-.42, .068, .075, .115], [-.49, .066, .074, .118]], true)
            .limb([[-.1, .038, .045, .365, .035], [-.16, .042, .05, .368, .045], [-.21, .03, .042, .366, .05]], true));
        part('torso', a => a.limb([[.17, .15, .11], [.26, .185, .13, 0, .005], [.4, .225, .15, 0, .015], [.5, .215, .135, 0, .01], [.57, .15, .1], [.61, .09, .09]])
            .limb([[.3, .07, .03, .09, .14], [.45, .085, .03, .095, .148], [.5, .06, .02, .09, .13]], true).limb([[-.02, .16, .115], [.03, .16, .115]]).limb([[-.05, .035, .03, .1, .11], [.03, .035, .035, .1, .115]], true));
        part('arms', a => a.limb([[.58, .05, .07, .27], [.545, .095, .105, .285], [.44, .085, .095, .305], [.41, .05, .06, .305]], true).limb([[.43, .062, .068, .303], [.29, .056, .062, .315, -.005]], true)
            .limb([[.23, .056, .062, .325, .005], [.14, .066, .072, .338, .015], [.0, .055, .06, .355, .028], [-.09, .044, .05, .364, .034]], true));
        part('legs', a => a.limb([[-.05, .092, .105, .09], [-.18, .098, .112, .1], [-.4, .076, .086, .114]], true).limb([[-.4, .05, .025, .116, .085], [-.46, .062, .035, .118, .095], [-.53, .045, .022, .12, .085]], true)
            .limb([[-.5, .07, .08, .12], [-.6, .08, .092, .124, -.008], [-.78, .062, .07, .13]], true).limb([[-.76, .072, .082, .132], [-.87, .07, .09, .134, .012], [-.91, .078, .15, .136, .05], [-.965, .08, .155, .136, .052]], true));
        part('backpack', a => a.limb([[.08, .13, .06, 0, -.19], [.14, .17, .09, 0, -.21], [.46, .17, .095, 0, -.215], [.54, .12, .06, 0, -.19]]).limb([[.12, .04, .055, .19, -.2], [.4, .04, .055, .19, -.2]], true));
        part('gun1', a => a.stick([-.2, .72, -.34], [.16, -.02, -.36])); part('gun2', a => a.stick([.2, .72, -.34], [-.16, -.02, -.36]));
        part('sidearm', a => a.limb([[-.04, .02, .035, -.205, .01], [-.12, .022, .06, -.21, .015], [-.24, .016, .025, -.212, 0]]));
        part('tool', a => a.limb([[-.04, .02, .035, .205, .01], [-.12, .026, .05, .21, .015], [-.2, .018, .03, .212, 0]]));
        part('hand', a => a.stick([-.39, -.13, -.12], [-.39, -.1, .55], 1));
    };

    const SLOTS = [['helmet', '頭盔'], ['torso', '軀幹護甲'], ['arms', '手臂護甲'], ['legs', '腿部護甲'], ['undersuit', '內襯'], ['backpack', '背包'], ['gun1', '主武器 1'], ['gun2', '主武器 2'], ['sidearm', '副武器'], ['tool', '工具'], ['hand', '手持']];
    // 掛點名稱會隨版本變動，所以用關鍵字比對；配件（瞄具、彈匣等）不列出
    function slotOf(port, cls) {
        const p = port.toLowerCase(), c = cls.toLowerCase();
        if (/^(body|head|hair|eye|face|beard|brow|skin|teeth)|itemport$|optic|barrel|underbarrel|magazine|ammo|mag_|module|battery|visor|flashlight/.test(p) && !/helmet|armor/.test(p)) return null;
        if (/hand/.test(p)) return 'hand';
        if (/wep_?stock\w*_?3|stocked_3/.test(p)) return 'gun2';
        if (/stock|primary|wep_?back/.test(p)) return 'gun1';
        if (/side_?arm|holster/.test(p)) return 'sidearm';
        if (/gadget|utility|multi_?tool/.test(p) || /multitool/.test(c)) return 'tool';
        for (const s of ['helmet', 'torso', 'arms', 'legs', 'undersuit', 'backpack']) if (p.includes(s)) return s;
        return /core/.test(p) ? 'torso' : null;
    }
    const KNOWN = { behr_rifle_ballistic_01: 'P4-AR 步槍', behr_smg_ballistic_01: 'P8-SC 衝鋒槍', behr_lmg_ballistic_01: 'FS-9 輕機槍', behr_sniper_ballistic_01: 'P6-LR 狙擊槍', klwe_pistol_energy_01: 'Arclight 手槍', klwe_rifle_energy_01: 'Gallant 步槍', klwe_smg_energy_01: 'Lumin V 衝鋒槍', klwe_sniper_energy_01: 'Arrowhead 狙擊槍', klwe_lmg_energy_01: 'Demeco 輕機槍', gmni_pistol_ballistic_01: 'LH86 手槍', gmni_rifle_ballistic_01: 'S71 步槍', gmni_smg_ballistic_01: 'C54 衝鋒槍', ksar_rifle_energy_01: 'Karna 步槍', ksar_smg_energy_01: 'Custodian 衝鋒槍', grin_multitool_01: 'Pyro RYT 多功能工具' };
    const WORD = { rifle: '步槍', smg: '衝鋒槍', shotgun: '霰彈槍', sniper: '狙擊槍', lmg: '輕機槍', pistol: '手槍', launcher: '發射器', multitool: '多功能工具', medgun: '醫療槍', tractor: '牽引光束', energy: '能量', ballistic: '實彈', heavy: '重型', medium: '中型', light: '輕型', helmet: '頭盔', core: '胸甲', arms: '臂甲', legs: '腿甲', undersuit: '內襯', backpack: '背包', armor: '護甲', flightsuit: '飛行服' };
    function gearName(cls) {
        const id = Object.keys(KNOWN).find(k => cls.toLowerCase().startsWith(k)); if (id) return KNOWN[id];
        const bits = cls.split('_').filter(x => !/^\d+$/.test(x));
        const rank = x => /^(heavy|medium|light)$/i.test(x) ? 1 : WORD[x.toLowerCase()] ? 2 : 0; // 廠牌、重量、種類
        const part = bits.some(x => /^(core|arms|legs|helmet|backpack|undersuit)$/i.test(x));
        return bits.filter(x => !(part && /^armor$/i.test(x))).map((x, i) => [rank(x), WORD[x.toLowerCase()] || (i ? x : x.toUpperCase())]).sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' ');
    }
    // 掛點清單 → 部位清單
    function wear(items) {
        const out = {};
        for (const [port, cls] of Object.entries(items || {})) { const s = slotOf(port, cls); if (s && cls && !out[s]) out[s] = gearName(cls); }
        return out;
    }
    window.Gear = { SLOTS, wear, demo: { helmet: '重型 頭盔', torso: '重型 胸甲', arms: '重型 臂甲', legs: '中型 腿甲', undersuit: '內襯', backpack: '重型 背包', gun1: 'P4-AR 步槍', sidearm: 'Arclight 手槍', tool: 'Pyro RYT 多功能工具', hand: 'P8-SC 衝鋒槍' } };
})();
