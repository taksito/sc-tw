/* 3D 全像圖示：用簡單幾何拼出飛船輪廓，不含遊戲模型檔。
   座標：x 駕駛的左側、y 上、z 機鼻方向；loft 的每一段是 [位置, 寬, 高, y偏移, x偏移]。 */
(function () {

    // 16 邊的圓角截面；每段之間用不會過衝的曲線補中間截面，輪廓才會平滑
    const FINE = [...Array(16)].map((_, i) => { const a = (i + .5) / 16 * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), p = .72; return [Math.sign(c) * Math.abs(c) ** p, Math.sign(n) * Math.abs(n) ** p]; });
    function smooth(secs) {
        const n = secs.length, at = i => secs[i].concat([0, 0, 0]).slice(0, 5), P = secs.map((_, i) => at(i)); if (n < 3) return P.map(q => [q, true]);
        const slope = (i, k) => (P[i + 1][k] - P[i][k]) / ((P[i + 1][0] - P[i][0]) || 1e-6);
        const tan = (i, k) => { if (!i || i === n - 1) return slope(i ? n - 2 : 0, k); const a = slope(i - 1, k), b = slope(i, k); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
        const out = [];
        for (let i = 0; i < n - 1; i++) {
            const h = P[i + 1][0] - P[i][0], steps = Math.max(1, Math.min(4, Math.round(Math.abs(h) / .09)));
            for (let j = 0; j < steps; j++) {
                const t = j / steps, q = [P[i][0] + h * t];
                for (let k = 1; k < 5; k++) q.push(P[i][k] * (2 * t ** 3 - 3 * t * t + 1) + h * tan(i, k) * (t ** 3 - 2 * t * t + t) + P[i + 1][k] * (3 * t * t - 2 * t ** 3) + h * tan(i + 1, k) * (t ** 3 - t * t));
                out.push([q, !j]);
            }
        }
        out.push([P[n - 1], true]); return out;
    }

    function mesh() {
        const faces = [], glows = [], tails = [];
        // 把一圈圈截面接成表面；key 是原始截面，只有那裡畫亮線，其餘是細線
        const skin = (rings, key) => {
            const n = rings[0].length;
            for (let i = 1; i < rings.length; i++) for (let k = 0; k < n; k++) { const m = (k + 1) % n, f = [rings[i - 1][k], rings[i - 1][m], rings[i][m], rings[i][k]]; f.edge = [key[i - 1], k % 4 === 3, key[i], k % 4 === 0]; faces.push(f); }
            faces.push(rings[0].slice(), rings[rings.length - 1].slice().reverse());
        };
        const tube = (secs, mirror, ring) => { for (const s of mirror ? [1, -1] : [1]) { const q = smooth(secs); skin(q.map(([p]) => ring(s, p)), q.map(x => x[1])); } return api; };
        const api = {
            faces, glows, tails,
            // 沿 z 軸的機身；mirror 時左右各一份
            body(secs, mirror) {
                // 沒有另外畫噴口的船，從最後端的機身或引擎艙發光
                const [z, w, h, y = 0, x = 0] = secs[0]; if (z <= -.75 && Math.min(w, h) > .05) for (const s of mirror ? [1, -1] : [1]) tails.push([[s * x, y, z - .01], Math.min(w, h) * .8]);
                return tube(secs, mirror, (s, [z, w, h, y, x]) => FINE.map(([a, b]) => [s * x + a * w, y + b * h, z])); },
            // 沿 y 軸的柱體（人物、輪子用）：[y, 寬, 深, x偏移, z偏移]
            limb(secs, mirror) { return tube(secs, mirror, (s, [y, w, d, x, z]) => FINE.map(([a, b]) => [s * x + a * w, y, z + b * d])); },
            // 兩點之間的長槍；grip 時多畫握把
            stick(a, b, grip) {
                const at = (t, w, h) => FINE.map(([c, d]) => [a[0] + (b[0] - a[0]) * t + c * w, a[1] + (b[1] - a[1]) * t + (Math.abs(b[2] - a[2]) > .3 ? d * h : 0), a[2] + (b[2] - a[2]) * t + (Math.abs(b[2] - a[2]) > .3 ? 0 : d * h)]);
                skin([[0, .022, .05], [.22, .024, .045], [.25, .03, .06], [.6, .03, .055], [.63, .014, .018], [1, .012, .014]].map(q => at(...q)), [1, 0, 1, 1, 1, 1]);
                if (grip) api.limb([[a[1] - .02, .014, .025, a[0], a[2] + .2], [a[1] - .13, .014, .025, a[0], a[2] + .17]]);
                return api;
            },
            // 薄翼：點為 [x, z, y]，左右對稱
            wing(pts, t = .018, mirror = true) {
                for (const s of mirror ? [1, -1] : [1]) {
                    const up = pts.map(([x, z, y = 0]) => [s * x, y + t, z]), dn = pts.map(([x, z, y = 0]) => [s * x, y - t, z]);
                    faces.push(up, dn);
                    pts.forEach((_, i) => { const n = (i + 1) % pts.length; faces.push([up[i], up[n], dn[n], dn[i]]); });
                }
                return api;
            },
            // 垂直尾翼：點為 [y, z]，立在 x 處，lean 為外傾量
            fin(pts, x = 0, lean = 0, t = .014) {
                for (const s of x ? [1, -1] : [1]) {
                    const base = Math.min(...pts.map(p => p[0]));
                    const at = o => pts.map(([y, z]) => [s * (x + (y - base) * lean) + o, y, z]);
                    const a = at(t), c = at(-t);
                    faces.push(a, c);
                    pts.forEach((_, i) => { const n = (i + 1) % pts.length; faces.push([a[i], a[n], c[n], c[i]]); });
                }
                return api;
            },
            engine(x, y, z, r, len = .22) {
                for (const s of x ? [1, -1] : [1]) glows.push([[s * x, y, z - .01], r]);
                return api.body([[z, r * .8, r * .8, y, x], [z + len * .3, r, r, y, x], [z + len, r * .85, r * .85, y, x]], x !== 0);
            },
            gun(x, y, z, len = .4, r = .014) {
                return api.body([[z, r, r, y, x], [z + len, r, r, y, x]], x !== 0);
            }
        };
        return api;
    }

    const S = {
        gladius: () => mesh().body([[-.8, .1, .08], [-.45, .17, .12], [0, .15, .14, .02], [.45, .1, .1], [1, .015, .02, -.02]])
            .body([[.05, .05, .02, .15], [.25, .07, .06, .14], [.5, .04, .02, .1]])
            .wing([[.14, .2], [.72, -.38, -.04], [.74, -.62, -.04], [.14, -.55]]).wing([[.1, -.62], [.38, -.88], [.38, -1], [.08, -.86]])
            .fin([[.08, -.35], [.36, -.8], [.36, -.95], [.08, -.8]], .1, .35).engine(.09, 0, -1, .08).gun(.4, -.06, -.2),
        arrow: () => mesh().body([[-.75, .12, .07], [-.3, .16, .1], [.2, .1, .09], [1, .015, .02]])
            .body([[.1, .05, .02, .1], [.28, .06, .05, .1], [.5, .03, .02, .07]])
            .wing([[.12, .35], [.62, -.55], [.62, -.72], [.12, -.6]]).fin([[.06, -.4], [.32, -.78], [.32, -.92], [.06, -.78]], .14, .5)
            .engine(.09, 0, -.95, .07).gun(.3, -.04, -.1, .35),
        hornet: () => mesh().body([[-.8, .16, .12], [-.3, .24, .17], [.2, .2, .17], [.6, .12, .12], [1, .03, .03]])
            .body([[.2, .07, .03, .17], [.42, .09, .07, .15], [.65, .05, .02, .11]]).body([[-.35, .1, .04, .2], [-.1, .1, .07, .22], [.05, .06, .03, .2]])
            .wing([[.2, .1], [.66, -.2, -.08], [.7, -.52, -.08], [.2, -.5]]).body([[-.5, .05, .06, -.08, .7], [.1, .04, .04, -.08, .7]], true)
            .fin([[.12, -.4], [.4, -.75], [.4, -.95], [.1, -.8]], .16, .4).engine(.13, 0, -1, .11).gun(.7, -.08, .05, .4, .02),
        sabre: () => mesh().body([[-.6, .2, .07], [0, .2, .11], [.4, .11, .09], [1, .02, .02]]).body([[.1, .06, .02, .1], [.3, .07, .05, .1], [.52, .03, .02, .06]])
            .wing([[.15, .3], [.5, 0, .02], [.86, .28, -.1], [.6, -.5, 0], [.15, -.6]]).fin([[.05, -.3], [.24, -.7], [.24, -.86], [.05, -.65]], .22, .9)
            .engine(.14, 0, -.8, .08).gun(.42, 0, 0, .4),
        f8: () => mesh().body([[-.85, .22, .13], [-.3, .28, .17], [.25, .2, .16], [.7, .1, .09], [1, .03, .03]]).body([[.2, .07, .03, .17], [.42, .08, .06, .16], [.62, .05, .02, .11]])
            .wing([[.24, .2], [.56, .05, -.03], [.9, -.45, -.1], [.88, -.68, -.1], [.24, -.6]]).fin([[.12, -.35], [.42, -.72], [.42, -.95], [.12, -.85]], .24, .45)
            .engine(.12, .03, -1.02, .1).engine(.28, -.02, -.95, .08).gun(.36, -.05, .05, .45, .02),
        vanguard: () => mesh().body([[-.85, .14, .13], [-.3, .18, .16], [.4, .17, .16], [.8, .1, .1], [1, .04, .04]]).body([[-.7, .13, .13, 0, .42], [-.2, .15, .15, 0, .42], [.25, .08, .08, 0, .42]], true)
            .wing([[.15, .1], [.95, -.35, -.02], [.95, -.6, -.02], [.15, -.55]], .025).fin([[.1, -.6], [.36, -.88], [.36, -1], [.08, -.9]], .42, .2).engine(.42, 0, -.95, .13).body([[-.2, .07, .04, .2], [.02, .07, .04, .2]]).gun(.06, -.1, .7, .4, .018),
        avenger: () => mesh().body([[-.8, .16, .13], [-.3, .2, .17], [.2, .17, .17], [.6, .11, .12], [1, .03, .04, -.03]]).body([[.3, .08, .03, .16], [.5, .09, .06, .13], [.72, .05, .02, .08]])
            .wing([[.18, -.05], [.78, -.35, -.02], [.82, -.65, -.02], [.18, -.55]]).fin([[.12, -.45], [.42, -.82], [.42, -1], [.12, -.85]], .12, .3).engine(0, 0, -1.02, .15).gun(.5, -.06, -.3, .5),
        cutlass: () => mesh().body([[-.85, .2, .15], [-.4, .26, .19], [.25, .24, .18], [.6, .2, .15], [.9, .12, .09], [1, .05, .04]]).body([[.5, .1, .03, .15], [.7, .11, .06, .1], [.9, .06, .02, .06]])
            .wing([[.24, -.1, .06], [.56, -.2, .06], [.56, -.52, .06], [.24, -.6, .06]], .03).body([[-.8, .11, .11, .06, .66], [-.4, .15, .15, .06, .66], [.1, .1, .1, .06, .66]], true).engine(.66, .06, -.98, .12)
            .fin([[.15, -.55], [.4, -.85], [.4, -1], [.15, -.88]], .18, .3).body([[-.25, .09, .05, .22], [-.02, .09, .05, .22]]).gun(.05, .24, -.05, .3).gun(.5, -.08, 0, .4),
        freelancer: () => mesh().body([[-.9, .2, .15], [-.4, .24, .18], [.35, .22, .18], [.75, .16, .15], [1, .07, .07]]).body([[.55, .17, .08, .04], [.86, .13, .07, .03]])
            .body([[-.7, .1, .14, 0, .4], [-.1, .12, .15, 0, .4], [.15, .06, .08, 0, .4]], true).engine(.4, 0, -.92, .12).wing([[.5, -.2], [.66, -.3], [.66, -.6], [.5, -.6]]).gun(.28, -.08, .4, .4).body([[-.95, .1, .07, .18], [-.75, .1, .07, .18]]),
        constellation: () => mesh().body([[-.85, .13, .1], [-.5, .17, .14], [.4, .17, .13], [.65, .12, .1], [1, .06, .05]]).body([[.6, .13, .04, .07], [.82, .11, .06, .05], [.98, .05, .03, .03]])
            .wing([[.15, -.4, .12], [.46, -.55, .22], [.46, -.8, .22], [.15, -.75, .12]]).wing([[.15, -.4, -.1], [.46, -.55, -.18], [.46, -.8, -.18], [.15, -.75, -.1]])
            .body([[-.9, .07, .07, .22, .48], [-.35, .08, .08, .22, .48], [-.15, .04, .04, .22, .48]], true).body([[-.9, .07, .07, -.18, .48], [-.35, .08, .08, -.18, .48], [-.15, .04, .04, -.18, .48]], true)
            .body([[-.05, .07, .04, .16], [.12, .07, .04, .16]]).gun(.2, -.1, .4, .4),
        prospector: () => mesh().body([[-.6, .12, .12], [-.2, .18, .17], [.3, .16, .17], [.65, .13, .13], [.85, .05, .06]]).body([[.35, .12, .05, .13], [.62, .12, .07, .08], [.82, .06, .03, .03]])
            .body([[-.85, .1, .13, .02, .42], [-.4, .13, .17, .02, .42], [.1, .1, .12, .02, .42], [.3, .04, .05, .02, .42]], true).wing([[.14, 0, .04], [.4, -.05, .04], [.4, -.4, .04], [.14, -.4, .04]], .03)
            .fin([[.12, -.5], [.34, -.8], [.34, -.98], [.12, -.85]], .42, .1).body([[.6, .035, .035, -.14], [1, .025, .025, -.14]]).body([[-.55, .07, .07, -.2, .16], [-.05, .07, .07, -.2, .16]], true),
        mole: () => mesh().body([[-.8, .2, .15], [-.3, .24, .2], [.3, .22, .2], [.6, .18, .17], [.78, .1, .1]]).body([[-.85, .14, .16, 0, .5], [-.4, .17, .2, 0, .5], [.15, .13, .15, 0, .5]], true)
            .body([[-.5, .3, .05, .2], [.1, .3, .05, .2]]).body([[.55, .05, .05, -.17], [1, .03, .03, -.17]]).body([[.1, .05, .05, -.1, .62], [.6, .03, .03, -.1, .62]], true).engine(.5, 0, -1, .14)
            .body([[-.6, .08, .08, -.24, .2], [.05, .08, .08, -.24, .2]], true),
        vulture: () => mesh().body([[-.75, .2, .17], [-.2, .25, .2], [.25, .2, .18], [.5, .12, .13]]).body([[.1, .13, .1, .14, .0], [.42, .12, .1, .12], [.6, .06, .05, .1]])
            .body([[-.3, .07, .08, -.02, .42], [.4, .06, .07, -.02, .42], [.95, .03, .05, -.02, .34]], true).wing([[.2, -.05], [.42, 0], [.42, -.3], [.2, -.4]], .035).engine(.18, .03, -.95, .13).fin([[.15, -.4], [.42, -.7], [.42, -.85], [.15, -.7]], .2, .5),
        raft: () => mesh().body([[-.85, .28, .1, .16], [.45, .28, .1, .16], [.7, .2, .1, .12]]).body([[.45, .2, .17, .04], [.8, .18, .15, .02], [1, .1, .08, 0]])
            .body([[-.75, .11, .11, -.08, .26], [.35, .11, .11, -.08, .26]], true).body([[-.75, .11, .11, -.08], [.35, .11, .11, -.08]]).body([[-.95, .1, .12, .14, .46], [-.5, .12, .14, .14, .46], [-.3, .06, .08, .14, .46]], true),
        cutter: () => mesh().body([[-.65, .24, .2], [-.1, .28, .25], [.35, .26, .23], [.7, .18, .15], [.85, .08, .07]]).body([[.3, .15, .06, .2], [.55, .15, .08, .13], [.8, .08, .04, .05]])
            .body([[-.8, .1, .12, 0, .42], [-.3, .13, .14, 0, .42], [.1, .08, .09, 0, .42]], true).engine(.42, 0, -.95, .11).fin([[.2, -.35], [.42, -.65], [.42, -.8], [.18, -.65]], .14, .3),
        nomad: () => mesh().body([[-.85, .26, .07, -.05], [.1, .26, .07, -.05], [.3, .2, .14], [.7, .15, .12], [1, .05, .04]]).body([[.3, .12, .05, .1], [.55, .12, .06, .08], [.8, .06, .02, .05]])
            .body([[-.95, .1, .1, .06, .42], [-.5, .12, .12, .06, .42], [0, .08, .08, .06, .42]], true).wing([[.5, -.3, .06], [.78, -.45, .1], [.78, -.65, .1], [.5, -.7, .06]]).body([[-.7, .16, .08, .1], [-.05, .16, .08, .1]]),
        aurora: () => mesh().body([[-.7, .12, .1], [-.2, .15, .13], [.35, .13, .13], [.7, .09, .09], [1, .03, .03]]).body([[.35, .07, .03, .12], [.55, .08, .05, .09], [.75, .04, .02, .06]])
            .wing([[.12, -.15], [.5, -.35, -.06], [.5, -.75, -.06], [.12, -.6]]).body([[-.95, .06, .07, -.05, .46], [-.3, .07, .08, -.05, .46]], true).engine(.09, 0, -.92, .08),
        mustang: () => mesh().body([[-.5, .1, .1], [0, .15, .13], [.4, .14, .13], [.75, .08, .08], [1, .02, .02]]).body([[.3, .09, .04, .11], [.55, .09, .06, .08], [.8, .04, .02, .04]])
            .wing([[.12, -.05], [.4, -.45], [.8, -.55, -.05], [.8, -.7, -.05], [.12, -.45]]).engine(.2, .05, -.85, .1, .5).gun(.6, -.05, -.6, .4),
        origin: () => mesh().body([[-.85, .12, .09], [-.3, .2, .13], [.2, .17, .13], [.65, .08, .08], [1, .015, .015]]).body([[.05, .07, .03, .13], [.28, .08, .05, .12], [.55, .04, .02, .08]])
            .wing([[.17, .1], [.55, -.3, -.02], [.6, -.8, -.02], [.17, -.65]]).fin([[.1, -.4], [.38, -.85], [.38, -1], [.08, -.85]], .1, .6).engine(0, 0, -1, .12).engine(.24, 0, -.92, .07),
        guardian: () => mesh().body([[-.6, .12, .1], [0, .17, .14], [.45, .13, .12], [.8, .06, .06], [1, .02, .02]]).body([[.2, .07, .03, .14], [.42, .08, .05, .12], [.65, .04, .02, .07]])
            .body([[-.85, .1, .14, 0, .46], [-.35, .13, .17, 0, .46], [.2, .08, .1, 0, .46], [.45, .02, .03, 0, .46]], true).wing([[.14, .1], [.4, 0], [.4, -.4], [.14, -.45]], .03).engine(.46, 0, -1, .11).gun(.24, -.12, .1, .75, .026),
        perseus: () => mesh().body([[-.9, .22, .12], [-.4, .27, .15], [.3, .24, .14], [.75, .14, .09], [1, .05, .04]]).wing([[.25, -.1], [.56, -.35], [.56, -.8], [.25, -.8]], .03)
            .body([[-.95, .1, .08, 0, .54], [-.4, .11, .09, 0, .54]], true).body([[.05, .1, .05, .18], [.32, .1, .05, .18]]).gun(.045, .19, .3, .42, .018).body([[-.15, .1, .05, -.17], [.12, .1, .05, -.17]]).gun(.045, -.18, .1, .42, .018).body([[-.55, .12, .06, .2], [-.25, .12, .06, .2]]).engine(.14, 0, -1.02, .1),
        caterpillar: () => mesh().body([[-.9, .22, .17], [.55, .22, .17], [.62, .17, .13]]).body([[-.55, .235, .185], [-.5, .235, .185]]).body([[-.15, .235, .185], [-.1, .235, .185]]).body([[.25, .235, .185], [.3, .235, .185]])
            .body([[.6, .13, .11, 0], [1, .08, .06, 0]]).body([[.35, .09, .09, .05, -.38], [.75, .08, .08, .05, -.38], [.92, .04, .04, .05, -.38]]).body([[-1, .09, .13, 0, .36], [-.55, .1, .15, 0, .36]], true),
        starlifter: () => mesh().body([[-.95, .1, .08, .1], [-.5, .26, .18], [.3, .28, .2], [.75, .22, .17], [1, .08, .07, -.03]]).body([[.6, .12, .04, .17], [.8, .12, .05, .1]])
            .wing([[.26, .25, .1], [.92, -.15, .06], [.92, -.4, .06], [.26, -.35, .1]], .03).body([[-.5, .08, .08, .04, .62], [0, .1, .1, .04, .62], [.2, .07, .07, .04, .62]], true).fin([[.1, -.6], [.46, -.9], [.46, -1.05], [.1, -.95]], .14, .5),
        bighauler: () => mesh().body([[-.95, .2, .14], [-.4, .24, .17], [.5, .22, .16], [.8, .15, .12], [1, .06, .05]]).body([[.55, .14, .05, .14], [.85, .11, .05, .08]])
            .wing([[.22, -.1, .04], [.5, -.25, .04], [.5, -.75, .04], [.22, -.7, .04]], .035).body([[-1, .1, .11, .04, .52], [-.45, .12, .13, .04, .52], [-.1, .06, .07, .04, .52]], true).body([[-.2, .08, .04, .2], [0, .08, .04, .2]]),
        reclaimer: () => mesh().body([[-.9, .3, .22], [-.2, .34, .27], [.4, .28, .24], [.7, .16, .16]]).body([[.5, .15, .1, .2], [.95, .1, .08, .16]]).body([[.3, .05, .06, -.2, .2], [1, .03, .05, -.26, .12]], true)
            .body([[-1, .13, .17, .05, .5], [-.4, .16, .2, .05, .5], [0, .1, .12, .05, .5]], true),
        hull: () => mesh().body([[-.75, .05, .05], [.6, .05, .05]]).body([[.55, .15, .12], [.8, .16, .13], [1, .07, .06]]).body([[-1, .16, .14], [-.7, .2, .17], [-.62, .12, .1]])
            .body([[-.55, .11, .11, .17, .17], [.45, .11, .11, .17, .17]], true).body([[-.55, .11, .11, -.17, .17], [.45, .11, .11, -.17, .17]], true),
        capital: () => mesh().body([[-1, .16, .09], [-.5, .2, .11], [.3, .17, .1], [.75, .11, .07], [1, .05, .03]]).body([[-.65, .1, .05, .15], [-.3, .1, .06, .15], [-.15, .05, .03, .13]]).body([[-.55, .05, .05, .24], [-.42, .05, .05, .24]])
            .body([[-1.02, .07, .08, 0, .28], [-.45, .08, .09, 0, .28], [-.15, .03, .04, 0, .28]], true).body([[.1, .05, .03, .11], [.22, .05, .03, .11]]).gun(.02, .12, .2, .18, .01).wing([[.18, -.3], [.36, -.5], [.36, -.8], [.18, -.8]], .02),
        rover: () => mesh().body([[-.85, .32, .14, .05], [-.2, .36, .16, .06], [.5, .33, .14, .04], [.85, .24, .08]]).body([[-.45, .24, .1, .28], [.2, .24, .11, .28], [.45, .17, .03, .2]])
            .limb([[-.26, .07, .17, .42, .55], [.08, .07, .17, .42, .55]], true).limb([[-.26, .07, .17, .42, -.05], [.08, .07, .17, .42, -.05]], true).limb([[-.26, .07, .17, .42, -.6], [.08, .07, .17, .42, -.6]], true),
        tank: () => mesh().body([[-.85, .3, .13], [.6, .32, .13], [.85, .24, .05]]).body([[-.8, .1, .13, -.08, .42], [.75, .1, .13, -.08, .42]], true).body([[-.4, .2, .08, .22], [.15, .2, .09, .22], [.3, .1, .05, .22]]).gun(.06, .23, .25, .7, .028),
        bike: () => mesh().body([[-.8, .07, .08], [-.2, .11, .12], [.35, .08, .1], [1, .02, .03]]).body([[-.7, .05, .06, -.08, .2], [.3, .06, .07, -.08, .2], [.6, .02, .03, -.08, .2]], true).wing([[.08, .1, 0], [.2, .1, -.06], [.2, -.4, -.06], [.08, -.4, 0]], .02),
        person: () => { const m = mesh(); PERSON(m); return m; }
    };

    // 代號比對；先特定船型，再依用途與尺寸退回通用輪廓
    const MAP = [
        [/Gladius|Gladiator|Eclipse|Buccaneer|Talon|Wolf|Merlin|Archimedes|Stingray|SanTokYai/i, 'gladius'], [/Arrow|Hawk|M50|Razor|Skylark/i, 'arrow'], [/Hornet|Hurricane/i, 'hornet'],
        [/Sabre|Fury|Blade|Glaive|Scythe|Stinger|Prowler|Defender/i, 'sabre'], [/F8|Scorpius|Starfighter|Meteor|Mantis/i, 'f8'], [/Vanguard/i, 'vanguard'], [/Avenger/i, 'avenger'],
        [/Guardian/i, 'guardian'], [/Cutlass/i, 'cutlass'], [/Freelancer|Zeus|Spirit/i, 'freelancer'], [/Constellation|Corsair/i, 'constellation'], [/Prospector|Fortune|Golem/i, 'prospector'],
        [/MOLE|MOTH/i, 'mole'], [/Vulture|Salvation/i, 'vulture'], [/RAFT/i, 'raft'], [/Cutter|Pisces|MPUV|Terrapin|SRV/i, 'cutter'], [/Nomad|Intrepid|Clipper/i, 'nomad'], [/Aurora/i, 'aurora'], [/Mustang/i, 'mustang'],
        [/ORIG_(1|3|85|m80)/i, 'origin'], [/Perseus|Hammerhead|Tiburon|Redeemer|Paladin/i, 'perseus'], [/Caterpillar|Ironclad/i, 'caterpillar'], [/Starlifter|Star_Runner/i, 'starlifter'],
        [/Reclaimer/i, 'reclaimer'], [/Hull_/i, 'hull'], [/Idris|Javelin|Polaris|890|Liberator/i, 'capital'],
        [/Nova|Storm|Ballista|Centurion|Spartan/i, 'tank'], [/Nox|Dragonfly|X1|HoverQuad|Pulse|Ranger/i, 'bike']
    ];

    function modelFor(cls, info, type) {
        const hit = MAP.find(([re]) => re.test(cls || ''));
        if (hit) return hit[1];
        if (type === 'gravlev') return 'bike';
        if (type === 'ground' || (info && info[3])) return 'rover';
        if (!info) return 'gladius';
        return /Fighter|Racing|Starter|Interceptor/.test(info[2]) ? 'gladius' : info[1] >= 6 ? 'capital' : info[1] >= 4 ? 'bighauler' : 'freelancer';
    }

    const TINT = { ok: [64, 214, 255], warn: [250, 178, 25], bad: [255, 92, 92] };

    class Hologram {
        constructor(canvas, person) {
            this.cv = canvas; this.g = canvas.getContext('2d');
            this.yaw = 2.5; this.pitch = .42; this.cache = {}; this.state = { model: person ? 'person' : 'gladius', health: 1, faces: null, dim: false, thrust: 0, parts: null }; this.zoom = 1; if (person) { this.yaw = .5; this.spin = .5; }
            this.auto = !matchMedia('(prefers-reduced-motion: reduce)').matches;
            let last = null;
            canvas.addEventListener('pointerdown', e => { last = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
            canvas.addEventListener('pointermove', e => {
                if (!last) return;
                this.yaw += (e.clientX - last[0]) * .008;
                this.pitch = Math.max(-.2, Math.min(1.45, this.pitch + (e.clientY - last[1]) * .006));
                last = [e.clientX, e.clientY]; this.held = performance.now(); this.draw();
            });
            const end = () => { last = null; };
            canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
            canvas.addEventListener('dblclick', () => { this.yaw = person ? .5 : 2.5; this.pitch = .42; this.zoom = 1; this.draw(); if (this.onzoom) this.onzoom(1); });
            canvas.addEventListener('wheel', e => { e.preventDefault(); this.zoom = Math.max(.5, Math.min(4, this.zoom * Math.exp(-e.deltaY * .0012))); this.held = performance.now(); this.draw(); if (this.onzoom) this.onzoom(this.zoom); }, { passive: false });
            new ResizeObserver(() => this.draw()).observe(canvas);
            let t0 = 0;
            const tick = t => {
                requestAnimationFrame(tick);
                if (t - t0 < 33) return;
                const dt = Math.min(.1, (t - t0) / 1000); t0 = t;
                if (this.auto && !last && !(this.held && t - this.held < 4000)) this.yaw += dt * .22;
                this.draw(t);
            };
            requestAnimationFrame(tick);
        }
        set(s) { Object.assign(this.state, s); }

        draw(t = 0) {
            const { cv, g, state } = this, dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
            if (!W || !H) return;
            if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
            g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
            const person = state.model === 'person', pitch = person ? .1 : this.pitch;
            const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
            const R = this.zoom * (person ? Math.min(W / 1.25, H / 2.2) : Math.min(W / 3.1, H / (1.3 + 2.15 * Math.abs(sp))));
            const P = ([x, y, z]) => {
                const a = x * cy + z * sy, b = -x * sy + z * cy, u = y * cp - b * sp, d = y * sp + b * cp, k = 4.6 / (4.6 - d);
                return [W / 2 + a * R * k, H / 2 - u * R * k, d];
            };
            const tint = TINT[state.health < .35 ? 'bad' : state.health < .7 ? 'warn' : 'ok'], rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
            const floor = person ? -1 : -.34;
            g.lineWidth = 1;
            for (const r of person ? [.35, .55] : [.45, .9, 1.35]) this.arc(P, r, floor, 0, Math.PI * 2, rgba(TINT.ok, .13), 1);
            if (!person) for (let i = 0; i < 24; i++) {
                const a = i / 24 * Math.PI * 2, p = P([Math.sin(a) * 1.35, floor, Math.cos(a) * 1.35]), q = P([Math.sin(a) * 1.41, floor, Math.cos(a) * 1.41]);
                g.strokeStyle = rgba(TINT.ok, .3); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
            }
            const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, R * 1.25);
            glow.addColorStop(0, rgba(tint, state.dim ? .05 : .2)); glow.addColorStop(1, rgba(tint, 0)); g.fillStyle = glow; g.fillRect(0, 0, W, H);
            const walls = !person && state.faces && state.faces.length ? this.walls(P, state.faces) : [];
            walls.filter(w => w.d < 0).forEach(w => this.wall(w)); // 船後方的護盾先畫
            const model = this.cache[state.model] ||= S[state.model](), parts = state.parts;
            const list = [];
            for (const f of model.faces) {
                const on = !f.slot || !parts || parts[f.slot] || (f.slot === 'visor' && parts.helmet);
                if (!on && /^(gun|sidearm|tool|hand|backpack|visor)/.test(f.slot)) continue; // 沒帶的東西不畫
                const p = f.map(P), u = [f[1][0] - f[0][0], f[1][1] - f[0][1], f[1][2] - f[0][2]], v = [f[2][0] - f[0][0], f[2][1] - f[0][1], f[2][2] - f[0][2]];
                const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0], n = Math.hypot(nx, ny, nz) || 1;
                // 面向觀看者的程度：越側面越亮，形成全像圖的發光輪廓
                const facing = Math.abs((ny * sp + (-nx * sy + nz * cy) * cp) / n);
                let d = 0; for (const q of p) d += q[2];
                list.push({ p, d: d / p.length, l: Math.abs(ny / n), rim: (1 - facing) ** 2, edge: f.edge, on, hot: /^(gun|sidearm|tool|hand|visor)/.test(f.slot || '') });
            }
            list.sort((a, b) => a.d - b.d);
            const dim = state.dim ? .4 : 1;
            g.lineJoin = 'round';
            for (const { p, d, l, rim, edge, on, hot } of list) {
                const c = hot && state.health >= .7 ? [170, 238, 255] : tint, near = Math.max(0, Math.min(1, (d + 1) / 2)), k = on ? dim : dim * .35;
                g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath();
                // 深色底擋住後方線條，再加上半透明藍，合成一次畫完
                const a = (.08 + .26 * l + .5 * rim) * k, w = i => Math.round([4, 14, 26][i] * (1 - a) + c[i] * a);
                g.fillStyle = `rgba(${w(0)},${w(1)},${w(2)},${state.dim ? .6 : .86})`; g.fill();
                const faint = rgba(c, (.1 + .12 * near) * k), bright = rgba(c, (.4 + .45 * near) * k);
                if (!edge) { g.strokeStyle = bright; g.lineWidth = .9; g.stroke(); continue; }
                g.strokeStyle = faint; g.lineWidth = .5; g.stroke();
                g.strokeStyle = bright; g.lineWidth = .9; g.beginPath();
                edge.forEach((on, i) => { if (on) { const q = p[(i + 1) % 4]; g.moveTo(p[i][0], p[i][1]); g.lineTo(q[0], q[1]); } });
                g.stroke();
            }
            if (state.thrust > 0 && !state.dim) for (const [at, r] of model.glows.length ? model.glows : model.tails.some(q => q[0][0]) ? model.tails.filter(q => q[0][0]) : model.tails) { // 引擎火光
                const q = P(at), away = Math.max(0, -(cy * cp)) * .75 + .25, rr = r * R * (1.6 + 1.4 * state.thrust);
                const f = g.createRadialGradient(q[0], q[1], 0, q[0], q[1], rr);
                f.addColorStop(0, `rgba(225,248,255,${.85 * away})`); f.addColorStop(.3, rgba(TINT.ok, .5 * away)); f.addColorStop(1, rgba(TINT.ok, 0));
                g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = f; g.fillRect(q[0] - rr, q[1] - rr, rr * 2, rr * 2); g.restore();
            }
            if (this.auto) { // 掃描光帶
                const y = ((t / 3800) % 1) * H, band = g.createLinearGradient(0, y - 40, 0, y);
                band.addColorStop(0, rgba(tint, 0)); band.addColorStop(1, rgba(tint, .3));
                g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = band; g.fillRect(0, y - 40, W, 40); g.restore();
            }
            walls.filter(w => w.d >= 0).forEach(w => this.wall(w));
            if (walls.length) this.labels(P, state.faces);
        }

        arc(P, r, y, a0, a1, style, width) {
            const g = this.g; g.beginPath();
            for (let i = 0, n = Math.max(6, Math.ceil((a1 - a0) * 14)); i <= n; i++) { const a = a0 + (a1 - a0) * i / n, p = P([Math.sin(a) * r, y, Math.cos(a) * r]); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
            g.strokeStyle = style; g.lineWidth = width; g.stroke();
        }

        // 護盾面順序（官方文件）：前、後、左、右；左右以駕駛視角為準
        segments(n) {
            const PI = Math.PI;
            return n === 1 ? [[0, 2 * PI, '全']] : n === 2 ? [[-PI / 2, PI / 2, '前'], [PI / 2, 3 * PI / 2, '後']]
                : [[-PI / 4, PI / 4, '前'], [3 * PI / 4, 5 * PI / 4, '後'], [PI / 4, 3 * PI / 4, '左'], [-3 * PI / 4, -PI / 4, '右']];
        }

        // 每一面是一段發光的弧形矮牆，拆成小片才能和船身分前後
        walls(P, f) {
            const out = [];
            this.segments(f.length).forEach(([a0, a1], i) => {
                const v = f[i]; if (v == null) return;
                const gap = f.length === 1 ? 0 : .07, n = Math.ceil((a1 - a0) * 9), r = 1.24, y0 = -.32, y1 = -.15, at = k => a0 + gap + (a1 - a0 - gap * 2) * k / n;
                for (let k = 0; k < n; k++) {
                    const [a, b] = [at(k), at(k + 1)], q = (t, y) => P([Math.sin(t) * r, y, Math.cos(t) * r]);
                    const p = [q(a, y0), q(b, y0), q(b, y1), q(a, y1)];
                    out.push({ p, d: (p[0][2] + p[1][2]) / 2, v });
                }
            });
            return out.sort((a, b) => a.d - b.d);
        }

        wall({ p, v }) {
            const g = this.g, c = v < .25 ? TINT.bad : v < .6 ? TINT.warn : TINT.ok, off = v < .02;
            const line = (a, b, w, alpha) => { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokeStyle = `rgba(${c},${alpha})`; g.lineWidth = w; g.stroke(); };
            if (!off) {
                g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath();
                g.fillStyle = `rgba(${c},${.14 + .5 * v})`; g.fill();
                line(p[2], p[3], 8, .1 + .1 * v); // 上緣光暈
            }
            line(p[2], p[3], off ? 1 : 2, off ? .35 : .95); line(p[0], p[1], 1, .5);
        }

        labels(P, f) {
            const g = this.g, px = Math.max(11, parseFloat(getComputedStyle(document.documentElement).fontSize) * .88);
            this.segments(f.length).forEach(([a0, a1, name], i) => {
                const v = f[i]; if (v == null) return;
                const mid = (a0 + a1) / 2, p = P([Math.sin(mid) * 1.52, -.2, Math.cos(mid) * 1.52]), text = `${name} ${Math.round(v * 100)}%`;
                g.font = `600 ${px}px "Microsoft JhengHei","Noto Sans TC",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
                const w = g.measureText(text).width / 2 + 6, x = Math.max(w, Math.min(this.cv.clientWidth - w, p[0])), y = Math.max(px, Math.min(this.cv.clientHeight - px, p[1]));
                g.fillStyle = 'rgba(4,12,22,.82)'; g.fillRect(x - w, y - px * .8, w * 2, px * 1.6);
                g.fillStyle = '#e2e8f0'; g.fillText(text, x, y + 1);
            });
        }
    }
    window.Hologram = Hologram; window.modelFor = modelFor; window.HOLO_MODELS = Object.keys(S);
})();
