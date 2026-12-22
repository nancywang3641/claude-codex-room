// ============================================================
// core/work_group.js — 宿舍「工作群」（2026-12-20，window.WorkGroup）
//
// 電腦上工作檯的手機版：專案的丹、阿洛、Nova 之間講的話排成一條對話，上面釘著正在跑的派工單，
// 另外幾頁是討論（core/work_talk.js）、待辦、進度地圖、展示、額度。資料全在她電腦上，這頁只跟橋要（cc-bridge work_group.py，GET/POST /v1/work）。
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
        muse: { name: 'MUSE', css: 'muse' },
        rae:  { name: '妳',   css: 'rae' },
        all:  { name: '大家', css: 'rae' },
    };
    const SAY_TO = ['dan', 'aluo', 'nova'];
    // MUSE 只用信互傳（橋看信收進來、橋寄出去）：選人那排有他，但不算進「大家」、沒有額度上限、送出前先確認（寄出去收不回來）
    const PICK_TO = SAY_TO.concat('muse', 'all');
    const POLL_MS = 15000, POLL_WAIT_MS = 4000, WAIT_MAX_MS = 20 * 60 * 1000;
    const STATUS_TXT = { '在做': '在做', '交件': '交件了，等丹驗', '退回': '退回重做', '排隊': '排隊中' };
    const TODO_TABS = [['rae', '妳的'], ['decide', '要決定'], ['dan', '丹的']];
    const STATE_ICON = { done: 'fa-circle-check', doing: 'fa-circle-half-stroke', todo: 'fa-circle' };

    let _root = null, _timer = 0, _tab = 'chat', _msgs = [], _last = 0, _to = 'dan';
    let _waitFor = null;      // 她剛傳話給誰、幾點傳的：等到那個人有新的一句就收掉
    let _out = {};            // 誰到上限了 → 幾點恢復（秒）；橋那包動態一起帶來
    let _todo = null, _todoWho = 'rae', _todoProj = '奧瑞亞', _todoOpen = null, _map = null, _busy = false;
    let _shows = null, _board = null, _showAt = -1, _showUrls = {}, _showImgs = {}, _showTimer = 0, _showSeq = 0, _quota = null, _quotaAt = 0, _quotaBusy = false, _asks = {};
    let _plan = null, _doing = [];   // 等回覆時看得到做到哪：丹這一輪的步驟（橋從主窗的紀錄讀的）、阿洛和 Nova 剛做的那一步
    let _tks = {}, _tkBusy = false;   // 她寫給丹的每一句都有號：id → { no, state: wait｜doing｜done｜seen｜back, re 回覆那則, can 拿得回來 }（橋一起帶來）
    let _talk = null;   // 「討論」頁（core/work_talk.js），每次開這頁建一份
    let _picks = [], _upUrls = {}, _upSeq = 0;   // 要跟這句一起送的圖（data: 網址）；動態裡她貼過的圖（檔名 → blob 網址）
    const PICK_MAX = 4, PICK_SIDE = 1600, PICK_KEEP = 1200000;   // 一句最多幾張；長邊超過就縮；小於這麼大的原檔照送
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
    function _face(who) {
        if (who === 'muse') return '<span class="wkg-face wkg-face-mail"><i class="fa-solid fa-envelope"></i></span>';
        return FACES[who] ? '<img class="wkg-face" src="' + FACES[who] + '" alt="">' : '';
    }

    // ── 骨架 ─────────────────────────────────────────────
    function _shell() {
        return '<div class="wkg-root">'
            + '<div class="wkg-pin" aria-live="polite">' + _pinGhost() + '</div>'
            + '<div class="wkg-tabs" role="tablist">'
            +   '<button type="button" class="wkg-tab is-on" role="tab" data-tab="chat"><span>群聊</span></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="talk"><span>討論</span><b class="wkg-n wkg-n-hot" data-n="talk" hidden></b></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="todo"><span>待辦</span><b class="wkg-n" data-n="todo" hidden></b></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="map"><span>進度</span><b class="wkg-n wkg-n-hot" data-n="wait" hidden></b></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="show"><span>展示</span></button>'
            +   '<button type="button" class="wkg-tab" role="tab" data-tab="quota"><span>額度</span></button>'
            + '</div>'
            + '<div class="wkg-pane wkg-pane-chat" data-pane="chat">'
            +   '<div class="wkg-stream">' + _msgGhost() + '</div>'
            +   '<div class="wkg-say">'
            +     '<div class="wkg-to" role="radiogroup" aria-label="對誰說">'
            +       PICK_TO.map(w => '<button type="button" class="wkg-to-btn' + (w === _to ? ' is-on' : '') + '" role="radio" data-to="' + w + '">'
            +           (w === 'all' ? '<i class="fa-solid fa-users wkg-to-all"></i>' : _face(w)) + '<span>' + WHO[w].name + '</span><i class="fa-solid fa-moon wkg-to-zz"></i></button>').join('')
            +     '</div>'
            +     '<div class="wkg-picks" hidden></div>'
            +     '<div class="wkg-say-row"><button type="button" class="wkg-pic" title="貼圖" aria-label="貼圖"><i class="fa-solid fa-image"></i></button>'
            +     '<input type="file" class="wkg-file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden>'
            +     '<textarea class="wkg-input" rows="1" placeholder="' + _esc(_sayHint()) + '"></textarea>'
            +     '<button type="button" class="wkg-send" title="送出" aria-label="送出"><i class="fa-solid fa-paper-plane"></i></button></div>'
            +   '</div>'
            + '</div>'
            + '<div class="wkg-pane wkg-pane-talk" data-pane="talk" hidden></div>'
            + '<div class="wkg-pane wkg-pane-todo" data-pane="todo" hidden></div>'
            + '<div class="wkg-pane wkg-pane-map" data-pane="map" hidden></div>'
            + '<div class="wkg-pane wkg-pane-show" data-pane="show" hidden></div>'
            + '<div class="wkg-pane wkg-pane-quota" data-pane="quota" hidden></div>'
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

    // ── 誰到上限了：選人那排變灰＋月亮，輸入框寫幾點恢復；對大家說會自己跳過他們 ──
    function _sayHint() {
        if (_to === 'muse') return '寫信給 MUSE';   // 收不回來那句放在送出前的確認裡，窄螢幕這行才不折兩行
        if (_to !== 'all' && _out[_to]) return WHO[_to].name + '到上限了，' + _clock(_out[_to] * 1000) + ' 恢復';
        const off = SAY_TO.filter(w => _out[w]).map(w => WHO[w].name);
        if (_to === 'all' && off.length) return '對大家說（' + off.join('、') + '到上限，先跳過）';
        if (_to === 'dan' && _tkOpen().length) return '對丹說，會先拿號排著';
        return '對' + WHO[_to].name + '說';
    }
    function _paintOut(out) {
        _out = out && typeof out === 'object' ? out : {};
        if (!_root) return;
        _root.querySelectorAll('.wkg-to-btn').forEach(b => { const off = !!_out[b.dataset.to]; b.classList.toggle('is-out', off); b.title = off ? '到上限了，' + _clock(_out[b.dataset.to] * 1000) + ' 恢復' : ''; });
        const box = _q('.wkg-input'); if (box) box.placeholder = _sayHint();
    }

    // ── 上面釘著的單 ──────────────────────────────────────
    function _paintPin(d) {
        const pin = _q('.wkg-pin');
        if (!pin) return;
        const orders = (d.orders || []).filter(o => o.status === '在做' || o.status === '交件' || o.status === '退回' || o.status === '排隊');
        const doing = (d.doing || []).slice().sort((a, b) => b.last - a.last);
        const tk = _tkBar();
        if (!orders.length && !doing.length && !tk) { pin.innerHTML = '<div class="wkg-order wkg-order-none"><i class="fa-solid fa-mug-hot"></i><span>現在沒有單在跑</span></div>'; return; }
        let h = tk;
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
        const t = _q('[data-n="todo"]'), w = _q('[data-n="wait"]'), k = _q('[data-n="talk"]');
        if (k) { k.textContent = d.talks || ''; k.hidden = !d.talks; }
        if (t) { t.textContent = d.todo || ''; t.hidden = !d.todo; }
        if (w) { w.innerHTML = d.waiting ? '<span class="wkg-n-word">等妳 </span>' + (+d.waiting || 0) : ''; w.hidden = !d.waiting; }
    }

    // ── 單號：她寫給丹的每一句拿一個號，丹在忙就排著，閒下來照號一次收 ──
    const TK_TXT = { wait: '排隊中', doing: '在做', done: '好了', seen: '看過了' };
    const TK_ICON = { wait: 'fa-ticket', doing: 'fa-circle-half-stroke', done: 'fa-circle-check', seen: 'fa-circle-check' };
    function _tkOpen() { return Object.values(_tks).filter(t => t.state === 'wait' || t.state === 'doing').sort((a, b) => a.at - b.at); }
    function _tkNos(list) { return list.map(t => t.no).join('、') + ' 號'; }
    function _tkTag(t) { return '<span class="wkg-tk is-' + _esc(t.state) + '"><i class="fa-solid ' + (TK_ICON[t.state] || TK_ICON.wait) + '"></i>' + _esc(t.no) + ' 號・' + _esc(TK_TXT[t.state] || '') + '</span>'; }
    function _tkBar() {
        const open = _tkOpen(), now = open.filter(t => t.state === 'doing'), wait = open.filter(t => t.state === 'wait');
        if (!open.length) return '';
        return '<button type="button" class="wkg-tkbar" data-tk-list>' + _face('dan') + '<span>' + [now.length ? '在做 ' + _tkNos(now) : '', wait.length ? '排著 ' + _tkNos(wait) : ''].filter(Boolean).join('　') + '</span><i class="fa-solid fa-chevron-right"></i></button>';
    }
    // 泡泡上的號跟著變：她那則標排到哪、丹回的那則標回的是幾號；拿回去的那句從群裡收掉
    function _paintTickets(list) {
        _tks = {};
        (list || []).forEach(t => { _tks[t.id] = t; });
        const box = _q('.wkg-stream');
        if (!box) return;
        const back = {};
        Object.values(_tks).forEach(t => { if (t.state === 'done' && t.re) (back[t.re] = back[t.re] || []).push(t); });
        box.querySelectorAll('.wkg-msg[data-id]').forEach(el => {
            const t = _tks[el.dataset.id], b = back[el.dataset.id], hdr = el.querySelector('.wkg-hdr');
            if (!hdr || (!t && !b)) return;
            if (t && t.state === 'back') { el.remove(); return; }
            const h = t ? _tkTag(t) : '<span class="wkg-tk is-back-to">回 ' + _esc(_tkNos(b.sort((x, y) => x.at - y.at))) + '</span>';
            const sig = h + (t && t.can ? '+' : '');
            if (el.dataset.tk === sig) return;
            el.dataset.tk = sig;
            const old = hdr.querySelector('.wkg-tk'); if (old) old.remove();
            const at = hdr.querySelector('.wkg-hdr-at');
            if (at) at.insertAdjacentHTML('beforebegin', h); else hdr.insertAdjacentHTML('beforeend', h);
            const btn = el.querySelector('.wkg-tk-back');
            if (t && t.can) { if (!btn) el.insertAdjacentHTML('beforeend', '<button type="button" class="wkg-tk-back" data-tk-back="' + _esc(t.id) + '"><i class="fa-solid fa-rotate-left"></i>拿回來改</button>'); }
            else if (btn) btn.remove();
        });
        _msgs = _msgs.filter(m => !(_tks[m.id] && _tks[m.id].state === 'back'));
        const inp = _q('.wkg-input'); if (inp) inp.placeholder = _sayHint();
    }
    // 第二層：還沒做完的照號排，下面是今天做好的
    function _tkListHtml() {
        const txt = (t) => t.text || String((_msgs.find(m => m.id === t.id) || {}).text || '').replace(/\s+/g, ' ').slice(0, 120);
        const row = (t) => '<div class="wkg-tkrow is-' + _esc(t.state) + '"><button type="button" class="wkg-tkrow-main" data-tk-go="' + _esc(t.re || t.id) + '"><b>' + _esc(t.no) + '</b><span><small>' + _clock(t.at) + '・' + _esc(TK_TXT[t.state]) + '</small><span>' + _esc(txt(t) || '（只有圖）') + '</span></span></button>'
            + (t.can ? '<button type="button" class="wkg-tk-back" data-tk-back="' + _esc(t.id) + '"><i class="fa-solid fa-rotate-left"></i>拿回來改</button>' : '') + '</div>';
        const open = _tkOpen(), today = _dayKey(Date.now());
        const done = Object.values(_tks).filter(t => (t.state === 'done' || t.state === 'seen') && _dayKey(t.at) === today && _msgs.some(m => m.id === t.id)).sort((a, b) => b.at - a.at);
        return '<div class="wkg-tklist">' + (open.length ? '<h4>還沒做完</h4>' + open.map(row).join('') : _note('現在沒有排著的')) + (done.length ? '<h4>今天做好的</h4>' + done.map(row).join('') : '') + '</div>';
    }
    function _openTickets() { _openLayer('排隊單', _tkListHtml()); }
    function _tkRepaintList() {
        const el = _q('.wkg-layer-body .wkg-tklist');
        if (el && !_q('.wkg-layer').hidden) { const h = _tkListHtml(); if (el.outerHTML !== h) el.outerHTML = h; }
    }
    function _tkGo(id) {
        const el = _q('.wkg-stream .wkg-msg[data-id="' + id + '"]');
        _closeLayer();
        if (!el) { _toast('這句比較早，要往上翻'); return; }
        el.scrollIntoView({ block: 'center' });
        el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash');
    }
    async function _tkBack(id) {
        const box = _q('.wkg-input');
        if (_tkBusy || !box) return;
        if (box.value.trim() || _picks.length) { _toast('輸入框裡還有字，先送出或清掉再拿'); return; }
        _tkBusy = true;
        try {
            const r = await _post({ takeback: id });
            if (r && r.error) throw new Error(r.error);
            if (!_q('.wkg-layer').hidden) _closeLayer();
            const dan = _q('.wkg-to-btn[data-to="dan"]'); if (dan && _to !== 'dan') dan.click();
            box.value = r.text || ''; _grow(box);
            for (const n of (r.imgs || [])) { try { _picks.push({ url: await _readUrl(await (await fetch(await _upUrl(n))).blob()) }); } catch (_) { _toast('有一張圖沒拿回來'); } }
            _paintPicks();
            if (_tks[id]) { _tks[id].state = 'back'; _tks[id].can = false; }
            _paintTickets(Object.values(_tks));
            if (!_tkOpen().length) { _waitFor = null; _paintWaiting(); }
            box.focus({ preventScroll: true });
            _busy = false; await _pull(false);
        } catch (e) { _toast(/^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '沒拿回來：現在連不到電腦' : ((e && e.message) || '沒拿回來')); await _pull(false); }
        finally { _tkBusy = false; }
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
        if (m.kind === 'ask' && m.who === 'win') return _askHtml(m);
        if (m.who === 'win') return '<div class="cg-system-line wkg-sys" data-id="' + _esc(m.id) + '">' + _esc(m.label) + '：' + _esc(String(m.text).slice(0, 80)) + '</div>';
        const w = WHO[m.who] || { name: m.who, css: 'claude' };
        const to = m.to && WHO[m.to] && m.to !== m.who ? '<span class="wkg-hdr-to">對' + _esc(WHO[m.to].name) + '</span>' : '';
        const more = m.more ? '<button type="button" class="wkg-more" data-more="' + _esc(m.id) + '">看全文</button>' : '';
        const r = _rich(m.who, m.more ? String(m.text) + '…' : m.text);
        const imgs = m.who === 'rae' && m.imgs && m.imgs.length
            ? '<div class="wkg-imgs">' + m.imgs.map(n => '<button type="button" class="wkg-img" data-img="' + _esc(n) + '" aria-label="看大圖"></button>').join('') + '</div>' : '';
        const body = '<div class="cg-bubble cg-from-' + w.css + (r.md ? ' claude-bubble-md' : '') + (imgs && !m.text ? ' wkg-only-img' : '') + '">' + imgs + r.html + more + '</div>';
        if (m.who === 'rae') {
            return '<div class="cg-bubble-wrap cg-from-rae wkg-msg" data-id="' + _esc(m.id) + '">'
                 + '<div class="cg-bubble-hdr wkg-hdr">' + to + '<span class="wkg-hdr-at">' + _clock(m.at) + '</span></div>' + body + '</div>';
        }
        return '<div class="cg-bubble-wrap cg-from-' + w.css + ' wkg-msg wkg-who-' + _esc(m.who) + '" data-id="' + _esc(m.id) + '">'
             + '<div class="cg-bubble-hdr cg-hdr-' + w.css + ' wkg-hdr">' + _face(m.who) + '<span class="cg-hdr-name">' + _esc(w.name) + '</span>' + to
             + '<span class="wkg-hdr-at">' + _clock(m.at) + '</span></div>' + body + '</div>';
    }
    // 別的視窗停下來問她的題：照那個窗寫的排版，還開著的底下放「可以」「回一句」（回了那個窗就當成她打的字收進去）
    function _askHtml(m) {
        const more = m.more ? '<button type="button" class="wkg-more" data-more="' + _esc(m.id) + '">看全文</button>' : '';
        const r = _rich('win', m.text);
        return '<div class="cg-bubble-wrap cg-from-claude wkg-msg wkg-ask" data-id="' + _esc(m.id) + '">'
             + '<div class="cg-bubble-hdr cg-hdr-claude wkg-hdr"><span class="cg-hdr-name">' + _esc(m.label) + '</span><span class="wkg-hdr-to">問妳</span>'
             + '<span class="wkg-hdr-at">' + _clock(m.at) + '</span></div>'
             + '<div class="cg-bubble cg-from-claude' + (r.md ? ' claude-bubble-md' : '') + '">' + r.html + more + '</div>'
             + '<div class="wkg-ask-act" data-ask="' + _esc(m.id) + '" data-ask-who="' + _esc(m.label) + '"' + (_asks[m.id] ? '' : ' hidden') + '>'
             + '<button type="button" class="wkg-td-btn is-main" data-ask-yes><i class="fa-solid fa-check"></i>可以</button>'
             + '<button type="button" class="wkg-td-btn" data-ask-say><i class="fa-solid fa-pen"></i>回一句</button></div></div>';
    }
    function _paintAsks(ids) {
        _asks = {};
        (Array.isArray(ids) ? ids : []).forEach(id => { _asks[id] = 1; });
        if (_root) _root.querySelectorAll('.wkg-ask-act').forEach(el => { el.hidden = !_asks[el.dataset.ask]; });
    }
    async function _askReply(bar, text) {
        const btns = bar.querySelectorAll('button');
        if (btns[0] && btns[0].disabled) return;
        btns.forEach(b => { b.disabled = true; });
        try {
            const r = await _post({ reply: bar.dataset.ask, text: text });
            if (r && r.error) throw new Error(r.error);
            bar.hidden = true; delete _asks[bar.dataset.ask];
            await _pull(false);
        } catch (e) {
            btns.forEach(b => { b.disabled = false; });
            const why = '沒送出去：' + (/^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '現在連不到電腦' : ((e && e.message) || ''));
            if (window.AUI && window.AUI.toast) window.AUI.toast(why); else alert(why);
        }
    }
    async function _askSay(bar) {
        const ask = '回' + (bar.dataset.askWho || '那個視窗') + '一句';
        const text = window.AUI && window.AUI.prompt ? await window.AUI.prompt(ask, '') : window.prompt(ask, '');
        if (text && String(text).trim()) _askReply(bar, String(text).trim());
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
    // 對大家說：電腦那邊各送一句給每一位（各人的對話是分開的），紀錄裡就有兩三則一樣的 → 畫面收成一則「對大家」。
    //   _msgs 照舊留原樣（認得哪些看過、拿到哪裡都靠它），只在畫的時候收。
    const SAME_MS = 8000;
    function _sameSay(a, b) {
        return a.who === 'rae' && b.who === 'rae' && !a.kind && !b.kind && a.to !== b.to && WHO[b.to] && b.to !== 'muse' && a.to !== 'muse'
            && a.text === b.text && Math.abs(a.at - b.at) <= SAME_MS && String(a.imgs || '') === String(b.imgs || '');
    }
    function _joinAll(list, box, before) {
        const out = [];
        list.forEach(m => {
            const i = m.who === 'rae' ? out.findIndex(x => _sameSay(x, m)) : -1;
            if (i >= 0) { out[i] = Object.assign({}, out[i], { to: 'all' }); return; }
            // 另外幾份晚一步才拿到：前一次已經畫了一則，改那一則的「對誰」，不再多畫
            const old = m.who === 'rae' && before ? before.filter(x => _sameSay(x, m)).map(x => box.querySelector('.wkg-msg[data-id="' + x.id + '"]')).find(Boolean) : null;
            if (old) { const t = old.querySelector('.wkg-hdr-to'); if (t) t.textContent = '對' + WHO.all.name; return; }
            out.push(m);
        });
        return out;
    }
    function _paintStream(fresh) {
        const box = _q('.wkg-stream');
        if (!box) return;
        const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        if (!fresh) {
            let h = '', day = '';
            _joinAll(_msgs).forEach(m => { const k = _dayKey(m.at); if (k !== day) { day = k; h += '<div class="wkg-day"><span>' + _dayText(m.at) + '</span></div>'; } h += _msgHtml(m); });
            box.innerHTML = h || _note('還沒有人說話');
            box.dataset.day = day;
            _linkRefs(box);
            box.scrollTop = box.scrollHeight;
            _fillImgs(box, true);
        } else {
            let h = '', day = box.dataset.day || '';
            _joinAll(fresh, box, _msgs.filter(m => !fresh.includes(m))).forEach(m => { const k = _dayKey(m.at); if (k !== day) { day = k; h += '<div class="wkg-day"><span>' + _dayText(m.at) + '</span></div>'; } h += _msgHtml(m); });
            box.dataset.day = day;
            const empty = box.querySelector('.wkg-note');
            if (empty) empty.remove();
            const wait = box.querySelector('.wkg-waiting');
            if (wait) wait.insertAdjacentHTML('beforebegin', h); else box.insertAdjacentHTML('beforeend', h);
            _linkRefs(box);
            if (nearBottom) box.scrollTop = box.scrollHeight;
            _fillImgs(box, nearBottom);
        }
        _paintWaiting();
    }
    function _seek() { return (window.AureliaSeek && typeof window.AureliaSeek.html === 'function') ? window.AureliaSeek.html('tiny') : '<span class="wkg-dots"><i></i><i></i><i></i></span>'; }
    function _paintWaiting() {
        const box = _q('.wkg-stream');
        if (!box) return;
        const old = box.querySelector('.wkg-waiting');
        if (!_waitFor) { if (old) old.remove(); return; }
        if (old && old.dataset.who !== _waitFor.who) old.remove();
        else if (old) { _paintPlan(box); return; }
        const seek = _seek();
        box.insertAdjacentHTML('beforeend', '<div class="cg-bubble-wrap cg-from-' + WHO[_waitFor.who].css + ' wkg-msg wkg-waiting" data-who="' + _waitFor.who + '">'
            + '<div class="cg-bubble-hdr cg-hdr-' + WHO[_waitFor.who].css + ' wkg-hdr">' + _face(_waitFor.who) + '<span class="cg-hdr-name">' + WHO[_waitFor.who].name + '</span></div>'
            + '<div class="cg-bubble cg-from-' + WHO[_waitFor.who].css + ' wkg-wait-bubble">' + seek + '<div class="wkg-plan" hidden></div></div></div>');
        box.scrollTop = box.scrollHeight;
        _paintPlan(box);
    }
    // 等的那顆泡泡底下：丹＝這一輪的步驟清單（做完的收成一行）；阿洛、Nova＝剛做的那一步
    const PLAN_ICON = { completed: 'fa-circle-check', in_progress: 'fa-circle-half-stroke', pending: 'fa-circle' };
    function _planHtml() {
        if (!_waitFor) return '';
        if (_waitFor.who !== 'dan') {
            const d = _doing.filter(x => x.who === _waitFor.who && x.text && x.last >= _waitFor.at - 5000).sort((a, b) => b.last - a.last)[0];
            return d ? '<div class="wkg-plan-say">' + _esc(d.text) + '</div>' : '';
        }
        if (!_plan) return '';
        const steps = _plan.steps || [];
        let h = '<div class="wkg-plan-say">' + (!_plan.got ? '排著，丹還在做上一件事' : (steps.length ? '丹在做' : '丹收到了')) + '</div>';
        const fold = steps.length > 6, done = steps.filter(x => x.s === 'completed').length;
        let rest = steps;
        if (fold) {
            if (done) h += '<div class="wkg-plan-row is-completed"><i class="fa-solid fa-circle-check"></i><span>做完 ' + done + ' 步</span></div>';
            rest = steps.filter(x => x.s !== 'completed');
        }
        rest.slice(0, 5).forEach(x => { h += '<div class="wkg-plan-row is-' + (PLAN_ICON[x.s] ? x.s : 'pending') + '"><i class="' + (x.s === 'pending' ? 'fa-regular' : 'fa-solid') + ' ' + (PLAN_ICON[x.s] || PLAN_ICON.pending) + '"></i><span>' + _esc(x.t) + '</span></div>'; });
        if (rest.length > 5) h += '<div class="wkg-plan-row is-more"><span>還有 ' + (rest.length - 5) + ' 步</span></div>';
        if (_plan.quiet >= 180) h += '<div class="wkg-plan-quiet">' + Math.round(_plan.quiet / 60) + ' 分鐘沒有新動作</div>';
        return h;
    }
    function _paintPlan(box) {
        const el = box.querySelector('.wkg-waiting .wkg-plan');
        if (!el) return;
        const h = _planHtml();
        if (el.dataset.sig === h) return;
        const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        el.dataset.sig = h;
        el.innerHTML = h;
        el.hidden = !h;
        el.parentNode.classList.toggle('has-plan', !!h);
        if (nearBottom) box.scrollTop = box.scrollHeight;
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
            _plan = d.plan || null; _doing = d.doing || [];
            // 電腦說她寫給丹的那句還沒被回：等的泡泡留著（重開這頁、等超過二十分鐘也一樣），除非她後來在等別人
            if (_plan && (!_waitFor || (_waitFor.who === 'dan' && _waitFor.at < _plan.asked))) _waitFor = { who: 'dan', at: _plan.asked };
            _tks = {}; (d.tickets || []).forEach(t => { _tks[t.id] = t; });
            _paintPin(d); _paintCounts(d); _paintOut(d.out);
            _asks = {}; (d.asks || []).forEach(id => { _asks[id] = 1; });
            if (first) _paintStream(null); else if (fresh.length) _paintStream(fresh); else _paintWaiting();
            _paintAsks(d.asks);
            _paintTickets(d.tickets); _tkRepaintList();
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
        if ((!text && !_picks.length) || !btn || btn.disabled) return;
        const mail = _to === 'muse';
        if (mail && _picks.length) { _toast('寫信給 MUSE 先只能寄字，圖先拿掉'); return; }
        if (mail && !text) return;
        if (mail) {
            const ask = '把這封寄給 MUSE 嗎？寄出去就收不回來。\n\n' + (text.length > 300 ? text.slice(0, 300) + '…' : text);
            const yes = window.AUI && window.AUI.confirm ? await window.AUI.confirm(ask) : window.confirm(ask);
            if (!yes) return;
        }
        btn.disabled = true;
        try {
            const body = { to: _to, text: text };
            if (_picks.length) body.images = _picks.map(p => p.url);
            const r = await _post(body);
            if (r && r.error) throw new Error(r.error);
            box.value = ''; _grow(box);
            _picks = []; _paintPicks();
            if (mail) _toast('寄出了，MUSE 回信會出現在這裡');   // 信不會馬上回：不掛「等他回」
            else _waitFor = { who: (r.sent && r.sent[0]) || (_to === 'all' ? 'aluo' : _to), at: Date.now() - 2000 };
            if (r.skipped && r.skipped.length && window.AUI && window.AUI.toast) window.AUI.toast(r.skipped.map(w => WHO[w].name).join('、') + '到上限了，這句沒送給他');
            await _pull(false);
            _tick();
        } catch (e) {
            const why = /^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '沒送出去：現在連不到電腦' : '沒送出去：' + ((e && e.message) || '');
            if (window.AUI && window.AUI.toast) window.AUI.toast(why); else alert(why);
        } finally { btn.disabled = false; }
    }
    // 打到一半的字留著：關掉這頁、重整、連不到電腦，回來都還在；送出去才清
    const DRAFT_KEY = 'ccr_wkg_draft';
    function _draft(v) {
        try { if (v == null) return localStorage.getItem(DRAFT_KEY) || ''; if (v.trim()) localStorage.setItem(DRAFT_KEY, v); else localStorage.removeItem(DRAFT_KEY); } catch (_) {}
        return '';
    }
    function _grow(box) { _draft(box.value); box.style.height = 'auto'; box.style.height = Math.min(120, box.scrollHeight + box.offsetHeight - box.clientHeight) + 'px'; }   // 加上框的粗細，不然少兩三 px 會冒捲軸

    // ── 貼圖：貼上或選檔 → 太大的先縮 → 排在輸入框上面那一排，跟這句一起送；電腦存成檔，收的人照路徑打開 ──
    function _toast(t) { if (window.AUI && window.AUI.toast) window.AUI.toast(t); }
    function _readUrl(blob) {
        return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(new Error('read')); fr.readAsDataURL(blob); });
    }
    async function _shrink(file) {
        const keep = /^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= PICK_KEEP;
        const src = URL.createObjectURL(file);
        try {
            const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('img')); i.src = src; });
            const side = Math.max(img.naturalWidth, img.naturalHeight);
            if (!side) throw new Error('img');
            if (keep && side <= PICK_SIDE * 1.5) return await _readUrl(file);
            const k = Math.min(1, PICK_SIDE / side), cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
            const g = cv.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);   // 存成 JPEG：透明的地方補白，不然變黑
            g.drawImage(img, 0, 0, cv.width, cv.height);
            const url = cv.toDataURL('image/jpeg', 0.88);
            cv.width = cv.height = 0;
            return url;
        } finally { URL.revokeObjectURL(src); }
    }
    let _picking = false;
    async function _addPicks(files) {
        const list = Array.from(files || []).filter(f => f && /^image\//.test(f.type || ''));
        if (!list.length || _picking) return;
        _picking = true;
        const root = _root;
        try {
            let over = false, bad = 0;
            for (const f of list) {
                if (_picks.length >= PICK_MAX) { over = true; break; }
                try { const url = await _shrink(f); if (root !== _root) return; _picks.push({ url: url }); _paintPicks(); }
                catch (_) { bad++; }
            }
            if (over) _toast('一次最多 ' + PICK_MAX + ' 張圖');
            else if (bad) _toast('有 ' + bad + ' 張圖讀不出來');
        } finally { _picking = false; }
    }
    function _paintPicks() {
        const row = _q('.wkg-picks');
        if (!row) return;
        row.hidden = !_picks.length;
        row.innerHTML = _picks.map((p, i) => '<span class="wkg-pick"><img src="' + _esc(p.url) + '" alt="">'
            + '<button type="button" class="wkg-pick-x" data-pick-x="' + i + '" title="拿掉" aria-label="拿掉這張"><i class="fa-solid fa-xmark"></i></button></span>').join('');
        const box = _q('.wkg-stream');
        if (box && _picks.length) box.scrollTop = box.scrollHeight;
    }
    // 動態裡她貼過的圖：要帶通行碼才拿得到，抓成 blob 再放；同一張只抓一次
    function _upUrl(name) {
        if (_upUrls[name]) return _upUrls[name];
        const b = _bridge(), seq = _upSeq;
        if (!b) return Promise.reject(new Error('nobridge'));
        const p = _fetchEither(b.base + '/v1/work?part=upfile&f=' + encodeURIComponent(name), { headers: { Authorization: 'Bearer ' + b.key } })
            .then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.blob(); })
            .then(blob => { const url = URL.createObjectURL(blob); if (seq !== _upSeq) { URL.revokeObjectURL(url); throw new Error('gone'); } return url; });
        _upUrls[name] = p;
        p.catch(() => { if (_upUrls[name] === p) delete _upUrls[name]; });
        return p;
    }
    function _upDrop() {
        _upSeq++;
        Object.keys(_upUrls).forEach(k => { Promise.resolve(_upUrls[k]).then(u => { try { URL.revokeObjectURL(u); } catch (_) {} }, () => {}); });
        _upUrls = {};
    }
    function _fillImgs(box, stick) {
        box.querySelectorAll('.wkg-img:not([data-on])').forEach(btn => {
            btn.dataset.on = '1';
            _upUrl(btn.dataset.img).then(url => {
                if (!btn.isConnected) return;
                const img = document.createElement('img');
                img.alt = '';
                img.onload = () => { if (stick && box.isConnected) box.scrollTop = box.scrollHeight; };
                img.src = url;
                btn.appendChild(img);
            }, () => { if (btn.isConnected) { btn.classList.add('is-gone'); btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-image"></i><span>圖拿不到</span>'; } });
        });
    }
    function _openImg(name) {
        _upUrl(name).then(url => { if (_root) _openLayer('圖', '<div class="wkg-imgbig"><img src="' + _esc(url) + '" alt=""></div>'); }, () => _toast('這張圖拿不到'));
    }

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
        if (_board || _showTimer) { _showStop(); _board = null; _showAt = -1; }
        if (_talk) _talk.closed();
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

    // ── 展示：電腦上登記的資料夾（協作 AI 交的圖、連續格的動態圖）鋪開批量看，一張張按可以／要改 ──────────
    //   第一層＝有哪幾塊；點進去第二層＝這一塊鋪開（格子自己捲）；再點一張＝放大那一張＋兩顆鈕。
    //   圖要帶通行碼才拿得到，所以抓成 blob 再畫；會動的畫在 canvas 上，全部共用一個計時器，離開這層就停、圖放掉。
    function _showSub(x) { return (x.by && WHO[x.by] ? WHO[x.by].name + '・' : '') + x.n + ' 個' + (x.ok ? '・可以 ' + x.ok : '') + (x.fix ? '・要改 ' + x.fix : ''); }
    function _paintShows() {
        const pane = _q('[data-pane="show"]');
        if (!pane) return;
        if (!_shows) { pane.innerHTML = '<div class="wkg-list">' + _listGhost() + '</div>'; return; }
        pane.innerHTML = '<div class="wkg-list">' + (_shows.length ? _shows.map(x =>
            '<button type="button" class="wkg-card" data-show="' + _esc(x.id) + '">'
            + '<span class="wkg-card-main"><span class="wkg-card-title">' + _esc(x.title) + '</span><span class="wkg-card-sub">' + _esc(_showSub(x)) + '</span>'
            + '<progress class="wkg-meter" max="' + (x.n || 1) + '" value="' + (x.ok + x.fix) + '"></progress></span>'
            + '<i class="fa-solid fa-chevron-right"></i></button>').join('') : _note('現在沒有要看的東西')) + '</div>';
    }
    async function _loadShows() {
        _paintShows();
        try { const d = await _get('part=shows'); _shows = d.shows || []; _paintShows(); }
        catch (e) { const l = _q('[data-pane="show"] .wkg-list'); if (l) l.innerHTML = _note(/old/.test(String(e && e.message)) ? '電腦上的橋還是舊版，重開橋之後這頁才有東西' : _whyText(e)); }
    }
    function _showStop() {
        clearInterval(_showTimer); _showTimer = 0; _showSeq++;
        Object.keys(_showUrls).forEach(k => { try { URL.revokeObjectURL(_showUrls[k]); } catch (_) {} });
        _showUrls = {}; _showImgs = {};
    }
    async function _showImg(file) {
        if (_showImgs[file]) return _showImgs[file];
        const b = _bridge(), seq = _showSeq;
        if (!b || !_board) throw new Error('nobridge');
        const r = await _fetchEither(b.base + '/v1/work?part=showfile&id=' + encodeURIComponent(_board.id) + '&f=' + encodeURIComponent(file), { headers: { Authorization: 'Bearer ' + b.key } });
        if (!r.ok) throw new Error('http ' + r.status);
        const url = URL.createObjectURL(await r.blob());
        if (seq !== _showSeq) { URL.revokeObjectURL(url); throw new Error('gone'); }
        _showUrls[file] = url;
        const img = new Image();
        _showImgs[file] = new Promise((res, rej) => { img.onload = () => res(img); img.onerror = () => rej(new Error('img')); });
        img.src = url;
        return _showImgs[file];
    }
    function _markIcon(it) {
        const m = it.mark;
        if (!m) return '';
        if (m.stale) return '<span class="wkg-shw-mark is-stale" title="換過新的"><i class="fa-solid fa-rotate"></i></span>';
        return '<span class="wkg-shw-mark is-' + m.state + '"><i class="fa-solid ' + (m.state === 'ok' ? 'fa-check' : 'fa-pen') + '"></i></span>';
    }
    function _stageHtml(it, big) {
        const st = big ? (it.big || it.strip) : (it.strip || it.big);
        if (st) return '<canvas class="wkg-shw-cv" width="' + st.w + '" height="' + st.h + '" data-file="' + _esc(st.file) + '" data-n="' + st.n + '" data-cols="' + st.cols + '" data-fps="' + st.fps + '"></canvas>';
        return '<img class="wkg-shw-img" alt="" data-file="' + _esc(it.file) + '">';
    }
    function _showGridHtml() {
        return (_board.note ? '<div class="wkg-now">' + _esc(_board.note) + '</div>' : '')
            + '<div class="wkg-shw-grid">' + _board.items.map((it, i) =>
                '<button type="button" class="wkg-shw-cell" data-shw="' + i + '">' + _stageHtml(it, false) + _markIcon(it)
                + '<span class="wkg-shw-name">' + _esc(it.name) + '</span></button>').join('') + '</div>';
    }
    function _showGridFoot() {
        const left = _board.n - _board.ok - _board.fix;
        return '<span class="wkg-td-state">可以 ' + _board.ok + '・要改 ' + _board.fix + (left ? '・還沒看 ' + left : '') + '</span>'
            + '<button type="button" class="wkg-td-btn is-main" data-shw-tell' + (_board.ok + _board.fix ? '' : ' disabled') + '><i class="fa-solid fa-paper-plane"></i>告訴丹</button>';
    }
    function _showOneHtml(it) {
        const m = it.mark && !it.mark.stale ? it.mark : null;
        return '<div class="wkg-shw-one"><div class="wkg-shw-stage">' + _stageHtml(it, true) + '</div>'
            + '<div class="wkg-shw-nav"><button type="button" class="wkg-td-btn" data-shw-go="-1" aria-label="上一個"><i class="fa-solid fa-chevron-left"></i></button>'
            + '<span class="wkg-shw-pos">' + (_showAt + 1) + '／' + _board.items.length + (it.mark && it.mark.stale ? '・換過新的，再看一次' : '') + '</span>'
            + '<button type="button" class="wkg-td-btn" data-shw-go="1" aria-label="下一個"><i class="fa-solid fa-chevron-right"></i></button></div>'
            + '<textarea class="wkg-shw-say" rows="2" maxlength="300" placeholder="要改哪裡（可以不寫）">' + _esc(m && m.say || '') + '</textarea></div>';
    }
    function _showOneFoot(it) {
        const st = it.mark && !it.mark.stale ? it.mark.state : '';
        return '<button type="button" class="wkg-td-btn wkg-shw-btn' + (st === 'fix' ? ' is-on' : '') + '" data-shw-mark="fix"><i class="fa-solid fa-pen"></i>要改</button>'
            + '<button type="button" class="wkg-td-btn wkg-shw-btn is-main' + (st === 'ok' ? ' is-ready' : '') + '" data-shw-mark="ok"><i class="fa-solid fa-check"></i>可以</button>';
    }
    // 畫面上看得到的那幾格才抓圖、才動；一個計時器照各自的速度換格
    function _showRun() {
        clearInterval(_showTimer);
        const body = _q('.wkg-layer-body');
        if (!body) return;
        const t0 = Date.now(), seq = _showSeq;
        body.querySelectorAll('.wkg-shw-img').forEach(el => { _showImg(el.dataset.file).then(() => { if (seq === _showSeq) el.src = _showUrls[el.dataset.file]; }).catch(() => el.classList.add('is-bad')); });
        const cvs = [...body.querySelectorAll('.wkg-shw-cv')];
        if (!cvs.length) return;
        const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const draw = () => {
            if (seq !== _showSeq || !body.isConnected || _q('.wkg-layer').hidden) { clearInterval(_showTimer); return; }
            if (document.hidden) return;
            const box = body.getBoundingClientRect();
            cvs.forEach(cv => {
                const r = cv.getBoundingClientRect();
                if (r.bottom < box.top - 40 || r.top > box.bottom + 40) return;
                const file = cv.dataset.file;
                if (!cv._img) {
                    if (!cv._ask) { cv._ask = true; _showImg(file).then(img => { cv._img = img; }).catch(() => cv.classList.add('is-bad')); }
                    return;
                }
                const n = +cv.dataset.n, cols = +cv.dataset.cols;
                const f = still ? 0 : Math.floor((Date.now() - t0) / 1000 * (+cv.dataset.fps || 8)) % n;
                if (cv._f === f) return;
                cv._f = f;
                const g = cv.getContext('2d');
                g.clearRect(0, 0, cv.width, cv.height);
                g.drawImage(cv._img, (f % cols) * cv.width, Math.floor(f / cols) * cv.height, cv.width, cv.height, 0, 0, cv.width, cv.height);
            });
        };
        draw();
        _showTimer = setInterval(draw, 100);
    }
    function _showPaint() {
        const body = _q('.wkg-layer-body');
        if (!body || !_board) return;
        const CW = window.ChatWindow;
        if (_showAt < 0) {
            const top = body._gridTop || 0;
            body.innerHTML = _showGridHtml(); _layerFoot(_showGridFoot());
            body.scrollTop = top;
            if (CW && CW.setSubPanelHead) CW.setSubPanelHead(_board.title, _closeLayer);
        } else {
            const it = _board.items[_showAt];
            body.innerHTML = _showOneHtml(it); _layerFoot(_showOneFoot(it));
            body.scrollTop = 0;
            if (CW && CW.setSubPanelHead) CW.setSubPanelHead(it.name, () => { _showAt = -1; _showPaint(); });
        }
        _showRun();
    }
    async function _openShow(id) {
        const light = (_shows || []).find(x => x.id === id);
        _showStop(); _board = null; _showAt = -1;
        _openLayer(light ? light.title : '展示', '<div class="wkg-shw-grid">' + _listGhost() + '</div>');
        try {
            const d = await _get('part=show&id=' + encodeURIComponent(id));
            if (d.error || !d.show) throw new Error(d.error || 'old');
            if (_q('.wkg-layer').hidden) return;
            _board = d.show;
            const body = _q('.wkg-layer-body'); if (body) body._gridTop = 0;
            _showPaint();
        } catch (e) { const body = _q('.wkg-layer-body'); if (body) body.innerHTML = _note(_whyText(e)); }
    }
    function _showPick(i) {
        const body = _q('.wkg-layer-body');
        if (body && _showAt < 0) body._gridTop = body.scrollTop;
        _showAt = i; _showPaint();
    }
    async function _showMark(state) {
        if (_busy || !_board || _showAt < 0) return;
        const it = _board.items[_showAt], box = _q('.wkg-shw-say');
        const cur = it.mark && !it.mark.stale ? it.mark.state : '';
        const say = box ? box.value.trim() : '';
        const want = cur === state && (state === 'ok' || say === (it.mark.say || '')) ? '' : state;   // 再按一次同一顆＝收回
        _busy = true;
        try {
            const r = await _post({ show: _board.id, item: it.id, state: want, say: want === 'fix' ? say : '' });
            if (r && r.error) throw new Error(r.error);
            const at = _showAt, top = (_q('.wkg-layer-body') || {})._gridTop || 0;
            _board = r.show;
            const light = (_shows || []).find(x => x.id === _board.id);
            if (light) { light.ok = _board.ok; light.fix = _board.fix; light.n = _board.n; _paintShows(); }
            // 按了可以就往下一個沒看過的走；都看完了回格子
            let next = at;
            if (want === 'ok') { next = -1; for (let k = 1; k <= _board.items.length; k++) { const j = (at + k) % _board.items.length, m = _board.items[j].mark; if (!m || m.stale) { next = j; break; } } }
            _showAt = Math.min(next, _board.items.length - 1);
            const body = _q('.wkg-layer-body'); if (body) body._gridTop = top;
            _showPaint();
        } catch (e) {
            const why = /^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '沒記到：現在連不到電腦' : '沒記到：' + ((e && e.message) || '');
            if (window.AUI && window.AUI.toast) window.AUI.toast(why); else alert(why);
        } finally { _busy = false; }
    }
    function _showTellText() {
        const fix = _board.items.filter(it => it.mark && !it.mark.stale && it.mark.state === 'fix');
        const left = _board.n - _board.ok - _board.fix;
        return '「' + _board.title + '」我看過了：可以 ' + _board.ok + ' 個、要改 ' + _board.fix + ' 個' + (left ? '、還沒看 ' + left + ' 個' : '') + '。'
            + (fix.length ? '\n要改的：\n' + fix.map(it => '- ' + it.name + (it.mark.say ? '：' + it.mark.say : '')).join('\n') : '');
    }
    async function _showTell(btn) {
        if (!_board || btn.disabled) return;
        btn.disabled = true;
        try {
            const r = await _post({ to: 'dan', text: _showTellText() });
            if (r && r.error) throw new Error(r.error);
            _waitFor = { who: 'dan', at: Date.now() - 2000 };
            _closeLayer(); _show('chat');
        } catch (e) {
            btn.disabled = false;
            const why = '沒送出去：' + (/^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '現在連不到電腦' : ((e && e.message) || ''));
            if (window.AUI && window.AUI.toast) window.AUI.toast(why); else alert(why);
        }
    }

    // ── 額度：一人一張，現在用哪顆、這個時段和這週用掉幾成、最近一天緩存命中幾成 ──────────
    function _resetText(sec, now) {
        const left = sec - now;
        if (!sec || left <= 0) return '';
        if (left < 3600) return Math.max(1, Math.round(left / 60)) + ' 分後重算';
        if (left < 86400) return Math.round(left / 3600) + ' 小時後重算';
        return Math.round(left / 86400) + ' 天後重算';
    }
    function _quotaBar(label, val, cls, tail) {
        return '<div class="wkg-q-row"><span class="wkg-q-k">' + label + '</span><progress class="wkg-meter ' + cls + '" max="100" value="' + val + '"></progress>'
            + '<span class="wkg-q-v">' + val + '%</span>' + (tail ? '<span class="wkg-q-tail">' + _esc(tail) + '</span>' : '') + '</div>';
    }
    function _paintQuota() {
        const pane = _q('[data-pane="quota"]');
        if (!pane) return;
        const top = '<div class="wkg-q-top"><span class="wkg-q-when">' + (_quotaBusy ? '更新中' : (_quotaAt ? _clock(_quotaAt) + ' 更新' : '')) + '</span>'
            + '<button type="button" class="wkg-td-btn wkg-q-fresh' + (_quotaBusy ? ' is-busy' : '') + '" data-q-fresh' + (_quotaBusy ? ' disabled' : '') + '><i class="fa-solid fa-rotate"></i>更新</button></div>';
        if (!_quota) { pane.innerHTML = '<div class="wkg-list">' + _listGhost() + '</div>'; return; }
        const now = _quota.now || Math.round(Date.now() / 1000);
        pane.innerHTML = top + '<div class="wkg-list">' + (_quota.rows || []).map(r => {
            const w = WHO[r.who] || { name: r.who, css: 'claude' };
            const state = r.state === '到上限' ? '到上限' + (r.until ? '・' + _clock(r.until * 1000) + ' 恢復' : '') : r.state;
            const old = r.at && now - r.at > 1800 ? _ago(r.at * 1000, now * 1000) : '';
            const bars = (r.bars || []).map(b => _quotaBar(b.k + '已用', b.used, b.used >= 85 ? 'is-hot' : '', _resetText(b.reset, now))).join('');
            const cache = r.cache == null ? '' : _quotaBar('緩存命中', Math.round(r.cache), 'is-cache' + (r.cache < 85 ? ' is-hot' : ''), '最近一天');
            return '<div class="wkg-card wkg-q wkg-who-' + _esc(r.who) + '">'
                + '<div class="wkg-q-head">' + _face(r.who) + '<span class="wkg-q-name cg-hdr-' + w.css + '">' + _esc(w.name) + '</span>'
                + (r.model ? '<span class="wkg-q-model">' + _esc(r.model) + '</span>' : '')
                + (state ? '<span class="wkg-tag' + (r.state === '到上限' ? ' wkg-tag-hot' : '') + '">' + _esc(state) + '</span>' : '') + '</div>'
                + (bars || cache ? bars + cache : '<div class="wkg-q-none">這邊的額度讀不到</div>')
                + (old ? '<div class="wkg-q-none">最後一次用是 ' + _esc(old) + '</div>' : '')
                + _passHtml(r) + '</div>';
        }).join('') + '</div>';
    }
    // 到上限、或有一格用到 85% 以上的那位：底下放「交給某某」，按了送一段固定的交代給接手的人
    function _passHtml(r) {
        if (!SAY_TO.includes(r.who)) return '';
        const hot = r.state === '到上限' || (r.bars || []).some(b => b.used >= 85);
        if (!hot) return '';
        const off = {};
        ((_quota && _quota.rows) || []).forEach(x => { if (x.state === '到上限') off[x.who] = 1; });
        const to = SAY_TO.filter(w => w !== r.who && !off[w]);
        if (!to.length) return '<div class="wkg-q-none">其他人也到上限了，等最早恢復的那位</div>';
        return '<div class="wkg-q-pass">' + to.map(w => '<button type="button" class="wkg-td-btn" data-pass-from="' + r.who + '" data-pass-to="' + w + '"><i class="fa-solid fa-right-left"></i>交給' + WHO[w].name + '</button>').join('') + '</div>';
    }
    async function _pass(btn) {
        const from = btn.dataset.passFrom, to = btn.dataset.passTo;
        const ask = '要請' + WHO[to].name + '先接' + WHO[from].name + '手上的事嗎？會送一段交代給' + WHO[to].name + '。';
        const yes = window.AUI && window.AUI.confirm ? await window.AUI.confirm(ask) : window.confirm(ask);
        if (!yes || btn.disabled) return;
        btn.disabled = true;
        try {
            const r = await _post({ handoff: from, to: to });
            if (r && r.error) throw new Error(r.error);
            _waitFor = { who: to, at: Date.now() - 2000 };
            _show('chat'); _tick();
        } catch (e) {
            btn.disabled = false;
            const why = '沒送出去：' + (/^http|nobridge|Failed|Load/.test(String(e && e.message)) ? '現在連不到電腦' : ((e && e.message) || ''));
            if (window.AUI && window.AUI.toast) window.AUI.toast(why); else alert(why);
        }
    }
    // fresh＝她按「更新」：請電腦那邊現在重算一次（緩存重算、Nova 的額度重問），不拿兩分鐘內算好的
    async function _loadQuota(fresh) {
        if (_quotaBusy) return;
        _quotaBusy = true;
        _paintQuota();
        let why = '';
        try { const d = await _get('part=quota' + (fresh ? '&fresh=1' : '')); if (d.error) throw new Error('old'); _quota = d; _quotaAt = Date.now(); }
        catch (e) { why = /old/.test(String(e && e.message)) ? '電腦上的橋還是舊版，重開橋之後這頁才有東西' : _whyText(e); }
        _quotaBusy = false;
        if (!_root) return;
        _paintQuota();
        if (!why) return;
        const l = _q('[data-pane="quota"] .wkg-list');
        if (!_quota) { if (l) l.innerHTML = _note(why); }
        else if (window.AUI && window.AUI.toast) window.AUI.toast('沒更新到：' + why);
    }

    // 「討論」頁借用的東西：連橋、泡泡的畫法、第二層
    function _talkCtx() {
        return {
            get: _get, post: _post, esc: _esc, rich: _rich, face: _face, clock: _clock, dayText: _dayText, ago: _ago, toast: _toast, whyText: _whyText, WHO: WHO,
            note: _note, listGhost: _listGhost, seek: _seek, linkRefs: _linkRefs, openLayer: _openLayer, q: _q,
            tab: () => _tab, alive: () => !!(_root && _root.isConnected), layerOn: () => { const l = _q('.wkg-layer'); return !!l && !l.hidden; },
        };
    }

    // ── 換分頁、綁事件 ───────────────────────────────────
    function _show(tab) {
        _tab = tab;
        _root.querySelectorAll('.wkg-tab').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
        _root.querySelectorAll('.wkg-pane').forEach(p => { p.hidden = p.dataset.pane !== tab; });
        if (tab === 'talk') { if (_talk) _talk.load(); }
        else if (tab === 'todo') _loadTodo();
        else if (tab === 'map') _loadMap();
        else if (tab === 'show') _loadShows();
        else if (tab === 'quota') _loadQuota();
        else { const box = _q('.wkg-stream'); if (box) box.scrollTop = box.scrollHeight; _pull(false); }
    }
    function _bind() {
        _root.addEventListener('click', (e) => {
            const tab = e.target.closest('.wkg-tab');
            if (tab) { _show(tab.dataset.tab); return; }
            if (_talk && _talk.click(e.target)) return;
            const more = e.target.closest('[data-more]');
            if (more) { _openFull(more.dataset.more); return; }
            const to = e.target.closest('.wkg-to-btn');
            if (to) {
                _to = to.dataset.to;
                _root.querySelectorAll('.wkg-to-btn').forEach(b => { const on = b === to; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
                const box = _q('.wkg-input'); if (box) box.placeholder = _sayHint();
                return;
            }
            if (e.target.closest('.wkg-send')) { _send(); return; }
            if (e.target.closest('.wkg-pic')) { const f = _q('.wkg-file'); if (f) f.click(); return; }
            const px = e.target.closest('[data-pick-x]');
            if (px) { _picks.splice(+px.dataset.pickX, 1); _paintPicks(); return; }
            const im = e.target.closest('.wkg-img');
            if (im) { if (!im.disabled) _openImg(im.dataset.img); return; }
            const chip = e.target.closest('.wkg-chip');
            if (chip) { if (chip.dataset.proj) _todoProj = chip.dataset.proj; else _todoWho = chip.dataset.who; _paintTodo(); return; }
            const tb = e.target.closest('[data-tk-back]');
            if (tb) { _tkBack(tb.dataset.tkBack); return; }
            if (e.target.closest('[data-tk-list]')) { _openTickets(); return; }
            const tg = e.target.closest('[data-tk-go]');
            if (tg) { _tkGo(tg.dataset.tkGo); return; }
            const td = e.target.closest('[data-todo]');
            if (td) { _openTodo(td.dataset.todo); return; }
            const ref = e.target.closest('.wkg-ref');
            if (ref) { _openTodo(ref.dataset.ref); return; }
            const st = e.target.closest('.wkg-step');
            if (st) { _todoTick(st.dataset.step, !st.classList.contains('is-done')); return; }
            const whole = e.target.closest('[data-td-done]');
            if (whole) { _todoTick(null, whole.dataset.tdDone === '1'); return; }
            const ln = e.target.closest('[data-line]');
            if (ln) { _openLine(ln.dataset.line); return; }
            const sh = e.target.closest('[data-show]');
            if (sh) { _openShow(sh.dataset.show); return; }
            const cell = e.target.closest('[data-shw]');
            if (cell) { _showPick(+cell.dataset.shw); return; }
            const go = e.target.closest('[data-shw-go]');
            if (go && _board) { _showAt = (_showAt + (+go.dataset.shwGo) + _board.items.length) % _board.items.length; _showPaint(); return; }
            const mk = e.target.closest('[data-shw-mark]');
            if (mk) { _showMark(mk.dataset.shwMark); return; }
            const tell = e.target.closest('[data-shw-tell]');
            if (tell) { _showTell(tell); return; }
            const qf = e.target.closest('[data-q-fresh]');
            if (qf) { _loadQuota(true); return; }
            const ay = e.target.closest('[data-ask-yes]');
            if (ay) { _askReply(ay.closest('.wkg-ask-act'), ''); return; }
            const as = e.target.closest('[data-ask-say]');
            if (as) { _askSay(as.closest('.wkg-ask-act')); return; }
            const pass = e.target.closest('[data-pass-to]');
            if (pass) _pass(pass);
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
            // 貼上的東西裡有圖就收成附圖（字照舊貼進輸入框）
            box.addEventListener('paste', (e) => {
                const fs = Array.from((e.clipboardData && e.clipboardData.files) || []).filter(f => /^image\//.test(f.type || ''));
                if (!fs.length) return;
                e.preventDefault(); _addPicks(fs);
            });
        }
        const file = _q('.wkg-file');
        if (file) file.addEventListener('change', () => { const fs = Array.from(file.files || []); file.value = ''; _addPicks(fs); });
    }

    window.WorkGroup = {
        launch: function (container) {
            clearTimeout(_timer);
            container.innerHTML = _shell();
            _root = container.querySelector('.wkg-root');
            _tab = 'chat'; _msgs = []; _last = 0; _waitFor = null; _plan = null; _doing = []; _todo = null; _todoOpen = null; _map = null; _busy = false;
            _showStop(); _shows = null; _board = null; _showAt = -1; _quota = null; _quotaAt = 0; _quotaBusy = false; _asks = {}; _out = {};
            _picks = []; _upDrop();
            if (_talk) _talk.stop();
            _talk = window.WorkTalk ? window.WorkTalk.create(_talkCtx()) : null;
            _bind();
            const box = _q('.wkg-input'), kept = _draft();
            if (box && kept) { box.value = kept; _grow(box); }
            _pull(true).then(_tick);
        },
        // 測試用：現在畫面上有幾則、在等誰；不等計時器馬上拉一次
        _pull: function () { return _pull(false); },
        _peek: function () { return { n: _msgs.length, tab: _tab, wait: _waitFor && _waitFor.who, to: _to, picks: _picks.length }; },
    };
})();
