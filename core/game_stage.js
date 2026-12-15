// ============================================================
// core/game_stage.js — 遊戲室觀戰台（window.GameStage）
//
// 遊戲室點進一盤時，上面那塊木屋桌面：參賽住戶站在桌邊、棋盤或猜詞卡放桌上，一手一手演出來。
// 畫面、尺寸算法、棋子和住戶的動態照木屋版定稿（局外交接包 dorm-v2/dan-handoff 的 preview/index.html）搬，
// 示範用的固定劇本全換成橋上那盤的真資料（moves／timeline／result）：誰說什麼、誰贏、第幾手都從那裡來，空的就不演。
//
// 住戶的樣子：照 detail.players[i].rid 問橋 /v1/decor 拿「現在整套打扮」（wear），ClawdPortrait.renderStill 一格格畫；
//   底型照住戶本身：codex＝lorde、deepseek 且不是 API 住戶＝whale、小機照它自己的、其他＝crab。
//   不看座位、模型、名字或目前聊天對象選人。每次進局、重拉、換裝通知都重拿，只重畫有變的那位。
// 場景：交誼廳那兩張 SVG（core/assets/lounge/lounge_bg.svg＋lounge_fg.svg 的 table-items）內嵌，id 加前綴免得撞到別的。
//
// 用法（game_room.js）：
//   const st = GameStage.create(host, { api, onStep(n, total, playing) });
//   st.setGame(detail, { step });     // 換一盤：重畫住戶、停在 step（沒給＝最新一手，演一次）
//   st.update(detail);                // 同一盤重拉：她停在最新那手才接著演新的那手；往回看的不跳走
//   st.go(n, { animate }) / st.play() / st.pause() / st.toggle() / st.speed() / st.sound()
//   st.refreshLooks();                // 換裝通知：重問每位的打扮
//   st.dispose();                     // 退回、換局、關窗：停動畫、音效、計時、未畫完的格
// 效能：只在「正在演」或剛換畫面時跑 requestAnimationFrame，停著不跑；畫面被藏起來（子面板關掉只是 display:none）
//   或拆掉就停。住戶的格子縮成 4 倍（128×96）存，一位 64 格約 3MB；先畫站著那 16 格，其他動作背景慢慢補。
// ============================================================
(function () {
    'use strict';

    const R = Math.round, PI = Math.PI;
    const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
    const STATES = ['idle', 'think', 'happy', 'oops'];
    const FR = 16;
    const PXS = 4;                       // 存起來的格子每個像素畫幾倍（renderStill 是 8 倍，4 倍剛好隔一取一不糊）
    const MOVE_T = 0.56;                 // 棋子飛到落點
    const PHASE_T = 0.86;                // 對手反應、結果出來
    const WHO_PHASE_T = 1.36;            // 猜詞：回答出來
    const STEP_T = 2.65, WHO_STEP_T = 3.55, LAST_T = 5.3;
    const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
    const REPLY_TXT = { yes: '是', no: '不是', unsure: '說不準', right: '猜中', wrong: '沒中' };
    const CARD_TINT = [['#ffe7ac', '#e3a84e', '#87ac90'], ['#dfeddf', '#8ab098', '#e29267'], ['#e4e6fb', '#9aa2d6', '#e0b25c'], ['#fbe1e1', '#d69a9a', '#7fa9c4']];
    let _seq = 0;

    function _esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    const _reduce = () => { try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; } };
    function _outer(k) { try { return window[k] || (window.parent && window.parent !== window ? window.parent[k] : null); } catch (_) { return window[k] || null; } }

    // ── 場景：交誼廳的兩張 SVG 拼成木屋（背景＋桌上那組杯子花瓶書）。整個宿舍只抓一次 ──
    function _assetBase() {
        const a = window.__CCR_ASSET_BASE__ || (function () { try { return window.parent && window.parent.__CCR_ASSET_BASE__; } catch (_) { return ''; } })();
        return a ? String(a).replace(/claude\/?$/, 'lounge/') : 'scripts/extensions/third-party/claude-codex-room/core/assets/lounge/';
    }
    async function _text(name) {
        const v = window.__CCR_VER__;
        const url = _assetBase() + name + (v ? '?v=' + v : '');
        let r;
        try { r = await fetch(url); }
        catch (e) { const f = _outer('fetch'); if (typeof f !== 'function' || f === fetch) throw e; r = await f(url); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
    }
    // 從一段 SVG 原文抓出 id="want" 的那個 <g>…</g>（配對巢狀的 <g>）
    function _group(src, want) {
        const at = src.indexOf('id="' + want + '"');
        if (at < 0) return '';
        const start = src.lastIndexOf('<g', at);
        const re = /<g[\s>]|<\/g>/g;
        re.lastIndex = start;
        let depth = 0, m;
        while ((m = re.exec(src))) {
            if (m[0] === '</g>') { depth--; if (!depth) return src.slice(start, m.index + 4); }
            else depth++;
        }
        return '';
    }
    const BISCUIT = '<g id="biscuit"><ellipse rx="8" ry="5" fill="#76401f"/><ellipse cy="-.6" rx="7.25" ry="4.3" fill="#d69045"/>'
        + '<ellipse cy="-1.8" rx="7.1" ry="3.6" fill="#f8bf72"/><path stroke="#854121" stroke-width="1.7" stroke-linecap="round" d="M-3 -2h.6M2 -3h.6M0 0h.6M4 -1h.6"/></g>';
    let _roomJob = null;
    function _room() {
        if (!_roomJob) {
            _roomJob = Promise.all([_text('lounge_bg.svg'), _text('lounge_fg.svg')]).then(([bg, fg]) => {
                const open = bg.indexOf('<svg'), body = bg.indexOf('>', open) + 1, end = bg.lastIndexOf('</svg>');
                let inner = bg.slice(body, end).replace(/<title[\s\S]*?<\/title>|<desc[\s\S]*?<\/desc>/g, '');
                const items = _group(fg, 'table-items');
                inner = inner.replace('</defs>', items + BISCUIT + '</defs>');
                return inner;
            }).catch(() => { _roomJob = null; return ''; });
        }
        return _roomJob;
    }
    // 內嵌時每個 id、url(#…)、href="#…" 都加這台的前綴：同一頁的交誼廳、別台觀戰台不會互相拿錯
    function _prefix(svg, P) {
        return svg.replace(/\sid="([^"]+)"/g, ' id="' + P + '$1"')
            .replace(/url\(#([^)]+)\)/g, 'url(#' + P + '$1)')
            .replace(/(\s(?:xlink:)?href=")#([^"]+)"/g, '$1#' + P + '$2"');
    }

    // ── 住戶的樣子（交接包 source/game-cast.js 的工廠，改成縮小存、先畫站著的） ──
    function createCast(api, onChange) {
        let current = new Map();
        let version = 0;

        async function appearance(rid) {
            const CT = window.ClaudeTerminal;
            const resident = CT && typeof CT.getResident === 'function' ? CT.getResident(rid) : null;
            if (!resident) throw new Error('UNKNOWN_GAME_RESIDENT');
            const provider = resident.provider;
            if (provider === 'xiaoji') {
                const X = _outer('OS_XIAOJI'), RW = window.RoomWear;
                if (!X || typeof X.get !== 'function') throw new Error('NO_XIAOJI');
                const rec = await X.get(rid);
                return { base: X.bodyOf(rec), wear: (!RW || (RW.plain && RW.plain(rec))) ? null : RW.client(rec.wear) };
            }
            const base = provider === 'codex' ? 'lorde' : (provider === 'deepseek' && !resident.api) ? 'whale' : 'crab';
            const st = await api('/v1/decor?rid=' + encodeURIComponent(rid));
            if (!st || !st.wear) throw new Error('MISSING_GAME_WEAR');
            return { base, wear: st.wear };
        }
        async function frame(m, state, f) {
            const CP = window.ClawdPortrait;
            const big = m.scratch || (m.scratch = document.createElement('canvas'));
            await CP.renderStill(big, m.wear, state, f, m.base);
            const cv = document.createElement('canvas');
            cv.width = 32 * PXS; cv.height = 24 * PXS;
            const c = cv.getContext('2d');
            c.imageSmoothingEnabled = false;
            c.drawImage(big, 0, 0, cv.width, cv.height);
            return cv;
        }
        async function fill(m, state, token) {
            for (let f = 0; f < FR; f++) {
                if (m.frames[state][f]) continue;
                const cv = await frame(m, state, f);
                if (token !== version) return false;
                m.frames[state][f] = cv;
            }
            return true;
        }
        async function actor(rid, token) {
            const { base, wear } = await appearance(rid);
            if (token !== version) return null;
            const key = JSON.stringify([base, wear]);
            const prev = current.get(rid);
            if (prev && prev.key === key) return prev;
            const m = { key, base, wear, frames: {} };
            STATES.forEach(s => { m.frames[s] = new Array(FR); });
            if (!(await fill(m, 'idle', token))) return null;
            return m;
        }
        async function refresh(players) {
            const CP = window.ClawdPortrait;
            if (!CP || typeof CP.renderStill !== 'function') { onChange(current, players.map(p => p.rid)); return; }
            const token = ++version;
            const jobs = await Promise.allSettled(players.map(p => actor(p.rid, token)));
            if (version !== token) return;
            const next = new Map(), missing = [];
            jobs.forEach((job, i) => {
                const rid = players[i].rid;
                const value = job.status === 'fulfilled' && job.value ? job.value : current.get(rid);
                if (value) next.set(rid, value);
                if (job.status === 'rejected') missing.push(rid);
            });
            current = next;
            onChange(current, missing);
            // 其他三種動作背景補（拿到前演站著那格；腳底同一點，衣服同一套）。上一輪沒補完的這輪接著補
            for (const m of next.values()) {
                for (const s of STATES) {
                    if (s === 'idle') continue;
                    if (!(await fill(m, s, token))) return;
                }
            }
        }
        function dispose() { ++version; current = new Map(); }
        return { refresh, dispose, get: rid => current.get(rid) };
    }

    // ── 西洋棋：FEN 拆成 {格: 子} ──
    function _fenMap(fen) {
        const rows = String(fen || START_FEN).split(' ')[0].split('/');
        const out = {};
        for (let y = 0; y < 8; y++) {
            let x = 0;
            for (const ch of rows[y] || '') {
                if (/\d/.test(ch)) x += Number(ch);
                else { out['abcdefgh'[x] + (8 - y)] = ch; x++; }
            }
        }
        return out;
    }
    // 五子棋：最後一顆那條線（同色連幾顆、兩端在哪）
    function _gomokuLine(stones, upto) {
        if (!upto) return null;
        const xy = s => { const m = /^([A-O])(\d{1,2})$/.exec(String(s || '')); return m ? [m[1].charCodeAt(0) - 65, Number(m[2])] : null; };
        const own = {};
        for (let j = 0; j < upto; j++) { const p = xy(stones[j]); if (p && j % 2 === (upto - 1) % 2) own[p[0] + ',' + p[1]] = 1; }
        const last = xy(stones[upto - 1]);
        if (!last) return null;
        let best = null;
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
            let a = 0, b = 0;
            while (own[(last[0] + dx * (a + 1)) + ',' + (last[1] + dy * (a + 1))]) a++;
            while (own[(last[0] - dx * (b + 1)) + ',' + (last[1] - dy * (b + 1))]) b++;
            const len = a + b + 1;
            if (!best || len > best.len) best = { len, from: [last[0] - dx * b, last[1] - dy * b], to: [last[0] + dx * a, last[1] + dy * a] };
        }
        return best;
    }

    function create(host, opts) {
        opts = opts || {};
        const P = 'grs' + (++_seq) + '-';
        const root = document.createElement('div');
        root.className = 'grs-root';
        root.innerHTML = '<svg class="grs-interior" aria-hidden="true" preserveAspectRatio="xMidYMin slice" viewBox="0 0 940 450" xmlns="http://www.w3.org/2000/svg"></svg>'
            + '<svg class="grs-furniture" aria-hidden="true" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"></svg>'
            + '<canvas class="grs-actors"></canvas><canvas class="grs-play"></canvas><div class="grs-ov"></div>'
            + '<div class="grs-verdict" hidden></div>';
        host.appendChild(root);
        const $ = q => root.querySelector(q);
        const interior = $('.grs-interior'), furniture = $('.grs-furniture'), ov = $('.grs-ov'), verdict = $('.grs-verdict');
        const actor = $('.grs-actors').getContext('2d'), ctx = $('.grs-play').getContext('2d');

        let disposed = false;
        let W = 0, H = 0, M = 0, T = 0, B = 0, D = 0, Y = 0, K = 0, F = 0, wide = false, seat = 0, scale = 1, font = 14;
        let g = null, kind = '', players = [], total = 0, n = 0;
        let age = 0, time = 0, playing = false, speed = 1, phase = false, landed = false, once = false;
        let raf = 0, prevT = null, dirty = true;
        let castMap = new Map(), missing = [];
        let soundOn = false, audio = null;
        let bulbs = [], leafFlight = null, lastCookie = null;
        let talks = [], names = [], labels = [];
        let ro = null;

        const cast = createCast(opts.api, (next, miss) => { castMap = next; missing = miss || []; _paintNames(); kick(); });

        _room().then(svg => {
            if (disposed || !svg) return;
            interior.innerHTML = _prefix(svg, P);
            bulbs = [...interior.querySelectorAll('#' + P + 'lighting ellipse')].filter(e => e.getAttribute('fill') === 'url(#' + P + 'light)');
            const leaves = interior.querySelector('#' + P + 'window-and-bench g[clip-path]');
            if (leaves) {
                leafFlight = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                leafFlight.innerHTML = '<path d="M-10 2Q-6 -9 9 -1Q5 8 -10 2Z" fill="#819b39" stroke="#5f792a" stroke-width=".8"/><path d="M-11 3L4 -1" stroke="#d8d373" stroke-width="1.4"/>';
                leaves.append(leafFlight);
            }
            layout();
        });

        // ── 每盤的資料 ──
        function seatOf(rid) { return players.findIndex(p => p.rid === rid); }
        function nameOf(rid) { const p = players.find(x => x.rid === rid); return p ? p.name : (rid === 'rae' ? 'Rae' : rid); }
        function moveAt(k) { return g && g.moves ? g.moves[k - 1] : null; }
        function evAt(k) { return g && g.timeline ? g.timeline[k - 1] : null; }
        const last = () => n === total;
        const finished = () => g && g.status !== 'playing';
        // 猜詞：第 k 步時誰頭上貼著什麼（照 timeline 的 word 一張張貼；整局 timeline 沒寫到的，照 standing 一開始就有）
        function labelsAt(k) {
            const out = {}, seen = {};
            (g.timeline || []).forEach(it => { if (it.t === 'word') seen[it.to] = 1; });
            (g.standing || []).forEach(s => { if (s.word && !seen[s.rid]) out[s.rid] = s.word; });
            for (let j = 0; j < k; j++) { const it = g.timeline[j]; if (it.t === 'word') out[it.to] = it.w; }
            return out;
        }
        // 猜詞：第 k 步時誰已經猜中、誰放棄（只看演到這步為止）
        function whoStateAt(k) {
            const st = {};
            for (let j = 0; j < k; j++) {
                const it = g.timeline[j];
                if (it.t === 'guess' && it.a === 'right') st[it.by] = 'solved';
                if (it.t === 'give_up') st[it.by] = 'gone';
            }
            if (k === total && finished()) (g.standing || []).forEach(s => { if (!st[s.rid] && s.out) st[s.rid] = 'gone'; });
            return st;
        }
        function answererOf(it) {
            if (it.a_by === 'auto') return 'auto';
            if (it.a_by) return it.a_by;
            const st = g.standing || players;
            const i = st.findIndex(s => s.rid === it.by);
            return (st[(i + 1) % (st.length || 1)] || {}).rid || '';
        }

        function setGame(detail, o) {
            o = o || {};
            g = detail;
            kind = detail.kind;
            players = (detail.players || []).slice(0, 4);
            total = kind === 'whoami' ? (detail.timeline || []).length : (detail.moves || []).length;
            _buildOverlay();
            layout();
            const step = o.step == null ? total : clamp(o.step, 0, total);
            go(step, { animate: o.step == null && step > 0 && !_reduce() });
            cast.refresh(players);
        }
        function update(detail) {
            if (!g || detail.id !== g.id) { setGame(detail); return; }
            const atEnd = n === total && !playing;
            const oldTotal = total;
            g = detail;
            total = kind === 'whoami' ? (detail.timeline || []).length : (detail.moves || []).length;
            const sameCast = JSON.stringify((detail.players || []).map(p => p.rid)) === JSON.stringify(players.map(p => p.rid));
            players = (detail.players || []).slice(0, 4);
            if (!sameCast) { _buildOverlay(); layout(); }
            if (atEnd && total > oldTotal) go(total, { animate: !_reduce() });     // 新的一手到了：只演這一手
            else if (!playing && !once) go(clamp(n, 0, total), { animate: false, keep: true });   // 正在演的不打斷
            else if (typeof opts.onStep === 'function') opts.onStep(n, total, playing);
            cast.refresh(players);
        }

        // ── 名牌、對話框、頭上的紙 ──
        function _buildOverlay() {
            ov.innerHTML = '';
            talks = []; names = []; labels = [];
            players.forEach((p, i) => {
                const t = document.createElement('div'); t.className = 'grs-talk'; t.hidden = true;
                const nm = document.createElement('div'); nm.className = 'grs-name';
                const lb = document.createElement('div'); lb.className = 'grs-label'; lb.hidden = true;
                ov.append(lb, t, nm);
                talks.push(t); names.push(nm); labels.push(lb);
            });
            _paintNames();
        }
        function _paintNames() {
            players.forEach((p, i) => {
                const nm = names[i];
                if (!nm) return;
                nm.textContent = '';
                if (kind !== 'whoami') {
                    const dot = document.createElement('i');
                    // 五子棋先手黑；西洋棋先手白
                    if ((kind === 'gomoku') === (i === 1)) dot.className = 'is-white';
                    nm.appendChild(dot);
                }
                nm.appendChild(document.createTextNode(p.name || p.rid));
                if (!castMap.get(p.rid) && missing.indexOf(p.rid) >= 0) {
                    const s = document.createElement('small'); s.textContent = '樣子沒載到'; nm.appendChild(s);
                }
            });
        }
        function put(el, x, y) { el.style.setProperty('--x', (x / W * 100) + '%'); el.style.setProperty('--y', (y / H * 100) + '%'); }
        function seatX(i) {
            const N = players.length;
            if (N <= 2) return i ? W - seat : seat;
            const l = W * (wide ? .12 : .14), r = W - l;
            return l + (r - l) * i / (N - 1);
        }

        // ── 量尺寸（定稿的算法；三四人時縮小一點排一排） ──
        function layout() {
            if (disposed) return false;
            const w = root.clientWidth, h = root.clientHeight;
            if (w < 20 || h < 20) return false;
            dirty = true;
            wide = w / h >= 1.19;
            scale = wide ? Math.min(h / 246, w / 420) : Math.min(w / 235, h / 335);
            W = R(w / scale); H = R(h / scale); M = R(W / 2);
            actor.canvas.width = W; actor.canvas.height = H; actor.imageSmoothingEnabled = false;
            const ratio = Math.min(2, window.devicePixelRatio || 1);
            ctx.canvas.width = R(w * ratio); ctx.canvas.height = R(h * ratio);
            ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.height / H, 0, 0);
            B = R(wide ? Math.min(W * .43, H * .88) : Math.min(W * .91, H * .595)); D = R(B * (wide ? .735 : .824));
            Y = R(wide ? H * .936 - D : H * .948 - D); T = wide ? Y - 7 : Y - 36;
            seat = R(wide ? M - B * .5 - (M - B * .5) * .48 : W * .25);
            F = R(wide ? H * .622 : Y - 30);
            K = wide ? Math.min(3.35, (M - B * .5) / 27) : Math.min(2.72, (F - 57) / 16);
            const N = players.length;
            const row = N > 2;
            if (row && wide) {
                // 三四人、寬的：沒有棋盤，桌面放低，大家排一排站在桌子後緣，牌攤在桌上
                Y = R(H * .56); D = H - Y; T = Y - 7;
                F = Y - 4;
                K = Math.min(3.35, (F - 34) / 24, ((W * .76) / (N - 1)) / 30);
            } else if (row) {
                K = Math.min(K, ((W * .72) / (N - 1)) / 30);
            }
            scene();
            font = clamp((wide ? W * .019 : W * .04) * scale, wide ? 12 : 13, wide ? 22 : 19);
            const who = kind === 'whoami';
            const gap = row ? (W * .72) / (N - 1) : 0;
            players.forEach((p, i) => {
                const x = seatX(i);
                const by = Math.max((font * 4.65 + 4) / scale, F - 17 * K - 10 - (who ? 13 : 0));
                const mw = row ? Math.min(gap * 1.7, W * .5) : (wide ? Math.min((M - B * .46) * .93, seat * 1.89) : W * .465);
                const half = mw / 2 + 4;
                put(talks[i], clamp(x, half, W - half), by);
                talks[i].style.fontSize = font + 'px';
                talks[i].style.setProperty('--mw', mw * scale + 'px');
                talks[i].style.setProperty('--tail', ((x - clamp(x, half, W - half)) * scale) + 'px');
                put(names[i], x, F + (wide ? 18 : 11));
                names[i].style.fontSize = Math.max(12, font * (row ? .75 : .85)) + 'px';
                put(labels[i], x, F - K * 13.2 - Math.max(0, 13 / scale - K * 2.1));
                labels[i].style.fontSize = Math.max(12, font * .73) + 'px';
            });
            put(verdict, M, row && wide ? Y + D * .9 : wide ? Y - 14 : Y + D * .89);
            verdict.style.fontSize = font + 'px';
            render();
            return true;
        }

        function scene() {
            furniture.setAttribute('viewBox', [0, 0, W, H].join(' '));
            const top = wide ? Y - 9 : Y - 18, bottom = H - 4;
            root.style.setProperty('--grs-wall-h', (wide ? Math.max(F + 7, T + 30) : top + 10) * 100 / H + '%');
            const l = wide ? Math.min(M - B * .5, W * .174) : 12, r = W - l, sideY = wide ? F - 10 : top + 10;
            const edge = 'M ' + l + ' ' + top + ' H ' + r + ' C ' + (r + 12) + ' ' + top + ',' + (W - 6) + ' ' + (sideY - 7) + ',' + (W + 6) + ' ' + (sideY + 7)
                + ' V ' + (bottom + 9) + ' H -6 V ' + (sideY + 7) + ' C 6 ' + (sideY - 7) + ',' + (l - 12) + ' ' + top + ',' + l + ' ' + top + 'Z';
            let s = '<defs><linearGradient id="' + P + 'tableOak" x2="0" y2="1"><stop stop-color="#efbd80"/><stop offset=".55" stop-color="#e4af6a"/><stop offset="1" stop-color="#d99959"/></linearGradient>'
                + '<pattern id="' + P + 'board-grain" width="110" height="32" patternUnits="userSpaceOnUse"><path d="M6 11q16 -1.8 43 0m8 0h7m12 14q11 -2 28 0M22 23q6 1 14 0" fill="none" stroke="#9c5728" stroke-width=".65" stroke-linecap="round" opacity=".3"/></pattern></defs>'
                + '<path d="' + edge + '" stroke="#673b20" stroke-width="2.2" fill="url(#' + P + 'tableOak)"/>'
                + '<path d="' + edge + '" stroke="#ffdd9f" stroke-width="1.2" fill="url(#' + P + 'board-grain)" transform="translate(0 3)"/>'
                + '<path d="M0 ' + (H - 4) + 'H' + W + '" stroke="#f9c88c" stroke-width="1.4"/><path d="M0 ' + (H - 1.6) + 'H' + W + '" stroke="#ae6d36" stroke-width="3.2"/>';
            if (wide && players.length <= 2) {
                [seat, W - seat].forEach((x, i) => {
                    const k = K / 3;
                    s += '<g transform="translate(' + x + ' ' + F + ') scale(' + k + ')"><ellipse cy="5" rx="33" ry="7.8" fill="#714122" opacity=".22"/>'
                        + '<rect x="-32" y="-5" width="64" height="14" rx="8" fill="' + (i ? '#506678' : '#c78348') + '" stroke="#644125" stroke-width="1.1"/>'
                        + '<ellipse rx="32" ry="7.6" fill="' + (i ? '#8aa7b6' : 'url(#' + P + 'gingham)') + '" stroke="#78522e" stroke-width=".95"/>'
                        + '<ellipse rx="26" ry="5.2" fill="none" stroke="#fff0cf" stroke-dasharray="2 1.5" opacity=".9"/></g>';
                });
            } else {
                for (let i = 0; i < players.length; i++) s += '<ellipse cx="' + seatX(i) + '" cy="' + F + '" rx="' + (K * 8.1) + '" ry="3" fill="#703e20" opacity=".22"/>';
            }
            if (wide) {
                s += '<g transform="translate(' + (seat - 4) + ' ' + (H * .91) + ') scale(.49) translate(-496 -315)"><use href="#' + P + 'table-items"/></g>'
                    + '<g transform="translate(' + (W - seat + 9) + ' ' + (H * .91) + ')">'
                    + '<ellipse cx="1" cy="2" rx="23" ry="8" fill="#70431f" opacity=".2"/><ellipse rx="22" ry="7.5" fill="#e4b777" stroke="#6b4020" stroke-width="1"/>'
                    + '<ellipse cy="-2" rx="22" ry="7.5" fill="#fff5d9" stroke="#80502e" stroke-width=".9"/><ellipse cy="-2" rx="17" ry="5" fill="#f5d69d" stroke="#c58d58" stroke-width=".6"/>'
                    + '<use href="#' + P + 'biscuit" x="-7" y="-4"/><use href="#' + P + 'biscuit" x="7" y="-4"/><use href="#' + P + 'biscuit" y="-8" class="grs-last-cookie"/></g>';
            }
            furniture.innerHTML = s;
            lastCookie = furniture.querySelector('.grs-last-cookie');
        }

        // ── 一步一步 ──
        function go(k, o) {
            o = o || {};
            if (!g) return;
            dirty = true;
            n = clamp(k, 0, total);
            const animate = !!o.animate;
            age = animate ? 0 : 2.15;
            landed = !animate; phase = false;
            once = animate && !playing;
            if (!o.keep) _hideVerdict();
            _setTexts(animate);
            if (!animate) events();
            if (typeof opts.onStep === 'function') opts.onStep(n, total, playing);
            root.dataset.n = n;
            _stamp();
            kick();
        }
        // 測試、讀畫面的工具看得到的：這步棋盤上有幾顆子／這步的 FEN
        function _stamp() {
            if (kind === 'gomoku') root.dataset.stones = String(n);
            else if (kind === 'chess') { const m = moveAt(n); root.dataset.fen = m && m.fen ? m.fen : START_FEN; root.dataset.hl = m ? String(m.mv || '').slice(0, 4) : ''; }
        }
        function _talk(i, text, on, cls) {
            const t = talks[i];
            if (!t) return;
            t.className = 'grs-talk' + (on ? ' is-on' : '') + (cls ? ' ' + cls : '');
            t.textContent = text || '';
            if (text && /\bis-guess\b/.test(cls || '')) {
                const tag = document.createElement('span');
                tag.className = 'grs-guess-tag';
                tag.textContent = '猜';
                t.prepend(tag);
            }
            t.hidden = !text;
        }
        function _pop(el) {
            if (!el || el.hidden || _reduce() || typeof el.animate !== 'function') return;
            try {
                el.getAnimations().forEach(a => a.cancel());
                el.animate([{ opacity: .4, translate: '0 8px', scale: '.97' }, { opacity: 1, translate: '0 -3px', scale: '1.02' }, { translate: '0', scale: '1' }], { duration: 260, easing: 'ease-out' });
            } catch (_) {}
        }
        function _setTexts(animate) {
            talks.forEach((t, i) => _talk(i, '', false));
            names.forEach(nm => nm.classList.remove('is-on'));
            if (kind === 'whoami') { _setWhoTexts(animate); return; }
            labels.forEach(l => { l.hidden = true; });
            const m = moveAt(n), prev = moveAt(n - 1);
            const side = m ? seatOf(m.by) : -1;
            if (side >= 0) names[side].classList.add('is-on');
            if (m && side >= 0 && m.say) { _talk(side, m.say, true); if (animate) _pop(talks[side]); }
            // 對面那位上一句話（淡一點留著）；第一手時對面是接戰帖那句
            const other = side >= 0 ? 1 - side : -1;
            if (other >= 0 && other < players.length) {
                if (prev && seatOf(prev.by) === other && prev.say) _talk(other, prev.say, false);
                else if (n === 1 && other === 1 && g.accept_say) _talk(1, g.accept_say, false);
            }
            if (n === 0 && g.accept_say && players[1]) _talk(1, g.accept_say, true);
        }
        function _setWhoTexts(animate) {
            const words = labelsAt(n), st = whoStateAt(n);
            players.forEach((p, i) => {
                const l = labels[i];
                if (!l) return;
                const w = words[p.rid];
                l.hidden = false;
                l.textContent = w || '？';
                l.className = 'grs-label' + (w ? '' : ' is-empty') + (st[p.rid] === 'solved' ? ' is-solved' : st[p.rid] === 'gone' ? ' is-gone' : '');
            });
            const it = evAt(n);
            if (!it) return;
            const i = seatOf(it.by);
            if (i >= 0) names[i].classList.add('is-on');
            if (it.t === 'word') {
                const to = seatOf(it.to);
                if (to >= 0 && animate) _pop(labels[to]);
                return;
            }
            if (it.t === 'give_up') {
                if (i >= 0 && it.say) { _talk(i, it.say, true); if (animate) _pop(talks[i]); }
                return;
            }
            if (i >= 0) { _talk(i, it.q, true, it.t === 'guess' ? 'is-guess' : ''); if (animate) _pop(talks[i]); }
        }
        // 猜詞：回答出來（等的不先講）
        function _whoAnswer(animate) {
            const it = evAt(n);
            if (!it || (it.t !== 'ask' && it.t !== 'guess') || !it.a) return;
            const who = answererOf(it);
            if (who === 'auto') return;
            const j = seatOf(who);
            if (j < 0) return;
            _talk(j, REPLY_TXT[it.a] + (it.note ? '　' + it.note : ''), false, 'is-reply is-' + it.a);
            if (animate) _pop(talks[j]);
        }

        function _hideVerdict() { verdict.hidden = true; verdict.className = 'grs-verdict'; }
        function _verdict(text, cls, animate) {
            verdict.textContent = text;
            verdict.className = 'grs-verdict' + (cls ? ' ' + cls : '');
            verdict.hidden = !text;
            if (animate) _pop(verdict);
        }
        function _resultLine() {
            const r = g.result || {};
            if (g.status === 'stopped') return ['收掉了', 'is-quiet'];
            if (g.status === 'judging') return ['都沒人猜中，GM 判定中', 'is-quiet'];
            if (kind === 'whoami') {
                const w = r.winners || [];
                if (!w.length) return ['沒有人贏', 'is-quiet'];
                if (w.length > 1 && w.length === players.length) return ['平手', ''];
                return ['★　' + w.map(nameOf).join('、') + (w.length > 1 ? ' 並列' : ' 贏') + '　★', 'is-win'];
            }
            if (!r.winner) return ['和棋', ''];
            return ['★　' + nameOf(r.winner) + ' 贏　★', 'is-win'];
        }
        function _waitLine() {
            if (!g.turn) return '';
            return '等 ' + nameOf(g.turn) + ' 醒來' + (kind === 'whoami' ? '' : '走下一手');
        }
        // 時間到了才發生的事：落子聲、對手反應、結果
        function events(animate) {
            if (!landed && age >= MOVE_T) { landed = true; if (kind !== 'whoami' && n) chime([seatOf((moveAt(n) || {}).by) ? 690 : 460], .12, .105); }
            const pt = kind === 'whoami' ? WHO_PHASE_T : PHASE_T;
            if (phase || age < pt) return;
            phase = true;
            if (kind === 'whoami') {
                _whoAnswer(animate);
                const it = evAt(n);
                if (it && it.a_by === 'auto' && it.a) _verdict(REPLY_TXT[it.a] + '！', it.a === 'right' ? 'is-win' : '', animate);
                else if (it && (it.t === 'ask' || it.t === 'guess') && !it.a) {
                    const who = answererOf(it);
                    _verdict('等 ' + nameOf(who) + ' 回答', 'is-quiet', animate);
                } else if (it && it.t === 'word') _verdict(nameOf(it.by) + ' 幫 ' + nameOf(it.to) + ' 貼了一張', 'is-quiet', animate);
                else if (it && it.t === 'give_up') _verdict(nameOf(it.by) + ' 放棄猜了', 'is-quiet', animate);
                if (animate && it) chime([659, 880]);
            } else {
                const m = moveAt(n);
                if (m && /\+$/.test(m.san || '') && !(last() && finished())) { _verdict('將軍！', '', animate); chime([784, 523], .075, .32); }
                if (last() && g.end_say && g.end_say.by) {
                    const i = seatOf(g.end_say.by);
                    if (i >= 0) { _talk(i, g.end_say.text, true); if (animate) _pop(talks[i]); }
                }
            }
            if (last()) {
                if (finished()) {
                    const [txt, cls] = _resultLine();
                    _verdict(txt, cls, animate);
                    if (animate && cls === 'is-win') chime([523, 659, 784, 1046], .075, .32);
                } else if (verdict.hidden) {
                    const w = _waitLine();
                    if (w) _verdict(w, 'is-quiet', animate);
                }
            }
        }

        // ── 播放 ──
        function stepLen() { return last() ? LAST_T : kind === 'whoami' ? WHO_STEP_T : STEP_T; }
        function visible() { return !disposed && root.isConnected && root.getClientRects().length > 0 && !document.hidden; }
        function kick() {
            dirty = true;
            if (raf || disposed) return;
            raf = requestAnimationFrame(frame);
        }
        function frame(now) {
            raf = 0;
            if (!visible()) { prevT = null; return; }          // 藏起來或拆掉就停；再出現由 ResizeObserver 叫回來
            const dt = prevT == null ? 0 : Math.min((now - prevT) / 1000, .28);
            prevT = now;
            const moving = playing || (once && age < stepLen());
            if (moving) {
                time += dt * speed; age += dt * speed;
                events(true);
                if (age >= stepLen()) {
                    if (playing && !last()) go(n + 1, { animate: true });
                    else if (playing) { playing = false; once = false; if (typeof opts.onStep === 'function') opts.onStep(n, total, false); }
                    else once = false;
                }
            } else if (!dirty) { prevT = null; return; }
            dirty = false;
            render();
            // 停著時燈、葉子、熱氣也停（不在背景一直跑）；只有在演的那段期間跟著動
            if (playing || once) raf = requestAnimationFrame(frame);
            else prevT = null;
        }
        function play() {
            if (!g || !total) return;
            playing = true;
            if (n === total) go(1, { animate: true });               // 在最後一手按播放＝從第一手重演
            else if (n === 0 || age >= stepLen()) go(n + 1, { animate: true });
            else { if (typeof opts.onStep === 'function') opts.onStep(n, total, true); kick(); }
        }
        function pause() { playing = false; once = false; if (typeof opts.onStep === 'function') opts.onStep(n, total, false); kick(); }

        function chime(notes, vol, len) {
            if (!soundOn || !audio || _reduce()) return;
            vol = vol || .05; len = len || .14;
            try {
                notes.forEach((hz, i) => {
                    const o = audio.createOscillator(), a = audio.createGain(), t = audio.currentTime + i * .095;
                    o.type = 'sine'; o.frequency.value = hz;
                    a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(.0001, t + len);
                    o.connect(a).connect(audio.destination); o.start(t); o.stop(t + len);
                });
            } catch (_) {}
        }

        // ── 畫 ──
        function path(points, fill, stroke, width) {
            ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
            if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.lineWidth = width == null ? .6 : width; ctx.strokeStyle = stroke; ctx.stroke(); }
        }
        function ellipse(x, y, a, b, c) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0, a), Math.max(0, b), 0, 0, 2 * PI); ctx.fillStyle = c; ctx.fill(); }
        function textAt(s, x, y, size, c, fnt) { ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillStyle = c; ctx.font = 'bold ' + size + 'px ' + (fnt || 'Consolas,monospace'); ctx.fillText(s, x, y); }
        function box(x, y, w, h, c) { actor.fillStyle = c; actor.fillRect(R(x), R(y), R(w), R(h)); }

        function ambient(t) {
            bulbs.forEach((el, i) => el.setAttribute('opacity', (.76 + .23 * Math.sin(t * 1.8 + i * 2)).toFixed(2)));
            if (leafFlight) {
                const a = (t % 9) / 5;
                leafFlight.setAttribute('transform', 'translate(' + (780 - 203 * a + 15 * Math.cos(a * 13)) + ' ' + (50 + 125 * a + 8 * Math.sin(a * 8)) + ') rotate(' + (a * 390) + ')');
            }
            actor.clearRect(0, 0, W, H);
            if (wide) {
                for (let i = 0; i < 3; i++) {
                    const a = (t * .48 + i / 3) % 1;
                    actor.globalAlpha = (1 - a) * .85;
                    box(seat + 11 + Math.sin(a * 8 + i) * 1.4, H * .91 - 22 - a * 11, 1.4, 2, '#fffcdf');
                    actor.globalAlpha = 1;
                }
            }
        }
        function resident(i, state, t, a) {
            const p = players[i];
            const member = p && castMap.get(p.rid);
            if (!member) return;
            let f = state === 'oops' ? Math.min(14, Math.floor(a * 8)) : Math.floor(t * 7 + i * 3) % 16;
            if (state === 'happy') f = Math.floor(a * 8) % 16;
            if (kind === 'whoami' && labels[i]) {
                const off = state === 'happy' ? [0, 1, 3, 4, 4, 3, 1, 0][f % 8] : 0;
                labels[i].style.translate = '0 ' + R(-off * K * scale) + 'px';
            }
            const cv = member.frames[state][f] || member.frames.idle[f] || member.frames.idle[0];
            if (!cv) return;
            const x = seatX(i);
            actor.save(); actor.translate(x, F);
            actor.shadowColor = '#21172d75'; actor.shadowOffsetY = 2;
            actor.drawImage(cv, R(-16 * K), R(-22 * K), R(32 * K), R(24 * K));
            actor.restore();
        }
        // 這步每個人什麼表情（只照真的發生的事）
        function moods() {
            const out = players.map(() => ['idle', 0]);
            const endNow = last() && finished() && phase;
            const since = Math.max(0, age - (kind === 'whoami' ? WHO_PHASE_T : PHASE_T));
            if (endNow) {
                const r = g.result || {};
                const winners = kind === 'whoami' ? (r.winners || []) : (r.winner ? [r.winner] : []);
                if (g.status === 'done' && winners.length && winners.length < players.length) {
                    players.forEach((p, i) => { out[i] = [winners.indexOf(p.rid) >= 0 ? 'happy' : 'oops', since]; });
                }
                return out;
            }
            if (kind === 'whoami') {
                const it = evAt(n);
                if (!it || (it.t !== 'ask' && it.t !== 'guess')) {
                    if (it && it.t === 'give_up' && phase) { const i = seatOf(it.by); if (i >= 0) out[i] = ['oops', since]; }
                    return out;
                }
                const i = seatOf(it.by), j = seatOf(answererOf(it));
                if (i >= 0 && !phase) out[i] = ['think', 0];
                if (phase && it.a) {
                    if (it.t === 'guess') { if (i >= 0) out[i] = [it.a === 'right' ? 'happy' : 'oops', since]; }
                    else if (j >= 0) out[j] = [it.a === 'yes' ? 'happy' : it.a === 'unsure' ? 'think' : 'idle', since];
                }
                if (out[i] && out[i][0] === 'happy' && since > 1) out[i] = ['idle', 0];
                if (out[j] && out[j][0] === 'happy' && since > 1) out[j] = ['idle', 0];
                return out;
            }
            const m = moveAt(n);
            if (!m || !phase) return out;
            const side = seatOf(m.by), other = 1 - side;
            if (side < 0 || other >= players.length) return out;
            const sharp = /x|\+|#/.test(m.san || '');      // 吃子、將軍
            out[other] = [sharp ? 'oops' : 'think', since];
            if (sharp && since < 1) out[side] = ['happy', since];
            return out;
        }

        function boardPos(u, v) { return [M + (u - .5) * B * (.885 + .115 * v), Y + v * D]; }
        function quad(l, t, r, b) { return [boardPos(l, t), boardPos(r, t), boardPos(r, b), boardPos(l, b)]; }
        function board() {
            const chess = kind === 'chess';
            const edge = quad(0, 0, 1, 1), bottom = dy => edge.map(([x, y]) => [x, y + dy]);
            ctx.lineJoin = 'round'; ctx.lineCap = 'round';
            path(bottom(8), '#76412060', '#76412060', 4); path(bottom(6), '#985129', '#663919', 2);
            path(bottom(3), '#bb5d3d', '#ef9551', 1);
            const grain = ctx.createLinearGradient(M - B * .5, Y, M + B * .5, Y + D);
            ['#ffc979', '#d89954', '#ffc066', '#d3793e'].forEach((c, i) => grain.addColorStop(i / 3, c));
            path(edge, grain, '#59331c', 1.5); path(quad(.01, .012, .99, .989), null, '#ffe29b', .8);
            path(quad(.023, .027, .977, .973), chess ? '#774524' : '#ffdb95', '#9c4c31', 1);
            const p = (u, v) => boardPos((chess ? .051 : .067) + (chess ? .898 : .866) * u, (chess ? .058 : .065) + (chess ? .884 : .86) * v);
            if (chess) chessboard(p); else gomoku(p);
        }
        function gomoku(p) {
            for (let i = 0; i < 50; i++) { const v = (i * .618) % 1; path([p(0, v), p(.52, v + .003), p(1, v)], null, i % 2 ? '#f09b4730' : '#fee29752', .6); }
            for (let i = 0; i < 15; i++) {
                const u = i / 14;
                path([p(0, u), p(1, u)], null, '#935737', .48); path([p(u, 0), p(u, 1)], null, '#935737', .48);
                if (wide || B > 180) { textAt('ABCDEFGHIJKLMNO'[i], ...p(u, 1.045), B * .023, '#884426'); textAt(15 - i, ...p(-.031, u), B * .022, '#884426'); }
            }
            for (const [i, j] of [[3, 3], [3, 11], [7, 7], [11, 3], [11, 11]]) ellipse(...p(i / 14, j / 14), 1.34, 1.1, '#70412f');
            const mv = (g.moves || []).map(m => m.mv);
            const point = s => { const m = /^([A-O])(\d{1,2})$/.exec(String(s || '')); return m ? p((m[1].charCodeAt(0) - 65) / 14, (15 - Number(m[2])) / 14) : null; };
            const r = B * .0278;
            for (let j = 0; j < n - 1; j++) { const q = point(mv[j]); if (q) stone(q[0], q[1], r, j % 2); }
            if (!n) return;
            const q = point(mv[n - 1]);
            if (!q) return;
            const [x, y] = q, side = (n - 1) % 2;
            if (landed) {
                stone(x, y, r, side); target(x, y, r, age);
                const line = phase ? _gomokuLine(mv, n) : null;
                if (line && line.len >= 5) {
                    const a = p(line.from[0] / 14, (15 - line.from[1]) / 14), b = p(line.to[0] / 14, (15 - line.to[1]) / 14);
                    const k = clamp((age - PHASE_T) * 2.6, 0, 1);
                    path([a, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]], null, '#e74d36', 1.7);
                }
            } else {
                const u = age / MOVE_T, si = seatOf((moveAt(n) || {}).by), sx = seatX(si < 0 ? side : si);
                stone(sx * (1 - u) + x * u, (F - 4) * (1 - u) + y * u - Math.sin(PI * u) * H * .16, r * (1 + .3 * Math.sin(PI * u)), side);
            }
        }
        function target(x, y, r, t) {
            const a = t - MOVE_T;
            if (a < .48) { ctx.globalAlpha = clamp(1 - a / .48, 0, 1); ellipse(x, y, r * (1 + a * 3), r * (.8 + a * 2), '#fff5aa9e'); ctx.globalAlpha = 1; }
            const s = r * (1.18 + .07 * Math.sin(t * 5));
            for (const i of [-1, 1]) for (const j of [-1, 1]) path([[x + i * s, y + j * s * .41], [x + i * s, y + j * s * .9], [x + i * s * .5, y + j * s * .9]], null, '#d6412b', 1.24);
            ellipse(x, y - .7, r * .225, r * .19, '#ff6344');
        }
        function stone(x, y, r, white) {
            ellipse(x + .75, y + 1.5, r * 1.09, r * .87, '#5422277a'); ellipse(x, y, r, r * .88, white ? '#a97553' : '#241425');
            const gr = ctx.createRadialGradient(x - .31 * r, y - .54 * r, .1, x, y - .3 * r, r);
            (white ? ['#fff', '#fffbec', '#e3d4bc'] : ['#696074', '#332c42', '#151526']).forEach((c, i) => gr.addColorStop(i / 2, c));
            ellipse(x, y - r * .21, r * .995, r * .835, gr);
            ellipse(x - r * .37, y - r * .65, r * .21, r * .105, white ? '#fff' : '#c1a6a974');
        }
        function piece(type, x, y) {
            const white = type === type.toUpperCase(), r = B * .081;
            const glyph = GLYPH[type.toLowerCase()];
            if (!glyph) return;
            ellipse(x + .3, y + r * .34, r * .39, r * .115, '#593c2955');
            ctx.save();
            ctx.font = r + 'px "Segoe UI Symbol","DejaVu Sans",serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
            ctx.lineJoin = 'round'; ctx.lineWidth = r * .093; ctx.strokeStyle = white ? '#533723' : '#422a1f'; ctx.strokeText(glyph, x, y - r * .04);
            ctx.fillStyle = white ? '#fffbed' : '#543f31'; ctx.fillText(glyph, x, y - r * .04);
            ctx.restore();
        }
        // 西洋棋：直接用第 n 手和第 n-1 手的 FEN（王車易位、吃過路兵、升變、倒帶都照局面，不自己推）
        function chessboard(p) {
            const m = moveAt(n), pm = moveAt(n - 1);
            const before = _fenMap(pm && pm.fen ? pm.fen : START_FEN), after = _fenMap(m && m.fen ? m.fen : (n ? null : START_FEN));
            const uci = m ? String(m.mv || '') : '', from = uci.slice(0, 2), to = uci.slice(2, 4);
            const sq = (x, y) => 'abcdefgh'[x] + (8 - y);
            const pt = s => p((s.charCodeAt(0) - 96.5) / 8, (8.5 - Number(s[1])) / 8);
            for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
                const s = sq(x, y), c = (s === to || s === from) ? '#edb750' : (x + y) % 2 ? '#77968a' : '#f9e4bb';
                path([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].map(([a, d]) => p(a / 8, d / 8)), c, c, .46);
            }
            if (!m || landed) {
                for (const s in after) piece(after[s], ...pt(s));
            } else {
                for (const s in before) if (s !== from) piece(before[s], ...pt(s));
            }
            if (!m) return;
            const mover = before[from];
            const white = mover && mover === mover.toUpperCase();
            // 被吃掉的：落子前在、落子後不見（或被換掉）的對方的子
            const gone = Object.keys(before).filter(s => s !== from && before[s] && ((before[s] === before[s].toUpperCase()) !== white) && after[s] !== before[s]);
            const [x, y] = pt(from), [u, v] = pt(to), t = Math.min(1, age / MOVE_T);
            if (landed && age < 1.32) {
                const a = clamp((age - MOVE_T) / .76, 0, 1), dir = seatOf(m.by) ? 1 : -1;
                gone.forEach(s => {
                    const [gx, gy] = pt(s);
                    ctx.save(); ctx.globalAlpha = 1 - a; ctx.translate(gx + dir * a * B * .5, gy - Math.sin(a * PI) * B * .2); ctx.rotate(a * 5); piece(before[s], 0, 0); ctx.restore();
                });
            }
            if (!landed && mover) piece(mover, x + (u - x) * t, y + (v - y) * t - Math.sin(PI * t) * 13);
            if (phase && /[+#]$/.test(m.san || '')) {
                const king = Object.keys(after).find(s => after[s] === (white ? 'k' : 'K'));
                if (king) { const [a, d] = pt(king); path([[u, v], [a, d]], null, '#ee5646', 1.5); }
            }
        }
        // 猜詞：桌上每人一張紙，寫著他頭上的詞（還沒貼＝問號；猜中、放棄蓋章）
        function cards() {
            const N = players.length || 1;
            const words = labelsAt(n), st = whoStateAt(n);
            const rowWide = wide && N > 2;
            const gap = rowWide ? Math.min(W * .17, (W * .7) / N) : Math.min(B * .49, (B * 1.02) / N);
            const s = rowWide ? Math.min(gap / 100, (D * .52) / 113) : Math.min(B / 200, gap / 100);
            players.forEach((pl, i) => {
                const x = M + (i - (N - 1) / 2) * gap, y = rowWide ? Y + D * .53 : Y + D * .48;
                const [bg, line, tape] = CARD_TINT[i % CARD_TINT.length];
                const brown = '#704121';
                ctx.save(); ctx.translate(x, y); ctx.rotate((i % 2 ? 1 : -1) * .075); ctx.scale(s, s);
                const rr = (x0, y0, w, h, r, c, ln, lw) => {
                    ctx.beginPath();
                    if (ctx.roundRect) ctx.roundRect(x0, y0, w, h, r); else ctx.rect(x0, y0, w, h);
                    ctx.fillStyle = c; ctx.fill();
                    if (ln) { ctx.strokeStyle = ln; ctx.lineWidth = lw || 1; ctx.stroke(); }
                };
                rr(-42, -54, 88, 113, 6, '#70412142'); rr(-44, -57, 88, 113, 6, '#fff3d7', brown, 1.65);
                rr(-39, -52, 78, 103, 4, bg, line, .8);
                rr(-12, -61, 24, 9, 1, tape);
                const w = words[pl.rid];
                const txt = w || '？';
                const size = txt.length <= 2 ? 26 : txt.length <= 4 ? 19 : txt.length <= 6 ? 14 : 11;
                // 字太長就分兩行
                const lines = txt.length > 6 ? [txt.slice(0, Math.ceil(txt.length / 2)), txt.slice(Math.ceil(txt.length / 2))] : [txt];
                lines.forEach((ln, k) => textAt(ln.length > 9 ? ln.slice(0, 8) + '…' : ln, 0, -4 + (k - (lines.length - 1) / 2) * (size + 4), size, w ? brown : '#a8876a', '"Noto Sans TC","Microsoft JhengHei",sans-serif'));
                textAt(pl.name || '', 0, 38, 11, '#8a5a36', '"Noto Sans TC","Microsoft JhengHei",sans-serif');
                const mark = st[pl.rid];
                if (mark) {
                    ctx.save(); ctx.rotate(-.18); ctx.globalAlpha = .85;
                    ctx.strokeStyle = mark === 'solved' ? '#3f8a4a' : '#8d7f73'; ctx.lineWidth = 2.2;
                    ctx.beginPath(); ctx.ellipse(18, 20, 19, 11, 0, 0, 2 * PI); ctx.stroke();
                    textAt(mark === 'solved' ? '猜中' : '出局', 18, 20, 11, ctx.strokeStyle, '"Noto Sans TC","Microsoft JhengHei",sans-serif');
                    ctx.restore();
                }
                ctx.restore();
            });
        }
        function cookie(x, y) {
            actor.save();
            const e = (cx, cy, a, b, c) => { actor.beginPath(); actor.ellipse(cx, cy, a, b, 0, 0, 2 * PI); actor.fillStyle = c; actor.fill(); };
            e(x, y, 8, 5, '#76401f'); e(x, y - .6, 7.25, 4.3, '#d69045'); e(x, y - 1.8, 7.1, 3.6, '#f8bf72');
            for (const [a, b] of [[-3, -2], [2, -3], [0, 0], [4, -1]]) e(x + a, y + b, 1.1, .8, '#854121');
            actor.restore();
        }

        function render() {
            if (!W || !g) return;
            ambient(time);
            ctx.clearRect(0, 0, W, H);
            const ms = moods();
            players.forEach((pl, i) => resident(i, ms[i][0], time, ms[i][1]));
            if (kind === 'whoami') cards(); else board();
            const r = g.result || {};
            const winners = kind === 'whoami' ? (r.winners || []) : (r.winner ? [r.winner] : []);
            const cheer = phase && last() && finished() && g.status === 'done' && winners.length && winners.length < players.length;
            if (lastCookie) lastCookie.style.visibility = cheer && winners.length === 1 ? 'hidden' : 'visible';
            if (cheer) {
                const since = age - (kind === 'whoami' ? WHO_PHASE_T : PHASE_T);
                // 寬版：盤子上最後一塊餅乾飛給贏的人
                if (wide && winners.length === 1) {
                    const wi = seatOf(winners[0]);
                    if (wi >= 0) {
                        const a = clamp((since - .24) / 1.34, 0, 1), sx = W - seat + 9, sy = H * .91 - 8, tx = seatX(wi), ty = F - 7;
                        const x = R(sx + (tx - sx) * a), y = R(sy * (1 - a) + ty * a - Math.sin(PI * a) * H * .51);
                        if (a < 1) cookie(x, y);
                        else if (since < 2.24) for (let i = 0; i < 10; i++) box(x + Math.sin(i * 5) * 14, y + Math.cos(i) * 7 + (since - 1.58) * 13, 2, 2, '#ffc268');
                    }
                }
                for (let i = 0; i < 57; i++) {
                    const a = (time * .31 + i * .161) % 1;
                    const x = (i * .421 % 1) * W + Math.sin(i + time * 4) * 5;
                    if (!wide || Math.abs(x - M) > B * .46) box(x, H * a, 1 + i % 3, 2 + i % 2, ['#ff9e86', '#ffd976', '#83e0ce', '#fff4cb'][i % 4]);
                }
            }
        }

        // 窗變大小（含子面板從藏著變回看得到）就重排
        if (typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(() => { if (layout()) kick(); });
            ro.observe(root);
        }
        const onVis = () => { prevT = null; if (!document.hidden) kick(); };
        document.addEventListener('visibilitychange', onVis);

        function dispose() {
            if (disposed) return;
            disposed = true;
            playing = false; once = false;
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
            cast.dispose();
            castMap = new Map();
            if (ro) ro.disconnect();
            document.removeEventListener('visibilitychange', onVis);
            if (audio) { try { audio.close(); } catch (_) {} audio = null; }
            root.remove();
        }

        return {
            root,
            get gid() { return g ? g.id : null; },
            get step() { return n; },
            get total() { return total; },
            get playing() { return playing; },
            setGame, update, go: (k, o) => { pause(); go(k, o); }, play, pause,
            toggle() { if (playing) pause(); else play(); },
            speed() { speed = ({ 1: 1.5, 1.5: 2, 2: .75, .75: 1 })[speed] || 1; return speed; },
            sound() {
                soundOn = !soundOn;
                if (soundOn) {
                    try { const AC = window.AudioContext || window.webkitAudioContext; if (!audio && AC) audio = new AC(); if (audio) audio.resume(); } catch (_) {}
                    chime([523, 784]);
                }
                return soundOn;
            },
            refreshLooks() { if (players.length) cast.refresh(players); },
            relayout: layout,
            dispose,
        };
    }

    window.GameStage = { create, _gomokuLine, _fenMap, _prefix, _group };
})();
