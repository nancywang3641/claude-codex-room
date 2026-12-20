// ============================================================
// core/work_group.js — 宿舍「工作群」（2026-12-20，window.WorkGroup）
//
// 電腦上工作檯的手機版：專案的丹、阿洛、Nova 之間講的話排成一條對話，上面釘著正在跑的派工單，
// 另外兩頁是待辦和進度地圖。資料全在她電腦上，這頁只跟橋要（cc-bridge work_group.py，GET/POST /v1/work）。
// 入口：宿舍一樓公共區的小木牌「工作群」（dorm.js data-panel="work"），開在主窗的子面板（chat_window.js openSubPanel）。
//
// 樣子：泡泡、名字列直接用群聊那套 class（cg-bubble-wrap／cg-bubble-hdr／cg-bubble），木牌顏色用宿舍那組 --dm-*；
//   這支自己的 class 一律 wkg- 開頭。整頁固定在子面板裡不往下長：只有對話那格、清單那格自己捲。
// 傳話：橋替她叫 wb.mjs say（跟電腦面板打字同一條路），這頁不自己寫任何紀錄。阿洛、Nova 由工作檯直接叫；
//   給丹的那句由電腦上的工作檯面板送進專案主窗（要 Claude App 開著），丹回完面板把回覆記回工作檯。
// 一個計時器：開著、看得到、在群聊那頁才每 15 秒拉一次新的；等回覆時 4 秒一次；離開就停。
// ============================================================
(function () {
    'use strict';
    console.log('[Aurelia] 載入宿舍工作群...');

    const FACES = {
        "dan": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIwAAACMCAYAAACuwEE+AAAEV0lEQVR4AeycvY1WPRBG71IBGTERCV28RZAS0gERBdAFKUVsFyRExFSxK0sbOLj2yD9jj2fOJ1m6em2PZ85zotUn3l38B4EGAgjTAIuj14UwWNBEAGGacHEYYXCgiQDCNOHiMMLgQBOBY4RpmorDagQQRg2tz8II4zNXtakQRg2tz8II4zNXtakQRg2tz8II4zNXtakQZjZa5/UQxnnAs8dDmNlEnddDGOcBzx4PYWYTdV4PYZwHPHs8hJlN1Hk9hHEecHm8vh2E6eMW9hbChI2+b3CE6eMW9hbChI2+b3A1Yf5+//LC2segTwf5lpow8tOcOJEAwpyY2saeNwizcVqeHiaAMMMIYxVAmFh5D0+LMMMIYxVAmFh5D0+LMMMIYxVAmFh5D0+LMGWE7NwQQJgbKPxUJoAwZTbs3BBAmBso/FQmgDBlNuzcEECYGyj8VCZgVpjHr+ertsojnbFTmy3tWZ3CrDBWgVnsa2VPCLOStoO3EMZBiCtHQJiVtB28hTAOQlw5AsKspO3gLYRxEOLKEbYJk/7WUFvPXx9XbT2M/51G6q82W9qT7q+UJH9rSJi8EN8xCCBMjJynTYkw01DGKIQwMXKeNiXCTEMZoxDCxMh52pQIMw1ljEJFYUb/bRcJX/pbQ21NvS8VU9ivzZb2pCfTmdqS7mvlVxRGaoj9mAQQJmbu3VMjTDe6mBcRJmbu3VMjTDe6mBcRJmbu3VMjTDc6jYv2ayKM/YxMdYgwpuKw3wzC2M/IVIcIYyoO+80gjP2MTHWIMKbisN8MwtjPyFSHb8KY6olmDBMoCvPp5++nkWV45hCtjWSX7pYgFYUpXeD32AQQJnb+zdMjTDOy2BcQJnb+zdMjTDOy2BdOEyZ2WgamRxgDIZzUAsKclJaBXhHGQAgntYAwJ6VloFeEMRDCSS0gzElpGegVYZRC8FoWYbwmqzQXwiiB9VpWTZj0/1TUlgS0djftjd5PNTTXaH/a96X6pX01YUoP8vvZBBDm7PyWd48wy5Gf/SDCnJ3fePeNFRCmEVj04wgT3YDG+RGmEVj04wgT3YDG+RGmEVj04wgT3YDG+RGmEVj04/uEiU7+0PkR5tDgdrWNMLvIH/ouwhwa3K621YT5/+/PS229//bjqq3a3bRXu5v20pmdK/VQW1JvtbtpT7qvJZSaMFoNU3cvAYTZy/+41xFGjIwDOQGEyWnwLRJAGBERB3ICCJPT4FskgDAiIg7kBNSE+fDx8xNrH4M85JnfasLMbJJadgggjJ0sRjtZch9hlmD28wjC+MlyySQIswSzn0cQxk+WSyZBmCWY/TyCMH6yXDIJwizB7OeRGcL4ocEkIgGEERFxICeAMDkNvkUCCCMi4kBOAGFyGnyLBBBGRMSBnADC5DT4FgmEEkakwQGRAMKIiDiQE0CYnAbfIgGEERFxICeAMDkNvkUCCCMi4kBOAGFyGnyLBBBGRLThgOEnEcZwOBZbewUAAP//DcvYGwAAAAZJREFUAwC4gJFGeHRJZQAAAABJRU5ErkJggg==",
        "aluo": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHwAAAB8CAYAAACrHtS+AAAD+0lEQVR4Aezav2pWTRDH8dVKsPAmLALWWlpaCRb2WgRLwXuxlBRegmBlaam1kMKbsBDsIkuqsHlmTnbP7JmZ/b6wL7h/Z34fnuKg9wv/LZUA4EtxlwI44IslsFi7/MIBXyyBxdrlFw74Ygks1u5Rv/DFYvbTLuB+LKZUAviUmP08ArgfiymVAD4lZj+PAO7HYkolbsHPnr28ijym6HU84ha8oxeObEhgNfANkeTeAnhu36Y7wJtIck8Antu36Q7wJpLcE4Dn9m26MwPXvqFfv/lwJY0nZ4+LNJpOnE1o/WvrVu2YgVsVzL1jCQA+lt/W0272Ae6GYk4hgM/J2c0rgLuhmFMI4HNydvMK4G4o5hTSDa59R0rf0HXt1+XvMjLmxHPcK1q+vZV1g/c+yLljEwD82PytX2/uB7yJJPcE4Ll9m+4AbyLJPQF4bt+mO8CbSHJPuAX/fvGqSONoFqm2ujZa37+/f4o0eu93C97bEOfkBACX80m3Ogk8XW5hGwI8LF1f4YD35Rb2FOBh6foKB7wvt7CnzMC1v+sOm1jwws3Ag+eStnzA09Le3lhy8NubXnkW8MX0AQd8sQQWa5dfOODXCVj9u+jr2/X/Pz//UqSh32C7Q6qtrtm+XkqvD79waxln9wPuDMS6HMBNEvZ7KeB+bUwqA9wkVr+XAu7XxqQywE1i9XupW/DPFx+LNI6OVKqtrh1d36n33YKfKpj5sQQAH8sv3GnAw5FJBetrgOsZpdoBeCpOvRnA9YxS7QA8FafezEnwyx9f70lDv9p2R/3WlcbPb5/KyJDurmu23em3SzZ17dQNJ8FPHWA+dgKAx/a7c/WA3zmy2AdswGNnkrp6wFPzts0B3maSegbw1Lxtc2HB356/L9J4+uJdGRnS3XWtjTLGTFjwGPH6qxJwfyamFQFuGq+/y3OB+8vXXUWAuyOxLQhw23zd3Q64OxLbgtyC129dadjGot8u1VbX9BuO2eEW/Jg48r8KeH7jGx0CfiOO/H8AfA/jQHcAHghrj1IB3yPFQHcAHghrj1Ldgtd/Wy2NPZofuUOqra6N3F3PPnj4qEij7ukZbsF7muGMngDgekapdgCeilNvBnA9I787OioDvCO0yEcAj6zXUTvgHaFFPnIYeP1WlYYWqnS2rmnntfV6hzSsz2v3964fBt5bMOfGEgB8LL9wpwEPRzZWMOBj+YU7vQt4uK4XLhjwxfABB3xbAtI36pa1ba/079pSg7Sn/+VtJ6W3t6xte6XdxS+8zST1DOCpedvmAG8zST0DeGretrnQ4G07zGgJAK4llGwd8GSgWjuAawklWwc8GajWDuBaQsnWAU8GqrUDuJZQsnXAO0AjH/kPAAD//4qd2iEAAAAGSURBVAMAbqjhF35GoOwAAAAASUVORK5CYII=",
        "nova": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHwAAAB8CAYAAACrHtS+AAACt0lEQVR4Ae3BsWqbZwCF4fc/aEuXeMoQDSF0tFsM3jJkCQ5SlgyGpKBB4NDSC+jg0ingwRfQtMTgQVAbNHixRIyXDN4EprXmokEeOrmLPas30HyDfoScnPM8RERERERERERERERERNiquKNaezczPmPDn76quINEWBFhRYQVEVZEWBFhRYSVigVp7d3MqKH14h51DE9uWaTBs21K2mf7lExHx5SM+52KBRBhRYQVEVZEWBFhRYQVEVYq5tTau5lRQ+vFPUqGJ7cs0+DZNkVrv1N0+T0l7bN9SqajY0rG/U7FHERYEWFFhBURVkRYEWFFhJUGSzI8uWWZBt0JJe2DfUoGbFPSPtvnLhJhRYQVEVZEWBFhRYQVEVYazGk6OqakufGSRRp0J5S0Dx5Rx6A7oexnSgbdCSXtg0csgwgrIqyIsCLCiggrIqyIsNLgEx6uv56xRIPuhDoG3Qlfsofrr2cUXF0cVvwPEVZEWBFhRYQVEVZEWBFhpcGSXB69oaR5RNH0dIdlam7uUsfaq/csgwgrIqyIsCLCiggrIqyIsNLgE64uDisK7j9uzSjoff2OkpXTHUqam7t8zqanO5Rcn7+j5OnoASVXF4cVcxBhRYQVEVZEWBFhRYQVEVYq5rS61ZtRw+Wv3+Js7cc/qWPc71TMQYQVEVZEWBFhRYQVEVZEWKlYkNWt3owaPn73DyUrT55T0tzcpY7p6Q4l1+cfKHn6xwPqGPc7FQsgwooIKyKsiLAiwooIKyKsVCzJ6lZvRsG/fw8p+euXdUpWnjynjuvzD5R88/aCkvuPW5SM+52KJRBhRYQVEVZEWBFhRYQVEVYqFmR1qzejoLnxkjouj95QMh39Rh3NjR8oWXv1njqmo2NKxv1OxQKIsCLCiggrIqyIsCLCioiIiIiIiIiIiIiIiIiIsPAfpAOCX1CQ63kAAAAASUVORK5CYII="
    };
    const WHO = {
        dan:  { name: '丹',   css: 'claude' },
        aluo: { name: '阿洛', css: 'codex' },
        nova: { name: 'Nova', css: 'nova' },
        rae:  { name: '妳',   css: 'rae' },
    };
    const SAY_TO = ['dan', 'aluo', 'nova'];
    const POLL_MS = 15000, POLL_WAIT_MS = 4000, WAIT_MAX_MS = 20 * 60 * 1000;
    const STATUS_TXT = { '在做': '在做', '交件': '交件了，等丹驗', '退回': '退回重做', '排隊': '排隊中' };
    const TODO_TABS = [['rae', '妳的'], ['decide', '要決定'], ['dan', '丹的']];
    const STATE_ICON = { done: 'fa-circle-check', doing: 'fa-circle-half-stroke', todo: 'fa-circle' };

    let _root = null, _timer = 0, _tab = 'chat', _msgs = [], _last = 0, _to = 'dan';
    let _waitFor = null;      // 她剛傳話給誰、幾點傳的：等到那個人有新的一句就收掉
    let _todo = null, _todoWho = 'rae', _todoProj = '奧瑞亞', _todoOpen = null, _map = null, _busy = false;
    const PROJ_NAME = { Mypets: '小人' };   // 待辦小工具照資料夾取的名字，換成看得懂的

    // ── 連橋（跟留言板、遊戲室同一份設定） ──────────────────
    function _bridge() {
        let cfg = null;
        try { cfg = window.ClaudeTerminal && window.ClaudeTerminal.getConfig && window.ClaudeTerminal.getConfig(); } catch (_) {}
        if (!cfg || !cfg.url || !cfg.key) return null;
        return { base: String(cfg.url).replace(/\/v1\/chat\/completions\/?$/, '').replace(/\/+$/, ''), key: cfg.key };
    }
    function _outerWin() {
        try {
            if (window.parent && window.parent !== window) return window.parent;
            if (window.top && window.top !== window) return window.top;
        } catch (_) {}
        return null;
    }
    // 酒館助手的沙盒 iframe 裡 fetch 有時候被擋：失敗就借外面那層的 fetch（同留言板）
    async function _fetchEither(url, opts) {
        try { return await fetch(url, opts); }
        catch (e) {
            const up = _outerWin();
            if (up && typeof up.fetch === 'function') return up.fetch(url, opts);
            throw e;
        }
    }
    async function _get(query) {
        const b = _bridge();
        if (!b) throw new Error('nobridge');
        const r = await _fetchEither(b.base + '/v1/work?' + query, { headers: { Authorization: 'Bearer ' + b.key } });
        if (r.status === 404) throw new Error('old');
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
    }
    async function _post(body) {
        const b = _bridge();
        if (!b) throw new Error('nobridge');
        const r = await _fetchEither(b.base + '/v1/work', {
            method: 'POST', headers: { Authorization: 'Bearer ' + b.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
    }
    function _whyText(e) {
        const m = String((e && e.message) || e);
        if (m === 'nobridge') return '還沒連上電腦。到宿舍的設置填好連線再回來。';
        if (m === 'old') return '電腦上的橋還是舊版，重開橋之後再進來。';
        return '現在連不到電腦。電腦開著、橋在跑的時候才看得到。';
    }

    // ── 小工具 ───────────────────────────────────────────
    function _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function _text(s) { return _esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>'); }
    // 協作 AI 的話照格式畫（粗體、清單、程式碼）：借宿舍私聊那支，酒館走 showdown、手機走留言板那支小的，兩條都消毒過。
    //   拿不到那支、或它丟例外就回 null，呼叫的地方退回 _text 的純文字。她自己打的字不過這裡。
    function _md(s) {
        const room = window.VoidClaudeRoom;
        if (!room || typeof room.markdownToSafeHtml !== 'function') return null;
        try { const h = room.markdownToSafeHtml(String(s == null ? '' : s)); return (h === null || h === undefined) ? null : h; } catch (e) { return null; }
    }
    function _rich(who, s) { const h = who === 'rae' ? null : _md(s); return h === null ? { html: _text(s), md: false } : { html: h, md: true }; }
    function _pad(n) { return (n < 10 ? '0' : '') + n; }
    function _clock(at) { const d = new Date(at); return _pad(d.getHours()) + ':' + _pad(d.getMinutes()); }
    function _dayKey(at) { const d = new Date(at); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
    function _dayText(at) {
        const d = new Date(at), now = new Date();
        const gap = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
        if (gap === 0) return '今天';
        if (gap === 1) return '昨天';
        return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
    }
    function _ago(at, now) {
        const s = Math.max(0, Math.round(((now || Date.now()) - at) / 1000));
        if (s < 90) return '剛剛';
        if (s < 3600) return Math.round(s / 60) + ' 分前';
        if (s < 86400) return Math.round(s / 3600) + ' 小時前';
        return Math.round(s / 86400) + ' 天前';
    }
    function _q(sel) { return _root ? _root.querySelector(sel) : null; }
    function _face(who) { return FACES[who] ? '<img class="wkg-face" src="' + FACES[who] + '" alt="">' : ''; }

    // ── 骨架 ─────────────────────────────────────────────
    function _shell() {
        return '<div class="wkg-root">'
            + '<div class="wkg-pin" aria-live="polite">' + _pinGhost() + '</div>'
            + '<div class="wkg-tabs" role="tablist">'
            +   '<button type="button" class="wkg-tab is-on" role="tab" data-tab="chat"><span>群聊</span></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="todo"><span>待辦</span><b class="wkg-n" data-n="todo" hidden></b></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="map"><span>進度</span><b class="wkg-n wkg-n-hot" data-n="wait" hidden></b></button>'
            + '</div>'
            + '<div class="wkg-pane wkg-pane-chat" data-pane="chat">'
            +   '<div class="wkg-stream">' + _msgGhost() + '</div>'
            +   '<div class="wkg-say">'
            +     '<div class="wkg-to" role="radiogroup" aria-label="對誰說">'
            +       SAY_TO.map(w => '<button type="button" class="wkg-to-btn' + (w === _to ? ' is-on' : '') + '" role="radio" data-to="' + w + '">' + _face(w) + '<span>' + WHO[w].name + '</span></button>').join('')
            +     '</div>'
            +     '<div class="wkg-say-row"><textarea class="wkg-input" rows="1" placeholder="對' + WHO[_to].name + '說"></textarea>'
            +     '<button type="button" class="wkg-send" title="送出" aria-label="送出"><i class="fa-solid fa-paper-plane"></i></button></div>'
            +   '</div>'
            + '</div>'
            + '<div class="wkg-pane wkg-pane-todo" data-pane="todo" hidden></div>'
            + '<div class="wkg-pane wkg-pane-map" data-pane="map" hidden></div>'
            + '<div class="wkg-layer" hidden><div class="wkg-layer-body"></div><div class="wkg-layer-foot" hidden></div></div>'
            + '</div>';
    }
    // 還沒拿到資料時先放跟內容同形狀的灰條，拿到了就地換掉（不是整片空白等一下再出現）
    function _pinGhost() { return '<div class="wkg-order wkg-ghost"><span class="wkg-bar wkg-bar-s"></span><span class="wkg-bar"></span></div>'; }
    function _msgGhost() {
        let h = '';
        for (let i = 0; i < 4; i++) h += '<div class="wkg-ghost-msg' + (i === 2 ? ' is-me' : '') + '"><span class="wkg-bar wkg-bar-s"></span><span class="wkg-bar wkg-bar-l"></span></div>';
        return h;
    }
    function _listGhost() {
        let h = '';
        for (let i = 0; i < 5; i++) h += '<div class="wkg-card wkg-ghost"><span class="wkg-bar wkg-bar-s"></span><span class="wkg-bar wkg-bar-l"></span></div>';
        return h;
    }
    function _note(text) { return '<div class="wkg-note">' + _esc(text) + '</div>'; }

    // ── 上面釘著的單 ──────────────────────────────────────
    function _paintPin(d) {
        const pin = _q('.wkg-pin');
        if (!pin) return;
        const orders = (d.orders || []).filter(o => o.status === '在做' || o.status === '交件' || o.status === '退回' || o.status === '排隊');
        const doing = (d.doing || []).slice().sort((a, b) => b.last - a.last);
        if (!orders.length && !doing.length) { pin.innerHTML = '<div class="wkg-order wkg-order-none"><i class="fa-solid fa-mug-hot"></i><span>現在沒有單在跑</span></div>'; return; }
        let h = '';
        orders.slice(0, 2).forEach(o => {
            const live = o.status === '在做' ? doing.find(x => x.who === 'aluo') : null;
            h += '<div class="wkg-order" data-status="' + _esc(o.status) + '">'
               + '<span class="wkg-tag">' + _esc(STATUS_TXT[o.status] || o.status) + '</span>'
               + '<span class="wkg-order-main"><span class="wkg-order-title">' + _esc(o.title) + '</span>'
               + '<span class="wkg-order-sub">' + _esc(o.id) + (live ? ' · ' + _ago(live.last, d.now) + '有動' : (o.at ? ' · ' + _ago(o.at, d.now) + '開始' : '')) + '</span></span>'
               + '</div>';
        });
        if (orders.length > 2) h += '<div class="wkg-order-more">還有 ' + (orders.length - 2) + ' 張</div>';
        const now = doing[0];
        if (now && now.text) h += '<div class="wkg-doing">' + _face(now.who) + '<span>' + _esc(now.text) + '</span></div>';
        pin.innerHTML = h;
    }
    function _paintCounts(d) {
        const t = _q('[data-n="todo"]'), w = _q('[data-n="wait"]');
        if (t) { t.textContent = d.todo || ''; t.hidden = !d.todo; }
        if (w) { w.textContent = d.waiting ? '等妳 ' + d.waiting : ''; w.hidden = !d.waiting; }
    }

    // ── 對話 ─────────────────────────────────────────────
    // 協作 AI 彼此之間的話（派工、交件、補充）收成一列：寫是哪一種、講哪件事，點了才開全文（第二層，跟「看全文」同一扇）。
    //   寫給她的、她自己說的照舊攤開；整條對話才不會被一長串派工單洗掉。
    const BACK_AI = { aluo: 1, nova: 1 };
    function _isBack(m) { return !!((BACK_AI[m.who] && m.to !== 'rae') || (m.who === 'dan' && BACK_AI[m.to])); }
    function _foldInfo(m) {
        const t = String(m.text || '').replace(/[`*#>]/g, '').replace(/\s+/g, ' ').trim();
        let k;
        if ((k = t.match(/^工作檯掛單\s*(W\d+)（第\s*(\d+)\s*輪）\s*(.+?)\s*交件資料夾/))) return { kind: +k[2] > 1 ? '退回' : '派工', title: k[1] + ' ' + k[3] };
        if ((k = t.match(/^(.{1,80}?)\s*已交件(（[^）]*）)?$/))) return { kind: '交件', title: k[1] };
        if ((k = t.match(/^(W\d+)\s*(再補|補充|補一條|改派|改)?\s*[：:，,]?\s*(.*)$/))) return { kind: k[2] && k[2].charAt(0) === '改' ? '改單' : '補充', title: k[1] + ' ' + k[3] };
        return { kind: m.who === 'dan' ? '交代' : '回覆', title: t };
    }
    function _foldHtml(m) {
        const w = WHO[m.who] || { name: m.who, css: 'claude' };
        const f = _foldInfo(m);
        const to = m.to && WHO[m.to] && m.to !== m.who ? '<span class="wkg-hdr-to">對' + _esc(WHO[m.to].name) + '</span>' : '';
        return '<button type="button" class="wkg-fold wkg-who-' + _esc(m.who) + '" data-id="' + _esc(m.id) + '" data-more="' + _esc(m.id) + '">'
             + _face(m.who)
             + '<span class="wkg-fold-top"><span class="wkg-fold-who cg-hdr-' + w.css + '">' + _esc(w.name) + '</span>' + to + '<span class="wkg-hdr-at">' + _clock(m.at) + '</span></span>'
             + '<span class="wkg-fold-bot"><span class="wkg-fold-kind">' + _esc(f.kind) + '</span><span class="wkg-fold-title">' + _esc(f.title.slice(0, 70)) + '</span></span>'
             + '<i class="fa-solid fa-chevron-right wkg-fold-go"></i></button>';
    }
    function _msgHtml(m) {
        if (_isBack(m)) return _foldHtml(m);
        if (m.who === 'sys') return '<div class="cg-system-line wkg-sys" data-id="' + _esc(m.id) + '">' + _esc(m.text) + '</div>';
        if (m.who === 'win') return '<div class="cg-system-line wkg-sys" data-id="' + _esc(m.id) + '">' + _esc(m.label) + '：' + _esc(String(m.text).slice(0, 80)) + '</div>';
        const w = WHO[m.who] || { name: m.who, css: 'claude' };
        const to = m.to && WHO[m.to] && m.to !== m.who ? '<span class="wkg-hdr-to">對' + _esc(WHO[m.to].name) + '</span>' : '';
        const more = m.more ? '<button type="button" class="wkg-more" data-more="' + _esc(m.id) + '">看全文</button>' : '';
        const r = _rich(m.who, m.more ? String(m.text) + '…' : m.text);
        const body = '<div class="cg-bubble cg-from-' + w.css + (r.md ? ' claude-bubble-md' : '') + '">' + r.html + more + '</div>';
        if (m.who === 'rae') {
            return '<div class="cg-bubble-wrap cg-from-rae wkg-msg" data-id="' + _esc(m.id) + '">'
                 + '<div class="cg-bubble-hdr wkg-hdr">' + to + '<span class="wkg-hdr-at">' + _clock(m.at) + '</span></div>' + body + '</div>';
        }
        return '<div class="cg-bubble-wrap cg-from-' + w.css + ' wkg-msg wkg-who-' + _esc(m.who) + '" data-id="' + _esc(m.id) + '">'
             + '<div class="cg-bubble-hdr cg-hdr-' + w.css + ' wkg-hdr">' + _face(m.who) + '<span class="cg-hdr-name">' + _esc(w.name) + '</span>' + to
             + '<span class="wkg-hdr-at">' + _clock(m.at) + '</span></div>' + body + '</div>';
    }
    // 話裡提到的待辦（「第 523 條」「#523」）變成一顆可以點的：點了開那一條的每一步。
    //   在畫好的節點上找字，不碰連結、程式碼、按鈕裡的；做過的不再做（每次補畫新訊息都會整區再掃一次）。
    //   不用往回看的寫法（舊一點的 iPhone 不認，整支檔會載不起來）：# 前面那個字自己抓起來再放回去。
    const REF_RE = /第\s?(\d{1,4})\s?條|(^|[^\w&#])#(\d{2,4})(?!\d)/g;
    function _linkRefs(root) {
        if (!root) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const hits = [];
        while (walker.nextNode()) {
            const n = walker.currentNode;
            if (!n.nodeValue || n.nodeValue.length < 3 || !/[條#]/.test(n.nodeValue)) continue;
            const p = n.parentElement;
            if (!p || p.closest('a, code, pre, button, .wkg-hdr, .wkg-day, .cg-system-line')) continue;
            if (!p.closest('.cg-bubble, .wkg-full, .wkg-td-lead')) continue;   // 一步一列那種整列是打勾鈕，裡面不放
            REF_RE.lastIndex = 0;
            if (REF_RE.test(n.nodeValue)) hits.push(n);
        }
        hits.forEach(n => {
            const s = n.nodeValue, frag = document.createDocumentFragment();
            let last = 0, m;
            REF_RE.lastIndex = 0;
            while ((m = REF_RE.exec(s)) !== null) {
                const pre = m[1] ? '' : (m[2] || '');
                if (m.index + pre.length > last) frag.appendChild(document.createTextNode(s.slice(last, m.index + pre.length)));
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'wkg-ref'; b.dataset.ref = m[1] || m[3]; b.textContent = m[0].slice(pre.length);
                frag.appendChild(b);
                last = m.index + m[0].length;
            }
            if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
            n.parentNode.replaceChild(frag, n);
        });
    }
    function _paintStream(fresh) {
        const box = _q('.wkg-stream');
        if (!box) return;
        const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        if (!fresh) {
            let h = '', day = '';
            _msgs.forEach(m => { const k = _dayKey(m.at); if (k !== day) { day = k; h += '<div class="wkg-day"><span>' + _dayText(m.at) + '</span></div>'; } h += _msgHtml(m); });
            box.innerHTML = h || _note('還沒有人說話');
            box.dataset.day = day;
            _linkRefs(box);
            box.scrollTop = box.scrollHeight;
        } else {
            let h = '', day = box.dataset.day || '';
            fresh.forEach(m => { const k = _dayKey(m.at); if (k !== day) { day = k; h += '<div class="wkg-day"><span>' + _dayText(m.at) + '</span></div>'; } h += _msgHtml(m); });
            box.dataset.day = day;
            const empty = box.querySelector('.wkg-note');
            if (empty) empty.remove();
            const wait = box.querySelector('.wkg-waiting');
            if (wait) wait.insertAdjacentHTML('beforebegin', h); else box.insertAdjacentHTML('beforeend', h);
            _linkRefs(box);
            if (nearBottom) box.scrollTop = box.scrollHeight;
        }
        _paintWaiting();
    }
    function _paintWaiting() {
        const box = _q('.wkg-stream');
        if (!box) return;
        const old = box.querySelector('.wkg-waiting');
        if (!_waitFor) { if (old) old.remove(); return; }
        if (old) return;
        const seek = (window.AureliaSeek && typeof window.AureliaSeek.html === 'function') ? window.AureliaSeek.html('tiny') : '<span class="wkg-dots"><i></i><i></i><i></i></span>';
        box.insertAdjacentHTML('beforeend', '<div class="cg-bubble-wrap cg-from-' + WHO[_waitFor.who].css + ' wkg-msg wkg-waiting">'
            + '<div class="cg-bubble-hdr cg-hdr-' + WHO[_waitFor.who].css + ' wkg-hdr">' + _face(_waitFor.who) + '<span class="cg-hdr-name">' + WHO[_waitFor.who].name + '</span></div>'
            + '<div class="cg-bubble cg-from-' + WHO[_waitFor.who].css + ' wkg-wait-bubble">' + seek + '</div></div>');
        box.scrollTop = box.scrollHeight;
    }

    async function _pull(first) {
        if (_busy || !_root) return;
        _busy = true;
        try {
            const d = await _get('part=feed&limit=' + (first ? 60 : 40) + (first || !_last ? '' : '&since=' + _last));
            if (!_root) return;
            const seen = {};
            _msgs.forEach(m => { seen[m.id] = 1; });
            const fresh = (d.msgs || []).filter(m => !seen[m.id]);
            if (first) _msgs = d.msgs || []; else _msgs = _msgs.concat(fresh).slice(-200);
            if (_msgs.length) _last = _msgs[_msgs.length - 1].at;
            if (_waitFor && (fresh.some(m => (m.who === _waitFor.who || m.who === 'sys') && m.at >= _waitFor.at) || Date.now() - _waitFor.at > WAIT_MAX_MS)) _waitFor = null;
            _paintPin(d); _paintCounts(d);
            if (first) _paintStream(null); else if (fresh.length) _paintStream(fresh); else _paintWaiting();
        } catch (e) {
            if (first) {
                const box = _q('.wkg-stream'), pin = _q('.wkg-pin');
                if (box) box.innerHTML = _note(_whyText(e));
                if (pin) pin.innerHTML = '';
            }
        } finally { _busy = false; }
    }
    function _tick() {
        clearTimeout(_timer);
        if (!_root || !_root.isConnected) { _root = null; return; }   // 子面板換頁、關窗：停
        _timer = setTimeout(async () => {
            if (_root && _root.isConnected && _tab === 'chat' && document.visibilityState === 'visible' && _q('.wkg-layer').hidden) await _pull(false);
            _tick();
        }, _waitFor ? POLL_WAIT_MS : POLL_MS);
    }

    // ── 傳話 ─────────────────────────────────────────────
    async function _send() {
        const box = _q('.wkg-input'), btn = _q('.wkg-send');
        const text = box ? box.value.trim() : '';
        if (!text || !btn || btn.disabled) return;
        btn.disabled = true;
        try {
            const r = await _post({ to: _to, text: text });
            if (r && r.error) throw new Error(r.error);
            box.value = ''; _grow(box);
            _waitFor = { who: _to, at: Date.now() - 2000 };
            await _pull(false);
            _tick();
        } catch (e) {
            const why = /^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '沒送出去：現在連不到電腦' : '沒送出去：' + ((e && e.message) || '');
            if (window.AUI && window.AUI.toast) window.AUI.toast(why); else alert(why);
        } finally { btn.disabled = false; }
    }
    function _grow(box) { box.style.height = 'auto'; box.style.height = Math.min(120, box.scrollHeight) + 'px'; }

    // ── 第二層（全文、一條待辦、一條進度線）：蓋住分頁和內容，返回鈕用子面板頂列那顆 ──
    function _openLayer(title, html, foot) {
        const layer = _q('.wkg-layer');
        if (!layer) return;
        layer.querySelector('.wkg-layer-body').innerHTML = html;
        _layerFoot(foot || '');
        _linkRefs(layer.querySelector('.wkg-layer-body'));
        layer.hidden = false;
        layer.querySelector('.wkg-layer-body').scrollTop = 0;
        const CW = window.ChatWindow;
        if (CW && CW.setSubPanelHead) CW.setSubPanelHead(title, _closeLayer);
    }
    function _layerFoot(html) {
        const f = _q('.wkg-layer-foot');
        if (f) { f.innerHTML = html; f.hidden = !html; }
    }
    function _closeLayer() {
        const layer = _q('.wkg-layer');
        if (layer) { layer.hidden = true; layer.querySelector('.wkg-layer-body').innerHTML = ''; }
        _layerFoot('');
        if (_todoOpen) { _todoOpen = null; if (_tab === 'todo') _paintTodo(); }
        const CW = window.ChatWindow;
        if (CW && CW.setSubPanelHead) CW.setSubPanelHead('', null);
    }
    async function _openFull(id) {
        const m = _msgs.find(x => x.id === id);
        const w = m && WHO[m.who] ? WHO[m.who].name : '';
        const who = m ? m.who : '';
        const full = function (t) { const r = _rich(who, t); return '<div class="wkg-full' + (r.md ? ' claude-bubble-md' : '') + '">' + r.html + '</div>'; };
        _openLayer(w ? w + '說的' : '全文', full(m ? m.text : '') + _listGhost());
        try {
            const d = await _get('part=msg&id=' + encodeURIComponent(id));
            const body = _q('.wkg-layer-body');
            if (body && !_q('.wkg-layer').hidden) { body.innerHTML = full(d.text || d.error || ''); _linkRefs(body); }
        } catch (e) {
            const body = _q('.wkg-layer-body');
            if (body) body.innerHTML = '<div class="wkg-full">' + _text(m ? m.text : '') + '</div>' + _note(_whyText(e));
        }
    }

    // ── 待辦 ─────────────────────────────────────────────
    function _paintTodo() {
        const pane = _q('[data-pane="todo"]');
        if (!pane) return;
        const every = (_todo && _todo.items) || [];
        // 專案那排：只有一個專案（或舊版的橋沒給專案）就不畫
        const projs = [];
        every.forEach(i => { const p = i.project || ''; if (p && projs.indexOf(p) < 0) projs.push(p); });
        const cnt = p => every.filter(i => i.project === p).length;
        projs.sort((a, b) => (b === '奧瑞亞') - (a === '奧瑞亞') || cnt(b) - cnt(a));   // 主專案排第一，其餘條數多的在前
        if (projs.length && projs.indexOf(_todoProj) < 0) _todoProj = projs[0];
        const all = projs.length ? every.filter(i => i.project === _todoProj) : every;
        const projRow = projs.length > 1 ? '<div class="wkg-chips wkg-projs">' + projs.map(p =>
            '<button type="button" class="wkg-chip' + (p === _todoProj ? ' is-on' : '') + '" data-proj="' + _esc(p) + '">' + _esc(PROJ_NAME[p] || p)
            + '<b>' + every.filter(i => i.project === p).length + '</b></button>').join('') + '</div>' : '';
        const chips = projRow + '<div class="wkg-chips">' + TODO_TABS.map(t => {
            const n = all.filter(i => i.who === t[0]).length;
            return '<button type="button" class="wkg-chip' + (t[0] === _todoWho ? ' is-on' : '') + '" data-who="' + t[0] + '">' + t[1] + '<b>' + n + '</b></button>';
        }).join('') + '</div>';
        if (!_todo) { pane.innerHTML = chips + '<div class="wkg-list">' + _listGhost() + '</div>'; return; }
        const list = all.filter(i => i.who === _todoWho);
        const keep = pane.querySelector('.wkg-list');
        const top = keep ? keep.scrollTop : 0;
        pane.innerHTML = chips + '<div class="wkg-list">' + (list.length ? list.map(i => {
            // 清單只放短標題和做到第幾步；整段內容點進去一步一列看（舊版的橋沒有步數，照舊放兩行內容）
            const sub = i.n ? '<span class="wkg-card-sub">' + i.n + ' 步' + (i.ok ? '・勾了 ' + i.ok : '') + '</span><progress class="wkg-meter" max="' + i.n + '" value="' + (i.ok || 0) + '"></progress>'
                : '<span class="wkg-card-sub">' + _esc(i.lead != null ? i.lead : i.text) + '</span>';
            return '<button type="button" class="wkg-card wkg-todo" data-todo="' + _esc(i.id) + '"><span class="wkg-card-no">#' + _esc(i.id) + '</span>'
                + '<span class="wkg-card-main"><span class="wkg-card-title">' + _esc(i.title) + '</span>' + sub + '</span>'
                + '<i class="fa-solid fa-chevron-right"></i></button>';
        }).join('') : _note('這一類沒有待辦')) + '</div>';
        const now = pane.querySelector('.wkg-list');
        if (now && top) now.scrollTop = top;
    }
    // 一條待辦點進去：一步一列、每列前面一個勾；最下面固定一顆「整條做完」（做完的變成「放回去」）
    function _todoHtml(it) {
        const lead = it.lead ? '<div class="wkg-now wkg-td-lead">' + _text(it.lead) + '</div>' : '';
        const steps = (it.steps || []).length ? '<div class="wkg-steps">' + it.steps.map(s =>
            '<button type="button" class="wkg-step' + (s.done ? ' is-done' : '') + '" data-step="' + s.n + '" aria-pressed="' + (s.done ? 'true' : 'false') + '">'
            + '<span class="wkg-box"><i class="fa-solid fa-check"></i></span><span class="wkg-step-text">' + _text(s.text) + '</span></button>').join('') + '</div>' : '';
        const ans = it.answer ? '<div class="wkg-td-ans"><i class="fa-solid fa-reply"></i><span>妳回過：' + _esc(it.answer) + '</span></div>' : '';
        return lead + steps + ans;
    }
    function _todoFoot(it) {
        const n = (it.steps || []).length, ok = (it.steps || []).filter(s => s.done).length;
        if (it.done) return '<span class="wkg-td-state"><i class="fa-solid fa-circle-check"></i>這條勾掉了</span><button type="button" class="wkg-td-btn" data-td-done="0">放回去</button>';
        return '<span class="wkg-td-state">' + (n ? '勾了 ' + ok + '／' + n + ' 步' : '') + '</span>'
            + '<button type="button" class="wkg-td-btn is-main' + (n && ok === n ? ' is-ready' : '') + '" data-td-done="1"><i class="fa-solid fa-check"></i>整條做完</button>';
    }
    function _todoPaint(it) {
        const body = _q('.wkg-layer-body');
        if (!body || _q('.wkg-layer').hidden || !_todoOpen || String(_todoOpen.id) !== String(it.id)) return;
        _todoOpen = it;
        const top = body.scrollTop;
        body.innerHTML = _todoHtml(it);
        _linkRefs(body);
        body.scrollTop = top;
        _layerFoot(_todoFoot(it));
    }
    // 清單上那一張跟著改（步數、勾掉的拿掉、放回去的等下次重讀）
    function _todoSync(it) {
        if (!_todo || !_todo.items) return;
        const k = _todo.items.findIndex(i => String(i.id) === String(it.id));
        if (it.done) { if (k >= 0) _todo.items.splice(k, 1); return; }
        const row = { id: String(it.id), who: it.who, project: it.project, title: it.title, lead: String(it.lead || '').slice(0, 90),
                      n: (it.steps || []).length, ok: (it.steps || []).filter(s => s.done).length };
        if (k >= 0) _todo.items[k] = row; else _todo.items.unshift(row);
    }
    async function _openTodo(id) {
        const light = ((_todo && _todo.items) || []).find(i => String(i.id) === String(id));
        _todoOpen = { id: String(id) };
        _openLayer('#' + id + (light ? ' ' + light.title : ''), _listGhost());
        try {
            const d = await _get('part=todo&id=' + encodeURIComponent(id));
            if (!_todoOpen || _todoOpen.id !== String(id)) return;
            if (d && d.item) {
                const CW = window.ChatWindow;
                if (!light && CW && CW.setSubPanelHead) CW.setSubPanelHead('#' + id + ' ' + d.item.title, _closeLayer);
                _todoPaint(d.item);
            } else {
                // 舊版的橋：沒有一步一步，只有清單裡那段字
                const body = _q('.wkg-layer-body');
                if (body) body.innerHTML = (light && light.text ? '<div class="wkg-full">' + _text(light.text) + '</div>' : '')
                    + _note(d && d.error && !d.items ? d.error : '電腦上的橋重開之後，這裡才會一步一列、可以打勾。');
            }
        } catch (e) {
            const body = _q('.wkg-layer-body');
            if (body && _todoOpen && _todoOpen.id === String(id)) body.innerHTML = _note(_whyText(e));
        }
    }
    let _ticking = false;
    async function _todoTick(step, want) {
        const it = _todoOpen;
        if (!it || !it.title || _ticking) return;
        const s = step == null ? null : (it.steps || []).find(x => String(x.n) === String(step));
        if (step != null && !s) return;
        _ticking = true;
        // 先照按的畫出來，橋回了再對一次；沒成就退回去
        const btn = s ? _q('.wkg-step[data-step="' + s.n + '"]') : null;
        if (btn) { btn.classList.toggle('is-done', want); btn.setAttribute('aria-pressed', want ? 'true' : 'false'); }
        const undo = () => { if (btn) { btn.classList.toggle('is-done', !want); btn.setAttribute('aria-pressed', want ? 'false' : 'true'); } };
        const say = (why) => { if (window.AUI && window.AUI.toast) window.AUI.toast(why); else { const f = _q('.wkg-td-state'); if (f) f.textContent = why; } };
        try {
            const body = { todo: it.id, done: want };
            if (s) { body.step = s.n; body.sig = String(s.text || '').slice(0, 24); }
            const r = await _post(body);
            if (r && r.ok && r.item) { _todoSync(r.item); _todoPaint(r.item); }
            else { undo(); say(r && r.error === '要選對誰說' ? '電腦上的橋還是舊版，重開橋之後才能打勾。' : ((r && r.error) || '沒勾成，再按一次')); }
        } catch (e) { undo(); say(_whyText(e)); }
        _ticking = false;
    }
    async function _loadTodo() {
        _paintTodo();
        try { _todo = await _get('part=todo'); _paintTodo(); }
        catch (e) { const l = _q('[data-pane="todo"] .wkg-list'); if (l) l.innerHTML = _note(_whyText(e)); }
    }

    // ── 進度 ─────────────────────────────────────────────
    function _paintMap() {
        const pane = _q('[data-pane="map"]');
        if (!pane) return;
        if (!_map) { pane.innerHTML = '<div class="wkg-list">' + _listGhost() + '</div>'; return; }
        const lines = (_map.lines || []).slice().sort((a, b) => (b.wait > 0) - (a.wait > 0));
        pane.innerHTML = '<div class="wkg-list">' + (lines.length ? lines.map(l => {
            const total = l.nodes.length, done = l.nodes.filter(n => n.state === 'done').length;
            return '<button type="button" class="wkg-card wkg-line' + (l.wait ? ' is-wait' : '') + '" data-line="' + _esc(l.id) + '">'
                + '<span class="wkg-card-main"><span class="wkg-card-title">' + _esc(l.title) + '</span><span class="wkg-card-sub">' + _esc(l.now) + '</span>'
                + '<progress class="wkg-meter" max="' + (total || 1) + '" value="' + done + '"></progress></span>'
                + (l.wait ? '<span class="wkg-tag wkg-tag-hot">等妳</span>' : '<i class="fa-solid fa-chevron-right"></i>') + '</button>';
        }).join('') : _note('還沒有進度線')) + '</div>';
    }
    async function _loadMap() {
        _paintMap();
        try { _map = await _get('part=map'); _paintMap(); }
        catch (e) { const l = _q('[data-pane="map"] .wkg-list'); if (l) l.innerHTML = _note(_whyText(e)); }
    }
    function _openLine(id) {
        const l = ((_map && _map.lines) || []).find(x => String(x.id) === String(id));
        if (!l) return;
        // 還沒做完的排前面（等她的最上面），做完的照新到舊接在後面：一打開就看到現在卡在哪
        const her = n => n.who === '妳' && n.state !== 'done';
        const open = l.nodes.filter(n => n.state !== 'done'), shut = l.nodes.filter(n => n.state === 'done').reverse();
        const nodes = open.filter(her).concat(open.filter(n => !her(n)), shut);
        _openLayer(l.title, '<div class="wkg-now">' + _esc(l.now) + '</div><div class="wkg-nodes">' + nodes.map(n =>
            '<div class="wkg-node is-' + _esc(n.state || 'todo') + (n.who === '妳' && n.state !== 'done' ? ' is-her' : '') + '">'
            + '<i class="fa-solid ' + (STATE_ICON[n.state] || STATE_ICON.todo) + '"></i>'
            + '<span class="wkg-node-main"><span class="wkg-node-text">' + _esc(n.text) + '</span><span class="wkg-node-who">' + _esc(n.who) + '</span></span></div>').join('') + '</div>');
    }

    // ── 換分頁、綁事件 ───────────────────────────────────
    function _show(tab) {
        _tab = tab;
        _root.querySelectorAll('.wkg-tab').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
        _root.querySelectorAll('.wkg-pane').forEach(p => { p.hidden = p.dataset.pane !== tab; });
        if (tab === 'todo') _loadTodo();
        else if (tab === 'map') _loadMap();
        else { const box = _q('.wkg-stream'); if (box) box.scrollTop = box.scrollHeight; _pull(false); }
    }
    function _bind() {
        _root.addEventListener('click', (e) => {
            const tab = e.target.closest('.wkg-tab');
            if (tab) { _show(tab.dataset.tab); return; }
            const more = e.target.closest('[data-more]');
            if (more) { _openFull(more.dataset.more); return; }
            const to = e.target.closest('.wkg-to-btn');
            if (to) {
                _to = to.dataset.to;
                _root.querySelectorAll('.wkg-to-btn').forEach(b => { const on = b === to; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
                const box = _q('.wkg-input'); if (box) box.placeholder = '對' + WHO[_to].name + '說';
                return;
            }
            if (e.target.closest('.wkg-send')) { _send(); return; }
            const chip = e.target.closest('.wkg-chip');
            if (chip) { if (chip.dataset.proj) _todoProj = chip.dataset.proj; else _todoWho = chip.dataset.who; _paintTodo(); return; }
            const td = e.target.closest('[data-todo]');
            if (td) { _openTodo(td.dataset.todo); return; }
            const ref = e.target.closest('.wkg-ref');
            if (ref) { _openTodo(ref.dataset.ref); return; }
            const st = e.target.closest('.wkg-step');
            if (st) { _todoTick(st.dataset.step, !st.classList.contains('is-done')); return; }
            const whole = e.target.closest('[data-td-done]');
            if (whole) { _todoTick(null, whole.dataset.tdDone === '1'); return; }
            const ln = e.target.closest('[data-line]');
            if (ln) _openLine(ln.dataset.line);
        });
        const box = _q('.wkg-input');
        if (box) {
            box.addEventListener('input', () => _grow(box));
            // 電腦鍵盤 Enter 送出、Shift+Enter 換行；觸控螢幕的 Enter 一律換行（送出按右邊那顆）
            box.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
                if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
                e.preventDefault(); _send();
            });
        }
    }

    window.WorkGroup = {
        launch: function (container) {
            clearTimeout(_timer);
            container.innerHTML = _shell();
            _root = container.querySelector('.wkg-root');
            _tab = 'chat'; _msgs = []; _last = 0; _waitFor = null; _todo = null; _todoOpen = null; _map = null; _busy = false;
            _bind();
            _pull(true).then(_tick);
        },
        // 測試用：現在畫面上有幾則、在等誰
        _peek: function () { return { n: _msgs.length, tab: _tab, wait: _waitFor && _waitFor.who, to: _to }; },
    };
})();
