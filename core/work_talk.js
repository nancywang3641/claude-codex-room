// ============================================================
// core/work_talk.js — 工作群的「討論」頁（2026-12-23，window.WorkTalk）
//
// 開一場討論：題目＋阿洛的對話 ID（貼上就顯示是哪一段），Nova 可以一起。專案的丹在電腦上主持，談幾輪收成一份企劃，
// 這頁看得到每一句、隨時插話，企劃出來按「可以」或寫哪裡要改。
// 規矩和資料都在電腦上（workbench/talk.mjs、cc-bridge work_talk.py），這頁只讀和傳話：
//   GET /v1/work?part=talks｜talk&id=T3&n=上次那份｜talkfind&id=貼上的字；POST {talk:'open'｜'T3', …}
// 掛在 core/work_group.js 底下：分頁、第二層、泡泡的畫法、連橋都用它的（create(ctx) 收進來）；class 前綴 wkt-，樣式在 css/work_group.css 最後。
// 一個計時器：停在清單、或開著某一場、而且看得到，才去拿新的；正在談、等丹 4 秒一次，其餘 15 秒；離開就停。
// ============================================================
(function () {
    'use strict';

    const STATE = { run: '正在談', dan: '等丹接話', plan: '企劃等妳看', fix: '等丹改', ok: '企劃可以', off: '收了' };
    const FAST_MS = 4000, SLOW_MS = 15000, FIND_MS = 350;
    const HAS_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

    function create(ctx) {
        const E = ctx.esc;
        let _rows = null, _open = null, _sig = '', _timer = 0, _seq = 0, _busy = false;
        let _found = null, _findT = 0, _nova = false;      // 開場那張：貼上的 ID 對到哪段；Nova 要不要一起

        const stateText = (t) => (t.state === 'dan' && !t.rounds) ? '等丹來主持' : (STATE[t.state] || '');
        const seatText = (s) => ctx.WHO[s.who] ? ctx.WHO[s.who].name + (s.name ? '（' + s.name + '）' : '') : '';
        const tag = (t) => '<span class="wkt-state is-' + E(t.state) + '">' + E(stateText(t)) + '</span>';
        const why = (e) => { const m = String((e && e.message) || e); return /^http|nobridge|Failed|Load/.test(m) ? '現在連不到電腦' : m; };

        // ── 清單 ──
        function paintList(note) {
            const pane = ctx.q('[data-pane="talk"]');
            if (!pane) return;
            let body;
            if (note) body = ctx.note(note);
            else if (!_rows) body = ctx.listGhost();
            else if (!_rows.length) body = ctx.note('還沒有討論');
            else body = _rows.map(t => '<button type="button" class="wkg-card wkt-card' + (t.state === 'plan' ? ' is-wait' : '') + '" data-talk="' + E(t.id) + '">'
                + '<span class="wkg-card-main"><span class="wkt-card-top">' + tag(t) + '<span class="wkt-card-at">' + E(ctx.ago(t.last, _rows.now)) + (t.rounds ? '・' + (+t.rounds) + ' 輪' : '') + '</span></span>'
                + '<span class="wkg-card-title">' + E(t.title) + '</span>'
                + '<span class="wkg-card-sub">' + (t.line && ctx.WHO[t.line.who] ? E(ctx.WHO[t.line.who].name + '：' + t.line.text) : E('在座：' + t.seats.map(seatText).join('、'))) + '</span></span>'
                + '<i class="fa-solid fa-chevron-right"></i></button>').join('');
            const h = '<div class="wkt-top"><button type="button" class="wkg-td-btn is-main wkt-new" data-wkt="new"><i class="fa-solid fa-plus"></i>開一場討論</button></div><div class="wkg-list">' + body + '</div>';
            if (pane._sig === h) return;
            const old = pane.querySelector('.wkg-list'), top = old ? old.scrollTop : 0;
            pane._sig = h; pane.innerHTML = h;
            pane.querySelector('.wkg-list').scrollTop = top;
        }
        async function load() {
            paintList();
            try {
                const d = await ctx.get('part=talks');
                if (!d || !d.talks) throw new Error('old');
                _rows = d.talks; _rows.now = d.now;
                paintList();
            } catch (e) { if (!_rows) paintList(/old/.test(String(e && e.message)) ? '電腦上的橋還是舊版，重開橋之後這頁才能用' : ctx.whyText(e)); }
            tick();
        }

        // ── 開一場 ──
        function openForm() {
            _open = null; _found = null; _nova = false;
            ctx.openLayer('開一場討論', '<div class="wkt-form">'
                + '<label class="wkt-lab" for="wkt-title">題目</label><input type="text" id="wkt-title" class="wkt-in" maxlength="80" autocomplete="off">'
                + '<label class="wkt-lab" for="wkt-id">阿洛的對話 ID</label><input type="text" id="wkt-id" class="wkt-in" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="session ID，整串貼上">'
                + '<div class="wkt-found" aria-live="polite" hidden></div>'
                + '<span class="wkt-lab">一起談</span><button type="button" class="wkg-to-btn wkt-nova" data-wkt="nova" aria-pressed="false">' + ctx.face('nova') + '<span>Nova</span></button>'
                + '<label class="wkt-lab" for="wkt-note">補充（可不填）</label><textarea id="wkt-note" class="wkt-in" rows="4"></textarea>'
                + '</div>', '<button type="button" class="wkg-td-btn is-main wkt-go" data-wkt="start" disabled>開始</button>');
            const t = ctx.q('#wkt-title'), i = ctx.q('#wkt-id');
            if (t) t.addEventListener('input', ready);
            if (i) i.addEventListener('input', () => { clearTimeout(_findT); _found = null; _findT = setTimeout(find, FIND_MS); ready(); });
        }
        function ready() {
            const t = ctx.q('#wkt-title'), i = ctx.q('#wkt-id'), go = ctx.q('[data-wkt="start"]');
            if (go && t && i) go.disabled = _busy || !t.value.trim() || (i.value.trim() ? !_found : !_nova);
        }
        async function find() {
            const i = ctx.q('#wkt-id'), box = ctx.q('.wkt-found');
            if (!i || !box) return;
            const text = i.value.trim(), seq = ++_seq;
            box.hidden = !text; box.className = 'wkt-found';
            if (!text) { ready(); return; }
            if (!HAS_ID.test(text)) { box.classList.add('is-bad'); box.textContent = '還不是完整的 ID'; ready(); return; }
            box.innerHTML = ctx.seek();
            try {
                const d = await ctx.get('part=talkfind&id=' + encodeURIComponent(text.slice(0, 1500)));
                if (seq !== _seq || !box.isConnected) return;
                if (!d.ok) throw new Error(d.error || '找不到這段對話');
                _found = d;
                box.innerHTML = '<b>' + E(d.name || '沒有名字的對話') + '</b><small>最後動到　' + E(ctx.dayText(d.last) + ' ' + ctx.clock(d.last)) + '</small>'
                    + (d.rae ? '<span>妳：' + E(d.rae) + '</span>' : '') + (d.aluo ? '<span>阿洛：' + E(d.aluo) + '</span>' : '');
            } catch (e) {
                if (seq !== _seq || !box.isConnected) return;
                box.classList.add('is-bad'); box.textContent = /沒有這一頁/.test(String(e && e.message)) ? '電腦上的橋還是舊版，重開橋之後才能用' : why(e);
            }
            ready();
        }
        async function start(btn) {
            const t = ctx.q('#wkt-title'), n = ctx.q('#wkt-note');
            if (_busy || btn.disabled || !t) return;
            _busy = true; ready();
            try {
                const r = await ctx.post({ talk: 'open', title: t.value.trim(), note: n ? n.value.trim() : '', aluo: _found ? _found.id : '', nova: _nova });
                if (!r || r.error || !r.id) throw new Error((r && r.error) || '沒開成');
                _busy = false;
                show(r.id, t.value.trim());
            } catch (e) { _busy = false; ready(); ctx.toast('沒開成：' + why(e)); }
        }

        // ── 看一場 ──
        function bubble(m) {
            if (m.who === 'sys') return '<div class="cg-system-line wkg-sys" data-mid="' + E(m.id) + '">' + E((ctx.WHO[m.of] ? ctx.WHO[m.of].name : '') + '這輪沒回來：' + m.text) + '</div>';
            if (m.who === 'plan') return '<div class="wkt-plan" data-mid="' + E(m.id) + '"><div class="wkt-plan-h"><i class="fa-solid fa-clipboard-list"></i><b>企劃</b><small>' + ctx.clock(m.at) + '</small></div><div class="wkt-plan-b claude-bubble-md">' + ctx.rich('dan', m.text).html + '</div></div>';
            const w = ctx.WHO[m.who];
            if (!w) return '';
            const r = ctx.rich(m.who, m.text), me = m.who === 'rae';
            return '<div class="cg-bubble-wrap cg-from-' + w.css + ' wkg-msg wkg-who-' + E(m.who) + '" data-mid="' + E(m.id) + '">'
                + '<div class="cg-bubble-hdr' + (me ? '' : ' cg-hdr-' + w.css) + ' wkg-hdr">' + (me ? '' : ctx.face(m.who) + '<span class="cg-hdr-name">' + E(w.name) + '</span>') + '<span class="wkg-hdr-at">' + ctx.clock(m.at) + '</span></div>'
                + '<div class="cg-bubble cg-from-' + w.css + (r.md ? ' claude-bubble-md' : '') + '">' + r.html + '</div></div>';
        }
        function waitHtml(t) {
            if (t.state === 'dan' || t.state === 'fix') return '<div class="cg-system-line wkg-sys">' + E(stateText(t)) + '</div>';
            return (t.doing || []).filter(d => ctx.WHO[d.who]).map(d => { const w = ctx.WHO[d.who];
                return '<div class="cg-bubble-wrap cg-from-' + w.css + ' wkg-msg wkt-doing"><div class="cg-bubble-hdr cg-hdr-' + w.css + ' wkg-hdr">' + ctx.face(d.who) + '<span class="cg-hdr-name">' + E(w.name) + '</span></div>'
                    + '<div class="cg-bubble cg-from-' + w.css + ' wkg-wait-bubble' + (d.text ? ' has-plan' : '') + '">' + ctx.seek() + (d.text ? '<div class="wkg-plan-say">' + E(d.text) + '</div>' : '') + '</div></div>'; }).join('');
        }
        function show(id, title) {
            _open = { id: id, talk: null }; _sig = '';
            const mine = _open;
            ctx.openLayer(title || '討論', '<div class="wkt-head"></div><div class="wkt-msgs">' + ctx.listGhost() + '</div><div class="wkt-wait"></div>',
                '<div class="wkt-foot"><div class="wkt-act" hidden><button type="button" class="wkg-td-btn is-ready wkt-ok" data-wkt="ok"><i class="fa-solid fa-check"></i>可以</button><button type="button" class="wkg-td-btn" data-wkt="fix"><i class="fa-solid fa-pen"></i>要改</button></div>'
                + '<div class="wkg-say-row"><textarea class="wkg-input wkt-say" rows="1" placeholder="插一句"></textarea><button type="button" class="wkg-send wkt-send" data-wkt="say" title="送出" aria-label="送出"><i class="fa-solid fa-paper-plane"></i></button></div></div>');
            const box = ctx.q('.wkt-say');
            if (box) {
                box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = Math.min(120, box.scrollHeight + box.offsetHeight - box.clientHeight) + 'px'; });
                box.addEventListener('keydown', (e) => {
                    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) return;
                    e.preventDefault(); say('say');
                });
            }
            pull().then(() => { if (_open === mine) tick(); });
        }
        function paintTalk(t, first) {
            const body = ctx.q('.wkg-layer-body'), msgs = ctx.q('.wkt-msgs');
            if (!body || !msgs) return;
            const near = first || body.scrollHeight - body.scrollTop - body.clientHeight < 90;
            ctx.q('.wkt-head').innerHTML = '<div class="wkt-head-row">' + tag(t) + '<span>' + (t.rounds ? '第 ' + (+t.rounds) + ' 輪' : '還沒開始') + '</span>'
                + (t.state !== 'off' && t.state !== 'run' ? '<button type="button" class="wkt-close" data-wkt="close">收掉</button>' : '') + '</div>'
                + '<div class="wkt-head-seat">在座：' + E(['丹'].concat(t.seats.map(seatText)).join('、')) + '</div>' + (t.note ? '<div class="wkt-head-note">' + E(t.note) + '</div>' : '');
            if (first) msgs.innerHTML = '';
            const have = {};
            msgs.querySelectorAll('[data-mid]').forEach(el => { have[el.dataset.mid] = 1; });
            const add = t.msgs.filter(m => !have[m.id]).map(bubble).join('');
            if (add) { msgs.insertAdjacentHTML('beforeend', add); ctx.linkRefs(msgs); }
            // 改過的企劃只留最新那份攤開，前面幾份收成一行字
            const plans = msgs.querySelectorAll('.wkt-plan');
            plans.forEach((el, i) => { if (i < plans.length - 1 && !el.classList.contains('is-old')) { el.classList.add('is-old'); el.innerHTML = '前一版企劃'; } });
            const w = ctx.q('.wkt-wait'), wh = waitHtml(t);
            if (w && w._sig !== wh) { w._sig = wh; w.innerHTML = wh; }
            const act = ctx.q('.wkt-act'); if (act) act.hidden = t.state !== 'plan';
            const box = ctx.q('.wkt-say'); if (box) box.placeholder = t.state === 'plan' ? '哪裡要改，或插一句' : (t.state === 'off' ? '說一句就再開' : '插一句');
            if (near) {
                const last = t.state === 'plan' && plans.length ? plans[plans.length - 1] : null;      // 企劃剛出來：從標題開始看，不要停在最底
                if (last) body.scrollTop += last.getBoundingClientRect().top - body.getBoundingClientRect().top - 8; else body.scrollTop = body.scrollHeight;
            }
        }
        async function pull() {
            const mine = _open;
            if (!mine) return;
            try {
                const d = await ctx.get('part=talk&id=' + encodeURIComponent(mine.id) + (_sig ? '&n=' + encodeURIComponent(_sig) : ''));
                if (_open !== mine || d.same) return;
                if (!d.talk) throw new Error(d.error === '沒有這一頁' ? 'old' : (d.error || 'old'));
                const first = !mine.talk;
                mine.talk = d.talk; _sig = d.talk.sig;
                paintTalk(d.talk, first);
            } catch (e) {
                const m = ctx.q('.wkt-msgs');
                if (_open === mine && !mine.talk && m) m.innerHTML = ctx.note(ctx.whyText(e));
            }
        }
        async function say(act) {
            const mine = _open, box = ctx.q('.wkt-say'), text = box ? box.value.trim() : '';
            if (_busy || !mine) return;
            if (act === 'fix' && !text) { ctx.toast('先寫哪裡要改，再按一次「要改」'); if (box) box.focus({ preventScroll: true }); return; }
            if (act === 'say' && !text) return;
            _busy = true;
            try {
                const r = await ctx.post({ talk: mine.id, act: act, text: act === 'say' || act === 'fix' ? text : '' });
                if (!r || r.error) throw new Error((r && r.error) || '');
                if (_open !== mine) return;
                if (box && (act === 'say' || act === 'fix')) { box.value = ''; box.style.height = 'auto'; const b = ctx.q('.wkg-layer-body'); if (b) b.scrollTop = b.scrollHeight; }
                await pull(); tick();
            } catch (e) { ctx.toast('沒送出去：' + why(e)); }
            finally { _busy = false; }
        }

        // ── 計時器 ──
        function here() { return ctx.alive() && (_open ? ctx.layerOn() : ctx.tab() === 'talk'); }
        function tick() {
            clearTimeout(_timer);
            if (!here()) return;
            const run = _open ? _open.talk && ['run', 'dan', 'fix'].includes(_open.talk.state) : (_rows || []).some(t => t.state === 'run');
            _timer = setTimeout(async () => {
                if (!here()) return;
                if (document.visibilityState === 'visible') { if (_open) await pull(); else if (!ctx.layerOn()) { await load(); return; } }
                tick();
            }, run ? FAST_MS : SLOW_MS);
        }

        return {
            load: load,
            // 第二層關掉了：回清單（那一場剛動過，清單重拿一次）
            closed: function () { const was = _open; _open = null; _found = null; _seq++; clearTimeout(_timer); clearTimeout(_findT); if (was && ctx.tab() === 'talk') load(); },
            stop: function () { _open = null; _seq++; clearTimeout(_timer); clearTimeout(_findT); },
            // 工作群的點擊先交過來；回 true＝這支處理掉了
            click: function (target) {
                const card = target.closest('[data-talk]');
                if (card) { const t = (_rows || []).find(x => x.id === card.dataset.talk); show(card.dataset.talk, t && t.title); return true; }
                const b = target.closest('[data-wkt]');
                if (!b) return false;
                const k = b.dataset.wkt;
                if (k === 'new') openForm();
                else if (k === 'nova') { _nova = !_nova; b.classList.toggle('is-on', _nova); b.setAttribute('aria-pressed', _nova ? 'true' : 'false'); ready(); }
                else if (k === 'start') start(b);
                else say(k);
                return true;
            },
            _peek: function () { return { open: _open && _open.id, rows: _rows && _rows.length, found: !!_found }; },
        };
    }

    window.WorkTalk = { create: create };
})();
