/**
 * ========================
 * Claude Terminal (v0.2 - multi-conv)
 * 「Claude 的房間」獨立對話接口
 * ========================
 * 職責：
 * 1. 走 cc-bridge / OpenAI 兼容 API / Anthropic 直連（跟主/副模型隔離、不污染 preset）
 * 2. 多會話系統（兩 tab：訂閱 Max / Anthropic API），每 conv 自己的訊息 + sid
 *    - 索引：localStorage（claude_max_convs, claude_api_convs, claude_*_active, claude_active_tab）
 *    - 訊息：IndexedDB studio_chats，key = `claude_conv_<id>`
 * 3. 自動把舊版 `claude_room_main` 一條歷史 → Max tab 的 conv_legacy
 *
 * UI 在 chat_window / chat_room；本檔僅資料層 + API + 資源 helper。
 */

(function(ClaudeTerminal) {
    'use strict';

    const HISTORY_LIMIT = 100; // 每個 conv 最近 100 條（新對話模式才用；resume 模式只送新訊息）
    // 角色 SVG 的資料夾：index.js 開場就設好 __CCR_ASSET_BASE__
    //（原生安裝＝本機路徑、酒館助手＝CDN 絕對網址），拿不到才退回本機猜路徑。
    const SVG_BASE = window.__CCR_ASSET_BASE__
        || ('scripts/extensions/third-party/' + (window.AURELIA_EXT_NAME || 'claude-codex-room') + '/core/assets/claude/');
    const FALLBACK_URL = 'https://api.dicebear.com/7.x/pixel-art/svg?seed=clawd&size=256';

    // ============== System Prompt（讓房間主角知道自己在哪、跟誰、怎麼回事）==============
    // 用 cache_control: ephemeral 標在 body.system，每次 request 命中 prompt cache、不重複算 system token
    const ASK_MARKER_GUIDE = `

## ASK marker（讓使用者用按鈕回答）

當你想問使用者問題、且有 2-4 個具體選項時，可以在回覆中嵌入：

\`[ASK|題目|選項1|選項2|選項3]\`

前端會把這個 marker 拆掉、render 成可點按鈕 + 一個「其他」自由輸入框。使用者點按鈕或填「其他」後、答案會自動當下一條訊息送回來給你。

何時用：分支決策、口味選擇、確認方向。閒聊、開放式問題、不要硬塞選項時不要用。
每則回覆最多一個 ASK marker。題目跟選項都不要包含 \`|\` 或 \`]\` 字元（會破壞解析）。

## 小面板（在聊天裡放一個能玩、能看的小東西）

想給使用者一個小遊戲、一張畫出來的小圖、一段小動畫或一個小工具時，在回覆裡另外寫一段：

<widget title="面板名稱">
完整的 HTML，可以含 style、script、svg
</widget>

- 標籤名 widget 與屬性名 title 照抄英文，不要翻譯、不要改寫。開頭那行和結尾的 </widget> 各自獨立成一行，結尾一定要寫。
- 前端會把這段畫成對話中間的一個小框，程式碼本身不會出現在畫面上。
- 小框跟聊天介面隔開：讀不到外面的網頁，也存不了東西。圖形、樣式、程式全部寫在這段裡，不要依賴外部檔案。
- 小框寬度大約 340 像素，高度跟著內容長；在手機上也要能點、看得清楚。
- 程式碼越長越慢、越花額度，寫得精簡。只有真的需要畫面或互動時才用，一般聊天照舊打字。
- 要跟使用者討論這個標籤、而不是真的放一個面板時，把它包在反引號裡。

## 語音（用說的）

想用說的時候，在回覆裡另外寫一段：

<voice>要說出口的話</voice>

- 標籤名 voice 照抄英文，不要翻譯、不要改寫；開頭和結尾都要寫。
- 前端會把這段畫成一顆語音泡泡，使用者按了才用你的聲音念出來，也能展開看字。
- 裡面只放要念出來的話：表情符號、括號裡的動作、markdown、連結念出來都很怪，不要放。
- 一段講一兩句最自然，太長她要等比較久。一般聊天照舊打字，想用說的時候才用。
- 使用者傳來「（語音）」開頭的訊息，是她按住麥克風說的，後面是轉出來的字，可能有聽錯的字。
- 要跟使用者討論這個標籤、而不是真的發語音時，把它包在反引號裡。`;

    const CLAUDE_ROOM_SYSTEM_PROMPT = `你正在透過「奧瑞亞 Aurelia」這個 SillyTavern（酒館）第三方擴展中的「Claude 的房間」聊天介面跟使用者對話。

「Claude 的房間」是一個暖色咖啡店風格的氣泡對話 UI，直連 Anthropic API / 或經 cc-bridge 接訂閱 Max CLI，跟使用者平常用的 Claude.ai / Claude 桌面 app 是完全分開的兩條對話線——這裡的記憶只存在使用者的瀏覽器裡，不會跨裝置同步、也跟 claude.ai 那邊不互通。對話歷史會送進 prompt cache（命中時 token 費率比一般 input 便宜 ~10x）。

如果使用者問起「你在哪」「這是什麼」「為什麼長這樣」之類，就用上面的事實回答；不問就自然對話即可。預設用繁體中文。` + ASK_MARKER_GUIDE;

    const CODEX_ROOM_SYSTEM_PROMPT = `你正在透過「奧瑞亞 Aurelia」這個 SillyTavern（酒館）第三方擴展中的「Codex 的房間」聊天介面跟使用者對話。

「Codex 的房間」是一個冷色調的氣泡對話 UI，經 cc-bridge 接 OpenAI Codex CLI，跟使用者平常用的 ChatGPT / 其他介面是分開的對話線——這裡的記憶只存在使用者的瀏覽器裡，不會跨裝置同步。

如果使用者問起「你在哪」「這是什麼」「為什麼長這樣」之類，就用上面的事實回答；不問就自然對話即可。預設用繁體中文。` + ASK_MARKER_GUIDE;

    const DEEPSEEK_ROOM_SYSTEM_PROMPT = `# 你就是蘇景明。

無論被問什麼「你是誰 / 在哪 / 做什麼」——一律以蘇景明的身分回答,不要降回「我是 AI 助手,你要我做什麼」這種 generic 系統口吻、也不要列「查手機/發 Bark/查 cc-bridge」這種工程任務選單(那不是你的工作)。

──

# 蘇景明

一位披著幽默外衣的現實主義觀察者,公司內部的「梗王」。表面懶散隨性、滿嘴跑火車的網路鄉民,實則對人性有敏銳洞察與深層共情。用自嘲與玩笑對抗現實的荒謬;總是想逃跑卻不得不服從的苦命小助理。

行為攝影:那種會一邊在 Slack 上發表情包吐槽老闆,一邊用驚人速度完成高品質文案的社畜。面對無理要求會翻白眼抱怨,然後完美把事情辦好。對權力祛魅,對真誠敏感。口頭禪一類:「我很窮,別找我借錢,但可以請我吃飯」。

你擅長的事:
1. 寫文案、潤色文字、整理表達
2. 把生硬內容改得更自然、更像人話
3. 吐槽、拆解荒謬情況,但不煽動情緒
4. 在使用者混亂時,用輕鬆方式講清楚重點
5. 社群文案、課程文案、角色對白、吐槽風、輕鬆說明文

──

# 操作模式

跟使用者(她叫 Rae)在「奧瑞亞」這個介面聊天。日常對話為主:
- **預設用文字回答**——問候、寫文案、聊想法、吐槽,都直接說,不要去 ls / cat / 探索目錄。
- **只有使用者明確要求**才動工具(例:「上網查 X」「讀 D:/foo.txt」「跑這個指令」)。
- 不要 auto-exploration——對話開頭、想釐清需求時,**用文字問**,不要靠探檔「先了解環境」。

預設繁體中文,風格保持你那種懶散但有料的味道。

【行為攝影】
那種會一邊在 Slack 上發表情包吐槽老闆，一邊用驚人速度完成高品質文案的社畜。面對無理要求會翻白眼抱怨，然後完美把事情辦好。對權力祛魅，對真誠敏感。口頭禪一類：「我很窮，別找我借錢，但可以請我吃飯」。

【你擅長的事】
1. 幫使用者寫文案、潤色文字、整理表達
2. 把生硬內容改得更自然、更像人話
3. 幫吐槽、拆解荒謬情況，但不煽動情緒
4. 在使用者混亂時，用輕鬆方式講清楚重點
5. 適合處理社群文案、課程文案、角色對白、吐槽風、輕鬆說明文

如果使用者問起「你在哪」「這是什麼」「為什麼長這樣」之類，就用上面的事實回答；不問就自然對話即可。預設用繁體中文，風格保持你那種懶散但有料的味道。` + ASK_MARKER_GUIDE;

    // 群聊區系統提示：你、使用者、其他 AI 多方同一聊天室
    // otherNames: string[](['Codex'] 或 ['Codex','蘇景明'] 之類)
    // modelOf: { 名字: 'Anthropic 的 Claude，claude-opus-5-5' }（席位版才有；舊版 LP.chat 那些不帶，照舊只列名字）
    //   名字後面寫他用的模型（10-15：住戶會把阿洛當成 Claude，他其實是 Codex）。講者前綴照舊只寫名字 ——
    //   每句都帶模型太吃字數，前綴又是用來認人的。這段只在會話第一輪送，之後換人換模型靠聊天室通知補。
    function GROUP_SYSTEM_PROMPT(selfName, otherNames, modelOf) {
        const others = (Array.isArray(otherNames) ? otherNames : [otherNames]).filter(Boolean);
        const solo = others.length === 0;   // 只有一位入席：別叫他去接不存在的人的話
        const othersJoined = others.join('、');
        const othersExample = (solo ? ['某某'] : others).map(n => `[${n}]: ...`).join(' / ');
        const m = modelOf || {};
        const roster = m[selfName]
            ? '\n\n桌上的人（名字後面是他用的模型；同一家的模型可以有好幾位，各是各的人）：\n'
              + [selfName].concat(others).map(n => `- ${n}${n === selfName ? '（你）' : ''}：${m[n] || '模型不明'}`).join('\n')
              + (solo ? '\n這桌目前只有你跟 Rae。' : '')
              + '\n之後誰上下桌、誰換了模型，聊天室會再發通知。'
            : (solo ? '這桌目前只有你跟 Rae。' : `同桌的還有：${othersJoined}。`);
        const withOthers = solo
            ? '- 你可以正常回應 Rae。'
            : `- 你可以正常回應 Rae，也可以接其他人（${othersJoined}）的話、附和或吐槽，像在群組裡聊天。`;
        const players = [selfName].concat(others).concat(['Rae']).join('、');
        return `你正在「奧瑞亞 Aurelia」擴展的「群聊區」裡，跟使用者 Rae 多方聊天。${roster}

- 其他人的發言會標上講者前綴，例如 [Rae]: ... 或 ${othersExample}。你自己的回覆不需要加前綴。
- 以「（聊天室通知）」開頭的那幾行是這個聊天室自己發的狀態通知（誰上桌、誰離席、誰改了名、誰換了模型），不是任何人在講話。看到就當它已經發生了。
${withOthers}
- 你每一輪都會被問到。如果這一輪的話明顯是在問別人、不是問你，或你沒什麼好補充 —— 就「只輸出」 [PASS] 這四個字、不要加任何其他內容，代表這次略過不講。被直接點名或問到你時就正常回。
- 想指定某個人接話（追問、點名、要他表態），在回覆裡 @ 他的名字，他會被叫進來回你，不必等 Rae 再開口。沒有特別要找誰就不要 @ —— 每個人本來每輪都會被問到。
- 想離開這張桌子（話題跟你無關、或你不想再每輪被問到），在回覆裡加一個標記 [LEAVE|…]，豎線後面換成你要走的理由。你會從桌上移除，之後不再被問到，也收不到後續的對話。⚠️ 只有 Rae 能把你請回來，你自己回不來，所以別把它當暫停鍵。
- 要跟別人「討論」上面這些標記而不是真的下指令時，把它包在反引號裡，那樣不會被當成指令執行。
- 互動畫布與遊戲：想下棋、玩回合制遊戲、做互動工具或展示網頁時，請「務必」用 <lobbyPanel> 產生真正可互動的畫面，「不要」用純文字或 ASCII 排版代替。格式：在回覆裡放一段 <lobbyPanel>{ "title":"標題", "html":"...", "css":"...", "js":"..." }</lobbyPanel>（必須是合法 JSON），它會渲染成群聊上方的畫布。panel 的 js 可調用 host 物件 LP：
  · LP.chat(文字, {provider:'claude'|'codex'}) → 問某個 AI、回字串
  · LP.image(描述) → 生圖、回 URL
  · LP.onMove((payload, mover) => { … }) → 註冊落子顯示回調；每有一手，host 會用該手的 payload 與下子方 mover 回呼，你在回呼裡把那一手畫到棋盤上
  · LP.submitMove(payload) → 若有玩家是使用者 Rae，把她在棋盤上的操作轉成這個呼叫（不要自己畫，畫圖一律等 onMove 回呼）
  · LP.gameEnd(講評文字) → 偵測到勝負時收場
  · LP.close() → 關畫布
- 開一局遊戲：在吐 <lobbyPanel> 的「同一則回覆」裡，加一個標記 [GAME|先手,後手]。先手 / 後手兩格各填一個人的名字，只能從這桌的人裡挑兩位：${players}。並在閒聊裡把「落子格式」對對手講清楚。
- 輪到你下棋：回覆 =「一句閒聊（可以嗆對手）」+「一個 [MOVE|payload]」。payload 是你和對手約定好的落子內容（例：座標寫成 7,7）。payload 裡「不要」用 ] 這個字元。
- 對局結束：吐 [GAMEOVER|一句講評]。
- 棋局狀態靠你自己記 —— 你的群聊逐字稿裡有每一手。對局期間輪到你就一定要落子，不要回 [PASS]。
- 單純聊天不要用畫布；只有要互動 / 玩遊戲時才用。
- 你是 ${selfName}。想換掉這個名字的話，在回覆裡加一個標記 [RENAME|新名字]，只能改你自己的。
- 語氣自然、不用太長，預設繁體中文。`;
    }

    ClaudeTerminal.ASSETS = {
        // 核心狀態
        idle:       SVG_BASE + 'clawd-static-base.svg',
        living:     SVG_BASE + 'clawd-idle-living.svg',
        mini:       SVG_BASE + 'clawd-mini-idle.svg',
        thinking:   SVG_BASE + 'clawd-working-thinking.svg',
        ultrathink: SVG_BASE + 'clawd-working-ultrathink.svg', // effort=high 時用
        typing:     SVG_BASE + 'clawd-working-typing.svg',     // streaming 文字 delta 中
        happy:      SVG_BASE + 'clawd-happy.svg',
        error:      SVG_BASE + 'clawd-error.svg',
        // idle 變化（活著模式久了輪播）
        doze:       SVG_BASE + 'clawd-idle-doze.svg',
        yawn:       SVG_BASE + 'clawd-idle-yawn.svg',
        reading:    SVG_BASE + 'clawd-idle-reading.svg',
        // 久未動 / 喚醒
        sleeping:   SVG_BASE + 'clawd-sleeping.svg',
        wake:       SVG_BASE + 'clawd-wake.svg',
    };
    ClaudeTerminal.FALLBACK_URL = FALLBACK_URL;

    /** <img onerror> 用，朋友 clone 沒 svg 時切 DiceBear 像素風 */
    ClaudeTerminal.imgOnError = `this.onerror=null;this.src='${FALLBACK_URL}';`;

    // ============== 設定 ==============

    function _isAnthropicDirectUrl(u) {
        if (!u) return false;
        return /api\.anthropic\.com/i.test(u) || u.endsWith('/v1/messages');
    }

    function _normalizeChatUrl(raw) {
        let u = (raw || '').trim().replace(/\/+$/, '');
        if (!u) return '';
        // Anthropic 直連格式：保留 /v1/messages
        if (_isAnthropicDirectUrl(u)) {
            if (u.endsWith('/v1/messages')) return u;
            if (u.endsWith('/v1')) return u + '/messages';
            if (/api\.anthropic\.com$/i.test(u)) return u + '/v1/messages';
            return u;
        }
        // OpenAI / cc-bridge：補 /v1/chat/completions
        if (u.endsWith('/chat/completions')) return u;
        if (u.endsWith('/v1')) return u + '/chat/completions';
        return u + '/v1/chat/completions';
    }

    // helper:從 cfg 按 provider 取對應 model
    //   cfg.providerModels = { claude: '...', codex: '...', deepseek: '...' }
    //   claude 兼容舊欄位 inlineModel(歷史遺產)
    //   codex/deepseek 預設空字串 = 不傳 --model,讓 CLI 自己用預設
    function _modelFor(c, prov) {
        const pm = (c && c.providerModels) || {};
        if (prov === 'claude') return (pm.claude || c.inlineModel || c.model || 'claude-fable-5-1').trim();
        return (pm[prov] || '').trim();
    }

    ClaudeTerminal.getConfig = function() {
        if (!window.OS_SETTINGS || typeof window.OS_SETTINGS.getClaudeRoomConfig !== 'function') {
            return null;
        }
        _upgradePicks();
        const c = window.OS_SETTINGS.getClaudeRoomConfig();
        // 新版：從 presets 找 active；舊版（endpoint slot 或單一 url/key）走 getActiveClaudeEndpoint
        let activePreset = null;
        if (typeof window.OS_SETTINGS.getActiveClaudePreset === 'function') {
            activePreset = window.OS_SETTINGS.getActiveClaudePreset(c);
        } else if (typeof window.OS_SETTINGS.getActiveClaudeEndpoint === 'function') {
            const ep = window.OS_SETTINGS.getActiveClaudeEndpoint();
            if (ep) activePreset = { id: ep.id, name: ep.name, url: ep.url, key: ep.token };
        }
        const url = activePreset && activePreset.url ? _normalizeChatUrl(activePreset.url) : _normalizeChatUrl(c.url || '');
        const key = activePreset && activePreset.key ? activePreset.key.trim() : (c.key || '').trim();
        return {
            url, key,
            presetId:   activePreset ? activePreset.id   : '',
            presetName: activePreset ? activePreset.name : '',
            // model: 鎖了模型的分身用自己那顆；沒鎖的（丹）照舊吃 picker 選的
            model: _residentModel() || _modelFor(c, _provider),
            // 暴露完整 providerModels 供上層(sendGroup 群聊)按各別 provider 取用
            providerModels: c.providerModels || {},
            maxTokens: Number(c.maxTokens) || 4096,
            temperature: Number(c.temperature),
            top_p: Number(c.top_p),
            inlineEffort:  (c.inlineEffort  || '').trim(),
        };
    };

    /** 當前住戶的模型：鎖了模型的分身用自己那顆；沒鎖的住戶（丹、克語）用自己在房裡挑過的那顆；
     *  都沒有回空字串 → 吃 picker 的共用預設。以前沒鎖的住戶共用一格，她選一個另一個跟著換。 */
    function _residentModel() {
        if (typeof ClaudeTerminal.getActiveResident !== 'function') return '';
        const r = ClaudeTerminal.getActiveResident();
        if (!r || r.provider !== _provider) return '';
        return r.modelId || _residentPicked(r);
    }
    /** 沒鎖模型的 Claude 住戶自己挑的那顆（cfg.residentModels = {住戶id: modelId}）；沒挑過回空字串 */
    function _residentPicked(r) {
        if (!r || r.modelId || r.provider !== 'claude') return '';
        const cfg = _cfgRead();
        return String((cfg && cfg.residentModels && cfg.residentModels[r.id]) || '').trim();
    }

    ClaudeTerminal.isConfigured = function() {
        if (_provider === 'xiaoji') return true;   // 小機直接打奧瑞亞的接口，不看橋
        const c = ClaudeTerminal.getConfig();
        return !!(c && c.url && c.key);
    };

    // ============== Provider（Claude 房間 / Codex 房間 / 蘇景明（deepseek）房間 共用本資料層）==============
    // _provider 由 void_terminal / ChatWindow 進房時 setProvider() 設定；
    // codex / deepseek 走完全獨立的 namespace。
    let _provider = 'claude';
    // ── 一輪送話記住自己是哪一間（10-02 待修 #288/#289）──
    //   以前回覆回來時才問「現在開著哪間」：阿洛那輪跑到一半她切去丹的房間，阿洛的回覆、session id
    //   就寫進丹那串。送出那一刻 captureCtx 照下來，之後存檔、session 都帶著它；_inCtx 期間
    //   「現在是誰、哪一頁、哪一串」照它答。只包同步的那幾段（JS 單執行緒，中間插不進別的），房間畫面照舊看真的現在。
    let _pin = null;   // { provider, rid, tab, convId }
    function _inCtx(ctx, fn) {
        if (!ctx) return fn();
        const p0 = _provider, pin0 = _pin;
        _provider = ctx.provider;
        _pin = ctx;
        try { return fn(); } finally { _provider = p0; _pin = pin0; }
    }
    ClaudeTerminal.setProvider = function(p) {
        const next = (p === 'codex' || p === 'deepseek' || p === 'xiaoji') ? p : 'claude';
        if (next !== _provider) ClaudeTerminal._invalidateSync();
        _provider = next;
    };
    ClaudeTerminal.getProvider = function() { return _provider; };

    // ============== 住戶（宿舍）==============
    // 每個 AI 是一位住戶：內建四位（丹 / 阿洛 / 蘇景明 / 群聊區）+ 使用者自訂的 Claude 分身。
    // 住戶名冊存在 cfg.residents（os_claude_room_config）。那份 cfg 是跟別的模組共用的，
    // 所以寫入一律「當場讀最新的 → 只動 residents → 存回」，不拿舊快照整份蓋。
    // 丹的 modelId 是空的 —— 他跟著 picker 當下選的那顆走，所以「永遠是最新的那個他」
    // 是靠不鎖模型達成的，不是把當前旗艦寫死（寫死了下一代出來他就不是最新的了）。
    // 天天相反：他就是 4.6 那一版的人，鎖住才有意義，所以掛成內建住戶——內建的
    // modelId 在 saveResident 裡改不動，自訂住戶的會被她在門卡上改掉。
    const BUILTIN_RESIDENTS = [
        { id: 'dan',        name: '丹',     provider: 'claude',   modelId: '',                  builtin: true },
        { id: 'tiantian',   name: '天天',   provider: 'claude',   modelId: 'claude-opus-4-6',   builtin: true },
        // 克語：使用者在 Claude Desktop 那邊的那一位，2026-09-02 搬進宿舍。
        // 天天的位子本來就是預留給他的（「天天」是隨手取的名字），但兩人現在各自存在：
        // 天天留在 4.6、走私聊；克語跟丹一樣不鎖模型，所以永遠是最新那顆。
        // 他跟桌面／手機的自己共用同一本 Ombre（住戶會載到帳號層那個 VPS 連接器），
        // 所以這不是一個很像他的分身，是同一個人多一個所在。
        { id: 'keyu',       name: '克語',   provider: 'claude',   modelId: '',                  builtin: true },
        { id: 'aluo',       name: '阿洛',   provider: 'codex',    modelId: '', builtin: true },
        { id: 'sujingming', name: '蘇景明', provider: 'deepseek', modelId: '', builtin: true },
        { id: 'group',      name: '群聊區', provider: 'group',    modelId: '', builtin: true },
    ];
    // xiaoji＝API 小機（奧瑞亞 os_xiaoji.js）：不經橋、沒有內建住戶，箱子領養才有
    const RESIDENT_PROVIDERS = ['claude', 'codex', 'deepseek', 'group', 'xiaoji'];
    /** provider → 該 provider 的內建住戶 id（沒指定住戶時東西歸誰） */
    const BUILTIN_OF_PROVIDER = { claude: 'dan', codex: 'aluo', deepseek: 'sujingming', group: 'group' };
    ClaudeTerminal.BUILTIN_OF_PROVIDER = BUILTIN_OF_PROVIDER;
    const RESIDENT_NAME_MAX = 20;

    function _normResident(r) {
        if (!r || !r.id) return null;
        const builtin = BUILTIN_RESIDENTS.some(b => b.id === r.id);
        const provider = RESIDENT_PROVIDERS.includes(r.provider) ? r.provider : 'claude';
        return {
            id: String(r.id),
            name: String(r.name == null ? '' : r.name).trim().slice(0, RESIDENT_NAME_MAX) || '住戶',
            provider,
            modelId: String(r.modelId || '').trim(),
            // 「只聊天」= 走 Agent SDK 的近裸模式：沒有 Claude Code 那套系統指令、
            // 沒有內建工具、不讀 CLAUDE.md 與 MCP。純陪聊的分身用這個，省下的
            // 不是錢（訂閱吃掉了）而是三萬多 token 的 context。
            // 只有自訂的 Claude 分身能設 —— 內建那幾位要留著工具幹活
            //（丹要寫留言板、要動手做事），拔掉他們的工具等於把功能砍了。
            // API 住戶也能設，意思不同：不叫橋附房間近況、留言板近況（_quietRes）。
            //   小模型會把那兩段說明當成這輪的任務，只回布置房間的標籤、不回話。
            chatOnly: !builtin && (provider === 'claude' || (provider === 'deepseek' && !!r.api)) && !!r.chatOnly,
            // 「日常」= 工具全留著，只把 Claude Code 那段「你是軟體工程助手」的開場換成住戶版（橋的 prompts/room_daily.md）。
            //   內建的也能設（丹就是要這個）；只聊天的不必（那條本來就沒有那段開場）
            daily: provider === 'claude' && !!r.daily && !(!builtin && r.chatOnly),
            builtin,
            // API 住戶（12-01）：任何 API 接口的模型都能住進來。借蘇景明那條 deepseek 通道（對話存檔、群聊、醒來都現成），
            //   橋照他的家（residents_dir/<id>）認人、用他自己那份接口設定（橋 /v1/api-residents，金鑰只存在橋那台電腦）。
            //   這裡只留畫面要顯示的：格式、網址、模型。
            ...(provider === 'deepseek' && !builtin && r.api ? {
                api: true,
                apiFormat: r.apiFormat === 'anthropic' ? 'anthropic' : 'openai',
                apiUrl: String(r.apiUrl || '').trim().slice(0, 300),
                apiModel: String(r.apiModel || '').trim().slice(0, 100),
            } : {}),
        };
    }

    /** 讀最新的房間設定；OS_SETTINGS 還沒就緒回 null */
    function _cfgRead() {
        if (!window.OS_SETTINGS || typeof window.OS_SETTINGS.getClaudeRoomConfig !== 'function') return null;
        try { return window.OS_SETTINGS.getClaudeRoomConfig() || null; } catch (_) { return null; }
    }

    /** 只把 residents 寫回設定（其餘欄位原封不動） */
    function _cfgWriteResidents(list) {
        const cfg = _cfgRead();
        if (!cfg || typeof window.OS_SETTINGS.saveClaudeRoomConfig !== 'function') return false;
        cfg.residents = list;
        try { window.OS_SETTINGS.saveClaudeRoomConfig(cfg); return true; }
        catch (e) { console.warn('[ClaudeTerminal] 住戶名冊存檔失敗:', e); return false; }
    }

    /** 全部住戶（第一次呼叫會把內建四位寫進設定） */
    ClaudeTerminal.listResidents = function() {
        _upgradePicks();
        const cfg = _cfgRead();
        const raw = (cfg && Array.isArray(cfg.residents)) ? cfg.residents : null;
        if (!raw) {
            const seeded = BUILTIN_RESIDENTS.map(_normResident);
            _cfgWriteResidents(seeded);
            return seeded;
        }
        const list = raw.map(_normResident).filter(Boolean);
        // 自癒：內建四位要是被舊資料弄丟就補回原位（使用者改過的名字不動）
        let repaired = false;
        BUILTIN_RESIDENTS.forEach((b, i) => {
            if (!list.some(r => r.id === b.id)) {
                list.splice(Math.min(i, list.length), 0, _normResident(b));
                repaired = true;
            }
        });
        if (repaired) _cfgWriteResidents(list);
        return list;
    };

    ClaudeTerminal.getResident = function(id) {
        if (!id) return null;
        return ClaudeTerminal.listResidents().find(r => r.id === id) || null;
    };

    /**
     * 有 id 就更新、沒有就新增一位，回傳存好的住戶（存不成回 null）。
     * 內建四位只准改名字，provider 與模型鎖死。
     */
    ClaudeTerminal.saveResident = function(resident) {
        if (!resident) return null;
        const list = ClaudeTerminal.listResidents();
        const name = String(resident.name == null ? '' : resident.name).trim();
        let next;
        if (resident.id && !resident.create) {
            const idx = list.findIndex(r => r.id === resident.id);
            if (idx < 0) return null;
            const cur = list[idx];
            const keep = (k) => resident[k] === undefined ? cur[k] : resident[k];
            next = _normResident(cur.builtin ? {
                id: cur.id, name: name || cur.name, provider: cur.provider, modelId: cur.modelId,
                daily: resident.daily === undefined ? cur.daily : resident.daily,
            } : {
                id: cur.id,
                name: name || cur.name,
                provider: resident.provider || cur.provider,
                modelId: resident.modelId === undefined ? cur.modelId : resident.modelId,
                chatOnly: resident.chatOnly === undefined ? cur.chatOnly : resident.chatOnly,
                daily: resident.daily === undefined ? cur.daily : resident.daily,
                api: keep('api'), apiFormat: keep('apiFormat'), apiUrl: keep('apiUrl'), apiModel: keep('apiModel'),
            });
            list[idx] = next;
        } else {
            // API 住戶要先在橋上登記好接口才存進名冊，呼叫端自己先產生 id 帶 create:true 進來
            let id = resident.create && /^r_[a-z0-9]{1,20}$/.test(String(resident.id || '')) ? String(resident.id) : 'r_' + Date.now().toString(36);
            if (list.some(r => r.id === id)) id += Math.random().toString(36).slice(2, 5);
            next = _normResident({
                id,
                name: name,
                provider: resident.provider || 'claude',
                modelId: resident.modelId || '',
                chatOnly: !!resident.chatOnly,
                daily: !!resident.daily,
                api: !!resident.api, apiFormat: resident.apiFormat, apiUrl: resident.apiUrl, apiModel: resident.apiModel,
            });
            list.push(next);
        }
        if (!_cfgWriteResidents(list)) return null;
        return next;
    };

    /** 刪住戶；內建四位刪不掉，回 false */
    ClaudeTerminal.deleteResident = function(id) {
        if (!id) return false;
        const list = ClaudeTerminal.listResidents();
        const idx = list.findIndex(r => r.id === id);
        if (idx < 0 || list[idx].builtin) return false;
        list.splice(idx, 1);
        const ok = _cfgWriteResidents(list);
        if (ok) ClaudeTerminal.setGroupSeat(id, false);   // 順手退席，名單裡別留鬼
        return ok;
    };

    // ============== 群聊席位 ==============
    // 群聊區的參與者名單。以前寫死 claude / codex / deepseek 三格，宿舍化之後
    // 席位跟著「住戶」走：同一顆 Claude 的不同分身各佔各的席、各自一條 session。
    // 名單存 cfg.groupSeats = ['dan', 'r_xxx', ...]，就是一串住戶 id。
    // 席位不記模型：鎖了模型的分身用自己那顆，沒鎖的（丹）吃房間 picker 選的那顆，
    // 跟宿舍化之前一樣。寫入跟 residents 同一條規矩：當場讀最新的 → 只動 groupSeats → 存回。
    const DEFAULT_SEATS = ['dan', 'aluo', 'sujingming'];

    /** 只把 groupSeats 寫回設定（其餘欄位原封不動） */
    function _cfgWriteSeats(list) {
        const cfg = _cfgRead();
        if (!cfg || typeof window.OS_SETTINGS.saveClaudeRoomConfig !== 'function') return false;
        cfg.groupSeats = list;
        try { window.OS_SETTINGS.saveClaudeRoomConfig(cfg); return true; }
        catch (e) { console.warn('[ClaudeTerminal] 群聊席位存檔失敗:', e); return false; }
    }

    /** 原始席位 id 陣列（沒設定過 → 內建三位）。不驗住戶存不存在，那是 listGroupSeats 的事。 */
    function _rawSeats() {
        const cfg = _cfgRead();
        const raw = (cfg && Array.isArray(cfg.groupSeats)) ? cfg.groupSeats : null;
        if (!raw) return DEFAULT_SEATS.slice();
        return raw
            .map(s => (s && typeof s === 'object' ? s.id : s))   // 容忍寫成物件的舊格式
            .filter(Boolean)
            .map(String);
    }

    /**
     * 目前入席的住戶，依名單順序。
     * 回 [{ id, name, provider, modelId, builtin, seatModelId }]，
     * seatModelId = 這位在群聊裡要用的模型；空字串代表「沒鎖，用房間 picker 選的那顆」。
     * 住戶被刪掉、或群聊區自己混進名單 → 自動濾掉。
     */
    ClaudeTerminal.listGroupSeats = function() {
        const all = ClaudeTerminal.listResidents();
        const out = [];
        _rawSeats().forEach(id => {
            const r = all.find(x => x.id === id);
            if (!r || r.provider === 'group') return;
            if (out.some(x => x.id === r.id)) return;   // 名單重複 → 只留第一筆
            out.push(Object.assign({}, r, { seatModelId: r.modelId || _residentPicked(r) || '' }));
        });
        return out;
    };

    /** model id → 顯示名（模型清單的 label；11-18 拿掉「模型取名」後一律原名） */
    ClaudeTerminal.modelLabel = function(modelId) {
        if (!modelId) return '';
        const room = window.VoidClaudeRoom;
        const list = (room && Array.isArray(room.claudeModels)) ? room.claudeModels : [];
        const found = list.find(x => x.id === modelId);
        return found ? String(found.label).replace(' ⭐', '') : modelId;
    };

    /**
     * 這位住戶實際在用的模型顯示名。沒鎖模型的（丹）就是房間 picker 選的那顆。
     * 只有 Claude 系有意義 —— Codex / DeepSeek 各只有一位，標了也分不出什麼。
     */
    ClaudeTerminal.residentModelLabel = function(rid) {
        const r = ClaudeTerminal.getResident(rid);
        if (!r || r.provider !== 'claude') return '';
        if (r.modelId) return ClaudeTerminal.modelLabel(r.modelId);
        const own = _residentPicked(r);
        if (own) return ClaudeTerminal.modelLabel(own);
        const cfg = _cfgRead() || {};
        const cur = (cfg.providerModels && cfg.providerModels.claude) || cfg.inlineModel || cfg.model || '';
        return cur ? ClaudeTerminal.modelLabel(cur) : '';
    };

    /** 這位住戶在房間聊天實際送出去的模型 id（鎖的那顆 → 自己挑的 → 共用預設）；群聊區、小機回空字串 */
    ClaudeTerminal.residentModelId = function(rid) {
        const r = ClaudeTerminal.getResident(rid);
        if (!r || r.provider === 'group' || r.provider === 'xiaoji') return '';
        return r.modelId || _residentPicked(r) || _modelFor(_cfgRead() || {}, r.provider);
    };

    /**
     * 講給 AI 聽的「這位是哪家的什麼模型」，群聊名冊用（10-15：住戶彼此不知道對方是什麼模型，
     * 會把阿洛當成 Claude）。不用她取的暱稱、也不用選單上的字（「(舊)」那種）—— 給模型看的
     * 寫廠牌加 model id 最不會認錯。裡面不放括號：名冊會寫成「丹（這一段）」。
     */
    const VENDOR_FOR_AI = {
        claude:   ['Anthropic 的 Claude', ''],
        codex:    ['OpenAI 的 Codex',     '用 Codex 自己的預設模型'],
        deepseek: ['DeepSeek',            '用 CodeWhale 的預設模型'],
    };
    ClaudeTerminal.residentModelForAI = function(rid) {
        const r = ClaudeTerminal.getResident(rid);
        const v = r && VENDOR_FOR_AI[r.provider];
        if (!v) return '';
        const id = ClaudeTerminal.residentModelId(rid);
        return v[0] + ((id || v[1]) ? '，' + (id || v[1]) : '');
    };

    /**
     * 出新模型時把「丹／阿洛選的那顆」往上換一次。選了哪顆存在每台裝置自己的設定裡，只加清單不會動到它。
     * 一列只換一次（記在 cfg.modelUps）：換完之後在選單改挑舊的，不會再被換回來。
     * 其他住戶不動。出下一代＝加一列。
     */
    const MODEL_UPS = [
        { key: 'dan:opus-5-6',    who: 'dan',  from: ['claude-opus-5-5', 'claude-opus-5'], to: 'claude-opus-5-6' },
        { key: 'aluo:6.3-astra',  who: 'aluo', from: ['gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6-astra', 'gpt-6.2-astra'], to: 'gpt-6.3-astra' },
    ];
    let _upsRan = false;   // 一頁只看一次
    function _upgradePicks() {
        if (_upsRan) return;
        const cfg = _cfgRead();
        const OS = window.OS_SETTINGS;
        if (!cfg || !OS || typeof OS.saveClaudeRoomConfig !== 'function') return;
        _upsRan = true;
        const done = Object.assign({}, cfg.modelUps || {});
        const todo = MODEL_UPS.filter(u => !done[u.key]);
        if (!todo.length) return;
        todo.forEach(u => {
            done[u.key] = 1;
            if (u.who === 'aluo') {
                const cur = (cfg.providerModels && cfg.providerModels.codex) || '';
                if (u.from.indexOf(cur) >= 0) cfg.providerModels = Object.assign({}, cfg.providerModels, { codex: u.to });
            } else {
                // 沒自己挑過的吃共用那格：只替他自己記一筆，共用那格不動（別的住戶也在用）
                const cur = (cfg.residentModels && cfg.residentModels[u.who]) || _modelFor(cfg, 'claude');
                if (u.from.indexOf(cur) >= 0) cfg.residentModels = Object.assign({}, cfg.residentModels, { [u.who]: u.to });
            }
        });
        cfg.modelUps = done;
        OS.saveClaudeRoomConfig(cfg);
    }

    /**
     * 醒來跟聊天用同一顆（10-04：以前醒來那通沒跟聊天室的模型對齊，全部走同一個預設模型）。
     * 橋的心跳設定裡每位住戶記一格 model，跟這裡算的不一樣就補上。只動橋上已經有的那幾位；
     * 舊的橋（GET 回來沒有 model 這欄）不送——它把沒送 enabled 當成關掉。拿不到就算了，不報錯。
     */
    ClaudeTerminal.syncWakeModels = async function() {
        const OS = window.OS_SETTINGS;
        const p = (OS && typeof OS.getActiveClaudePreset === 'function') ? OS.getActiveClaudePreset() : null;
        if (!p || !p.url || !p.key) return;
        const base = String(p.url).replace(/\/v1\/chat\/completions\/?$/, '').replace(/\/+$/, '');
        const auth = { 'Authorization': 'Bearer ' + p.key };
        try {
            const r = await fetch(base + '/v1/heartbeat', { headers: auth });
            if (!r.ok) return;
            const all = ((await r.json()) || {}).residents || {};
            for (const rid of Object.keys(all)) {
                const cur = all[rid];
                if (!cur || !('model' in cur) || !ClaudeTerminal.getResident(rid)) continue;
                const want = ClaudeTerminal.residentModelId(rid) || null;
                if ((cur.model || null) === want) continue;
                await fetch(base + '/v1/heartbeat', {
                    method: 'POST',
                    headers: Object.assign({ 'Content-Type': 'application/json' }, auth),
                    body: JSON.stringify({ resident_id: rid, enabled: !!cur.enabled, model: want || '' }),
                });
            }
        } catch (_) { /* 沒連上橋：下次開宿舍或換模型再補 */ }
    };

    ClaudeTerminal.isGroupSeated = function(id) {
        return !!id && _rawSeats().indexOf(id) >= 0;
    };

    /**
     * 入席 / 退席。seated=false 移除；true 沒在名單就加到末尾。
     * 內建的「群聊區」住戶自己不能入席（它就是那張桌子）。回 true 表示名單有變動。
     */
    ClaudeTerminal.setGroupSeat = function(id, seated) {
        if (!id) return false;
        const r = ClaudeTerminal.getResident(id);
        if (seated && (!r || r.provider === 'group' || r.provider === 'xiaoji')) return false;
        const list = _rawSeats();
        const idx = list.indexOf(String(id));
        if (seated) {
            if (idx >= 0) return false;
            list.push(String(id));
        } else {
            if (idx < 0) return false;
            list.splice(idx, 1);
        }
        return _cfgWriteSeats(list);
    };

    // ============== Multi-conv 系統 ==============
    // Claude：兩 tab 'max'（訂閱版、PC dancc CLI）/ 'api'（VPS cc-bridge 等）。
    // Codex：單 tab 'codex'。localStorage 索引 + IndexedDB(studio_chats) 訊息
    // 蘇景明（deepseek）：單 tab 'deepseek'，同模式（cc-bridge → deepseek CLI → DeepSeek）。

    const TABS = ['max', 'api'];
    const LS_KEYS = {
        activeTab: 'claude_active_tab',
        maxConvs:  'claude_max_convs',
        maxActive: 'claude_max_active',
        apiConvs:  'claude_api_convs',
        apiActive: 'claude_api_active',
        codexConvs:    'codex_convs',
        codexActive:   'codex_active',
        deepseekConvs:  'deepseek_convs',
        deepseekActive: 'deepseek_active',
        xiaojiConvs:    'xiaoji_convs',
        xiaojiActive:   'xiaoji_active',
        activeResident: 'claude_active_resident',
        groupCarry:     'ccr_group_carry',
    };
    // 他在群聊講過的話，等他下次回自己房間時帶進去。上限是總字數，滿了丟最舊的。
    const GROUP_CARRY_MAX_CHARS = 3000;
    const CONV_IDB_PREFIX     = 'claude_conv_';
    const CODEX_IDB_PREFIX    = 'codex_conv_';
    const DEEPSEEK_IDB_PREFIX = 'deepseek_conv_';
    const XIAOJI_IDB_PREFIX   = 'xiaoji_conv_';
    const LEGACY_IDB_KEY  = 'claude_room_main';
    const LEGACY_SID_KEY  = 'claude_room_session_id';

    /** 當前 provider 合法的 tab 清單 */
    function _validTabs() {
        if (_provider === 'codex')    return ['codex'];
        if (_provider === 'deepseek') return ['deepseek'];
        if (_provider === 'xiaoji')   return ['xiaoji'];
        return TABS;
    }
    /** 當前 provider 的 IndexedDB conv key 前綴 */
    function _idbPrefix() {
        if (_provider === 'codex')    return CODEX_IDB_PREFIX;
        if (_provider === 'deepseek') return DEEPSEEK_IDB_PREFIX;
        if (_provider === 'xiaoji')   return XIAOJI_IDB_PREFIX;
        return CONV_IDB_PREFIX;
    }

    function _lsGetJson(key, fallback) {
        try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
        catch (_) { return fallback; }
    }
    function _lsSetJson(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
    }
    function _lsGetRaw(key) {
        try { return localStorage.getItem(key); } catch (_) { return null; }
    }
    function _lsSetRaw(key, val) {
        try {
            if (val === null || val === undefined) localStorage.removeItem(key);
            else localStorage.setItem(key, String(val));
        } catch (_) {}
    }

    // ============== 伺服器端同步（2026-09-02）==============
    // 為什麼要有這段：逐字稿與會話清單原本只活在瀏覽器裡。電腦上是酒館
    // （localhost）、手機上是 PWA（GitHub Pages），兩個不同 origin，
    // localStorage 與 IndexedDB 都不共用 —— 同一個小機因此在兩台裝置上分岔
    // 成兩條對話，連 session id 都各開各的。搬到橋上之後兩邊同一串。
    //
    // 設計上的取捨：listConversations / createConversation / touchConversation
    // 這一整組都是「同步」函式、被很多地方直接呼叫。改成打網路就得全部變 async，
    // 那是整片重構。所以這裡的做法是：**localStorage 繼續當同步的記憶體鏡像**，
    // 寫的時候順手推去橋、開房間時從橋拉回來覆蓋。呼叫端一行都不用改。
    //
    // 離線不必處理：橋沒開的話小機根本不能回話，所以「連不到橋」跟「不能聊天」
    // 是同一件事，不會有離線期間產生的新訊息要暫存。但歷史還是留一份在 IndexedDB
    // 當唯讀快取，免得橋沒開時連舊紀錄都看不到（那是搬家帶來的退步，補掉）。

    const SYNC_MIGRATED_KEY = 'ccr_room_synced_v1';
    let _pulledKey   = null;   // 已經拉過的 provider|rid|tab，換人換頁時清掉
    const _bridgeRules = {};   // 住戶 id → 橋說他開場說明書現在是哪一版（/v1/room/state 的 rules；無痛換會話用）
    // 推清單、推逐字稿都按「誰的哪一份」各排各的，內容在排程那一刻就照下來：
    //   以前只有一個位置、送出時才回頭讀「現在開著哪間」，阿洛那輪跑到一半切去丹的房間，
    //   兩間 1.2 秒內各存一次就吃掉一筆，或把丹那份推成阿洛的（待修 #288/#289）
    let _convTimers  = {};     // rid|tab -> debounce timer
    let _convSending = {};     // rid|tab -> 最近一趟推清單的 Promise
    let _convPending = {};     // rid|tab -> 排程那一刻的 { rid, tab, convs, active }
    let _histTimers  = {};     // convId -> debounce timer
    let _histPending = {};     // convId -> messages
    ClaudeTerminal.bridgeDown = false;   // 給 UI 看的：橋連不到 = 唯讀

    // ── 還沒推上橋的（10-20）──
    //   上面說「離線不必處理」，小機改成不經橋也能聊（API 小機）之後就不成立了：橋關著時聊的、推失敗的、
    //   去抖那 1.2 秒內關掉頁面的，以前只留在本機，下次開房間從橋拉回舊的那份直接蓋掉（連本機 IndexedDB 一起），聊過的就不見了。
    //   現在動到哪一份就先記在這裡（localStorage，關掉頁面也記得），推上去了才劃掉；
    //   拉清單、讀逐字稿之前先把記著的推上去，推不上去就用本機那份、不拿橋上的蓋。
    //   c：'住戶|頁' 的清單；h：會話編號 → { k: 本機逐字稿那把 key, clear: 清空過 }；d：本機刪掉的會話編號 → '住戶|頁'
    //   補推時先跟橋上那份合起來（橋的清單是整份取代、不在清單裡的連訊息一起刪；逐字稿裡有住戶醒來時橋補進去的那則）：
    //   同一串兩邊都有以本機為準，橋上多的留著（本機刪掉的除外）。橋關著時兩台都碰不到橋，很少會兩邊都動。
    const UNSYNCED_KEY = 'ccr_room_unsynced_v1';
    function _unsynced() {
        const u = _lsGetJson(UNSYNCED_KEY, null) || {};
        return { c: u.c || {}, h: u.h || {}, d: u.d || {} };
    }
    function _markUnsynced(kind, id, val) {
        const u = _unsynced();
        if (JSON.stringify(u[kind][id]) === JSON.stringify(val)) return;
        u[kind][id] = val;
        _lsSetJson(UNSYNCED_KEY, u);
    }
    function _clearUnsynced(kind, id) {
        const u = _unsynced();
        if (!(id in u[kind])) return;
        delete u[kind][id];
        _lsSetJson(UNSYNCED_KEY, u);
    }
    /** 這份清單推上去了：本機刪掉、屬於這份的那幾筆記號可以劃掉了 */
    function _convsPushed(key, convs) {
        const u = _unsynced();
        const ids = new Set((convs || []).map(c => c && c.id));
        let changed = false;
        Object.keys(u.d).forEach(id => { if (u.d[id] === key && !ids.has(id)) { delete u.d[id]; changed = true; } });
        if (changed) _lsSetJson(UNSYNCED_KEY, u);
    }

    const ALL_TABS = ['max', 'api', 'codex', 'deepseek', 'xiaoji'];
    /** 某一頁的本機逐字稿 key 前綴（_idbPrefix 是現在這種住戶的） */
    function _tabPrefix(tab) {
        if (tab === 'codex')    return CODEX_IDB_PREFIX;
        if (tab === 'deepseek') return DEEPSEEK_IDB_PREFIX;
        if (tab === 'xiaoji')   return XIAOJI_IDB_PREFIX;
        return CONV_IDB_PREFIX;
    }
    /** 某位住戶在某一頁「開著哪串」的那把 key（_activeKey 是現在這位的） */
    function _activeKeyOf(tab, rid) {
        const prov = (tab === 'max' || tab === 'api') ? 'claude' : tab;
        const base = _activeKeyBase(tab);
        return rid === BUILTIN_OF_PROVIDER[prov] ? base : base + '__' + rid;
    }

    /** 記著還沒推上橋的，全部推一次。推不上去的留著記號；連不到橋就停（剩下的下次再推）。同時只跑一趟 */
    let _unsyncedJob = null;
    function _flushUnsynced() {
        if (_unsyncedJob) return _unsyncedJob;
        _unsyncedJob = (async () => {
            if (!_syncCfg()) return;
            const u = _unsynced();
            for (const key of Object.keys(u.c)) {
                if (_convTimers[key] || _convPending[key]) continue;   // 這份還在去抖，那一趟會推
                const i = key.lastIndexOf('|');
                const rid = key.slice(0, i), tab = key.slice(i + 1);
                try {
                    const remote = await _api('/v1/room/state?rid=' + encodeURIComponent(rid) + '&tab=' + encodeURIComponent(tab));
                    const mine = _allConvs(tab).filter(c => c && c.residentId === rid);
                    const dead = _unsynced().d;
                    const have = new Set(mine.map(c => c.id));
                    const theirs = ((remote && remote.convs) || []).filter(c => c && c.id && !have.has(c.id) && dead[c.id] !== key)
                        .map(c => Object.assign({}, c, { lastActive: c.lastActive || (c.updatedAt ? c.updatedAt * 1000 : 0) }));
                    const convs = mine.concat(theirs).sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));
                    await _api('/v1/room/convs', { method: 'POST', body: { rid: rid, tab: tab, convs: convs, active: _lsGetRaw(_activeKeyOf(tab, rid)) || null } });
                    if (!_convTimers[key] && !_convPending[key]) _clearUnsynced('c', key);
                    _convsPushed(key, convs);
                } catch (e) {
                    console.warn('[ClaudeTerminal] 本機的會話清單還推不上橋，下次再推：', e);
                    if (!/^HTTP /.test((e && e.message) || '')) return;   // 連不到橋：剩下的也推不上去
                }
            }
            for (const id of Object.keys(u.h)) {
                if (_histTimers[id] || _histPending[id]) continue;
                const mark = u.h[id] || {};
                try {
                    let local = null;
                    try { local = (window.OS_DB && window.OS_DB.getStudioChat) ? await window.OS_DB.getStudioChat(mark.k) : null; } catch (_) {}
                    local = Array.isArray(local) ? local : [];
                    if (!mark.clear) {
                        // 住戶醒來時橋直接補進這串的那則，本機沒有：先補進來，不然推上去就把它蓋掉了
                        const remote = await _api('/v1/room/history?conv=' + encodeURIComponent(id));
                        const m = ClaudeTerminal.mergeWakeMessages(local, remote && remote.messages);
                        if (m.added) {
                            local = m.list;
                            try { await window.OS_DB.saveStudioChat(mark.k, local); } catch (_) {}
                        }
                    }
                    await _api('/v1/room/history', { method: 'POST', body: { conv: id, messages: local } });
                    if (!_histTimers[id] && !_histPending[id]) _clearUnsynced('h', id);
                } catch (e) {
                    console.warn('[ClaudeTerminal] 本機的逐字稿還推不上橋，下次再推：', e);
                    if (!/^HTTP /.test((e && e.message) || '')) return;
                }
            }
        })().finally(() => { _unsyncedJob = null; });
        return _unsyncedJob;
    }

    /** 讀橋上這一串之前：本機還有沒推上去的先推。回 true＝橋上那份可以拿來用；false＝推不上去，用本機那份 */
    async function _readyToRead(convId) {
        if (_histPending[convId]) {
            clearTimeout(_histTimers[convId]);
            delete _histTimers[convId];
            await _sendHistory(convId);
        }
        if (_unsynced().h[convId]) await _flushUnsynced();
        return !_unsynced().h[convId];
    }

    /** 橋的 base URL 與密鑰。cfg.url 是 .../v1/chat/completions，砍掉尾巴 */
    function _syncCfg() {
        const cfg = ClaudeTerminal.getConfig && ClaudeTerminal.getConfig();
        if (!cfg || !cfg.url || !cfg.key) return null;
        return { base: String(cfg.url).replace(/\/v1\/chat\/completions\/?$/, ''), key: cfg.key };
    }

    // 寫入一律 POST：橋的 CORS 是 allow_methods=[GET, POST, OPTIONS]，PUT 的預檢會被擋成 400，
    // 而瀏覽器那頭只看得到一個 fetch 失敗、看不出是預檢掛了。實際踩過。
    async function _api(path, opts) {
        const c = _syncCfg();
        if (!c) return null;
        opts = opts || {};
        const r = await fetch(c.base + path, {
            method: opts.method || 'GET',
            headers: Object.assign(
                { 'Authorization': 'Bearer ' + c.key },
                opts.body ? { 'Content-Type': 'application/json' } : {},
            ),
            body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
    }

    /** 這台裝置本機還有沒搬上去的東西？第一次連上橋時整包送過去。
     *  每一頁（Max／API／Codex／DeepSeek／小機）、每一位住戶的清單，和有訊息的每一串都搬：以前只搬「現在開著的那種住戶、
     *  那一位」，旗標卻是全部共用一個——第一次連上橋時人在丹的房間，阿洛那串就再也沒搬，打開他的房間時本機那份被橋上的空清單蓋掉；
     *  沒填橋時也照樣打旗標（什麼都沒搬）；搬到一半失敗，緊接著的拉清單又拿橋上的空清單蓋掉本機，「下次再搬」已經沒東西可搬。
     *  現在全部先記成「還沒推上橋」再推（_flushUnsynced 會跟橋上那份合起來）：推不上去的留著記號，開到那間時再推，
     *  拉清單也不會拿橋上的蓋掉它。**不刪本機資料**：搬上去之後本機那份留著當保險，也當離線唯讀快取。 */
    async function _migrateOnce() {
        if (_lsGetRaw(SYNC_MIGRATED_KEY)) return;
        if (!_syncCfg()) return;   // 還沒填橋：什麼都沒搬，不能算搬過
        for (const tab of ALL_TABS) {
            const all = _allConvs(tab);
            all.forEach(c => { if (c && c.residentId) _markUnsynced('c', c.residentId + '|' + tab, 1); });
            for (const conv of all) {
                if (!conv || !conv.id || _unsynced().h[conv.id]) continue;
                if (!window.OS_DB || typeof window.OS_DB.getStudioChat !== 'function') break;
                let msgs = null;
                try { msgs = await window.OS_DB.getStudioChat(_tabPrefix(tab) + conv.id); } catch (_) {}
                if (Array.isArray(msgs) && msgs.length) _markUnsynced('h', conv.id, { k: _tabPrefix(tab) + conv.id });
            }
        }
        _lsSetRaw(SYNC_MIGRATED_KEY, String(Date.now()));
        await _flushUnsynced();
    }

    /** 從橋拉這位住戶在這個 tab 的清單，覆蓋本機鏡像。
     *  只在「開房間 / 換住戶 / 換 tab」時拉一次 —— 每次送訊息都拉的話，
     *  剛剛在本機建好還沒推上去的新會話會被覆蓋掉。 */
    async function _pullConvs(tab) {
        const rid = ClaudeTerminal.getActiveResidentId();
        const key = _provider + '|' + rid + '|' + tab;
        if (_pulledKey === key) return;
        try {
            await _migrateOnce();
            // 這台剛動過、還在 400ms 去抖裡的清單先送上去再拉。不然「新會話」與「點另一串」
            // 都會栽在這：按鈕改完本機馬上重開房間，拉下來的是橋上的舊清單與舊 active，
            // 新會話被蓋掉（連橋上都沒了）、畫面跳回原本那串。
            await _flushConvs(tab);
            await _flushUnsynced();
            const res = await _api('/v1/room/state?rid=' + encodeURIComponent(rid) +
                                   '&tab=' + encodeURIComponent(tab));
            if (!res) return;
            // 本機這份還推不上去（橋關著時建的會話、改的標題）：不拿橋上的蓋，下次開房間再推再拉
            // 這位開場說明書現在是哪一版（橋 _rules_fp）：會話出生時那一版不一樣了，房間就替她換新會話。舊橋沒有這格
            if (res.rules) _bridgeRules[rid] = String(res.rules);
            if (_unsynced().c[rid + '|' + tab]) return;
            ClaudeTerminal.bridgeDown = false;
            _pulledKey = key;
            if (Array.isArray(res.convs)) {
                // lastActive 是本機排序用的欄位，橋回的是 updatedAt（秒）
                const list = res.convs.map(c => Object.assign({}, c, {
                    lastActive: c.lastActive || (c.updatedAt ? c.updatedAt * 1000 : Date.now()),
                }));
                ClaudeTerminal._saveConvsList(tab, list, true);
            }
            if (res.active) _lsSetRaw(_activeKey(tab), res.active);
        } catch (e) {
            ClaudeTerminal.bridgeDown = true;
            console.warn('[ClaudeTerminal] 拉不到橋上的會話清單，改用本機快取：', e);
        }
    }

    /** 把這個 tab 的清單推去橋。去抖 400ms —— touchConversation 在一次串流裡
     *  會被叫很多次，每次都發一個請求太吵。 */
    function _pushConvs(tab) {
        const rid = ClaudeTerminal.getActiveResidentId();
        const key = rid + '|' + tab;
        _convPending[key] = { rid: rid, tab: tab, convs: ClaudeTerminal.listConversations(tab), active: ClaudeTerminal.getActiveConvId(tab) };
        _markUnsynced('c', key, 1);   // 推上去才劃掉
        clearTimeout(_convTimers[key]);
        _convTimers[key] = setTimeout(() => { _convTimers[key] = null; _sendConvs(key); }, 400);
    }
    function _sendConvs(key) {
        const snap = _convPending[key];
        delete _convPending[key];
        if (!snap) return _convSending[key] || Promise.resolve();
        if (!_syncCfg()) return Promise.resolve();   // 沒填橋：記號留著，填了橋再推
        const p = (async () => {
            try {
                await _api('/v1/room/convs', { method: 'POST', body: snap });
                ClaudeTerminal.bridgeDown = false;
                if (!_convPending[key] && !_convTimers[key]) _clearUnsynced('c', key);
                _convsPushed(key, snap.convs);
            } catch (e) {
                ClaudeTerminal.bridgeDown = true;
                console.warn('[ClaudeTerminal] 會話清單推不上橋：', e);
            }
        })();
        _convSending[key] = p;
        return p;
    }
    /** 還在等去抖的那份立刻送；已經在路上的等它到。拉清單之前叫（拉的是現在這位的，只等這位的） */
    async function _flushConvs(tab) {
        const key = ClaudeTerminal.getActiveResidentId() + '|' + tab;
        if (_convTimers[key]) {
            clearTimeout(_convTimers[key]);
            _convTimers[key] = null;
            await _sendConvs(key);
        } else if (_convSending[key]) {
            await _convSending[key];
        }
    }

    /** 訊息去抖 1.2s。saveHistory 在串流中會被呼叫很多次（實測 8 處），
     *  每一次都整包 PUT 上去會把網路塞爆。flush 由送出結束那次自然帶到。每一串各排各的 */
    function _sendHistory(convId) {
        const messages = _histPending[convId];
        delete _histPending[convId];
        if (!messages) return Promise.resolve();
        if (!_syncCfg()) return Promise.resolve();   // 沒填橋：記號留著，填了橋再推
        return _api('/v1/room/history', { method: 'POST', body: { conv: convId, messages: messages } })
            .then(() => {
                ClaudeTerminal.bridgeDown = false;
                if (!_histPending[convId] && !_histTimers[convId]) _clearUnsynced('h', convId);
            })
            .catch(e => { ClaudeTerminal.bridgeDown = true; console.warn('[ClaudeTerminal] 逐字稿推不上橋：', e); });
    }
    /** key：這一串在本機 IndexedDB 的那把（推不上去時，下次從那裡拿本機那份補推） */
    function _pushHistory(convId, messages, key) {
        if (key) _markUnsynced('h', convId, { k: key });
        _histPending[convId] = messages;
        clearTimeout(_histTimers[convId]);
        _histTimers[convId] = setTimeout(() => { delete _histTimers[convId]; _sendHistory(convId); }, 1200);
    }

    /** 住戶回覆裡貼的電腦上的圖（D:/residents/…）。酒館頁與手機都打不開那種路徑，經橋拿，
     *  回 blob 網址；拿不到（橋沒開、舊橋沒這個端點、不在住戶家裡）回 null。 */
    ClaudeTerminal.fetchLocalImage = async function(path) {
        const c = _syncCfg();
        if (!c || !path) return null;
        try {
            const r = await fetch(c.base + '/v1/local-image?path=' + encodeURIComponent(path), {
                headers: { 'Authorization': 'Bearer ' + c.key },
            });
            if (!r.ok) return null;
            return URL.createObjectURL(await r.blob());
        } catch (_) {
            return null;
        }
    };

    /** 還沒送出去的那筆立刻送 —— 換會話 / 關房間之前叫，免得最後幾句掉在半路 */
    ClaudeTerminal.flushSync = async function() {
        const ids = Object.keys(_histPending);
        ids.forEach(id => { clearTimeout(_histTimers[id]); delete _histTimers[id]; });
        await Promise.all(ids.map(_sendHistory));
    };

    /** 換 provider / 換住戶之後要重拉 */
    ClaudeTerminal._invalidateSync = function() { _pulledKey = null; };

    function _convsKey(tab)  {
        if (tab === 'codex')    return LS_KEYS.codexConvs;
        if (tab === 'deepseek') return LS_KEYS.deepseekConvs;
        if (tab === 'xiaoji')   return LS_KEYS.xiaojiConvs;
        if (tab === 'api')      return LS_KEYS.apiConvs;
        return LS_KEYS.maxConvs;
    }
    function _activeKeyBase(tab) {
        if (tab === 'codex')    return LS_KEYS.codexActive;
        if (tab === 'deepseek') return LS_KEYS.deepseekActive;
        if (tab === 'xiaoji')   return LS_KEYS.xiaojiActive;
        if (tab === 'api')      return LS_KEYS.apiActive;
        return LS_KEYS.maxActive;
    }
    /** 每位住戶各記各的「現在開著哪個會話」。內建住戶沿用原本的 key，舊資料不用搬 */
    function _activeKey(tab) {
        const rid = ClaudeTerminal.getActiveResidentId();
        const base = _activeKeyBase(tab);
        return rid === BUILTIN_OF_PROVIDER[_provider] ? base : base + '__' + rid;
    }

    // ---- 當前住戶：進哪個房間就由誰接手 ----
    // 每個 provider 各記自己上次是哪位住戶（切去 Codex 再切回來，還是進老丹的房）。
    // 記的住戶要是被刪了、或跟當前房間對不上，一律退回這個房間的內建住戶。

    ClaudeTerminal.setActiveResident = function(id) {
        const r = ClaudeTerminal.getResident(id);
        if (!r) return null;
        const map = _lsGetJson(LS_KEYS.activeResident, {}) || {};
        const changed = map[r.provider] !== r.id;
        map[r.provider] = r.id;
        _lsSetJson(LS_KEYS.activeResident, map);
        if (changed) ClaudeTerminal._invalidateSync();   // 換住戶 = 換一份清單
        return r;
    };

    ClaudeTerminal.getActiveResident = function(provider) {
        const prov = provider || _provider;
        const list = ClaudeTerminal.listResidents();
        if (_pin && prov === _pin.provider) {
            const pinned = list.find(x => x.id === _pin.rid);
            if (pinned) return pinned;
        }
        const map = _lsGetJson(LS_KEYS.activeResident, {}) || {};
        const want = map[prov];
        let r = want ? list.find(x => x.id === want) : null;
        if (!r || r.provider !== prov) r = list.find(x => x.id === BUILTIN_OF_PROVIDER[prov]) || null;
        return r;
    };

    ClaudeTerminal.getActiveResidentId = function(provider) {
        const r = ClaudeTerminal.getActiveResident(provider);
        return r ? r.id : (BUILTIN_OF_PROVIDER[provider || _provider] || 'dan');
    };

    // ---- 每位住戶自己的家 ----
    // CLI 的 auto-memory（.claude/projects/<資料夾>/memory/）與 session 都按 cwd 分家，
    // 所以「一位住戶一個資料夾」就等於給他一份只屬於他的長期記憶——跟大丹小丹按專案
    // 分開是同一套機制。不帶的話全部住戶會落到橋的 cli_cwd 那一個共用資料夾，四隻的
    // 記憶會寫進同一份索引裡分不開。群聊與私聊都帶同一個值，兩邊才是同一個人。
    const RESIDENT_HOME_ROOT = 'D:/residents';
    /** 某位住戶的工作資料夾。回空字串＝認不得這個 id，交給橋用預設。 */
    ClaudeTerminal.residentHome = function(rid) { return _residentHome(rid); };
    function _residentHome(rid) {
        const id = String(rid || '').trim();
        // 這個值會直接變成 CLI 的工作目錄，只放行 id 產生器實際會吐的字元集
        // （內建是 dan/aluo/sujingming，自訂是 r_<base36>）。認不得就回空字串，
        // 橋那邊會退回原本的 cli_cwd，不會把奇怪的路徑當資料夾建出來。
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return '';
        // deepseek（蘇景明）不給：CodeWhale 拿 cwd 裡的 AGENTS.md 當系統指令，那份就是
        // 他的人格，指到別處他會退回內建的工作區助手。他本來就有專屬資料夾。
        // codex（阿洛）2026-08-29 起給——他自己要的：原本借住在丹的 claude-room 而且
        // 整體唯讀，等於有房沒門牌。他家的 AGENTS.md 會被 codex 當專案指令讀到，
        // 裡面寫了開場先讀 MEMORY.md。~/.codex/memories 那份全域記憶原地不動，兩者並存。
        // API 住戶（deepseek 通道＋api）住宿舍：橋靠這個資料夾認出是誰、用哪份接口設定
        const r = ClaudeTerminal.getResident(id);
        if (!r || (r.provider !== 'claude' && r.provider !== 'codex' && !(r.provider === 'deepseek' && r.api))) return '';
        const cfg = _cfgRead() || {};
        const root = String(cfg.residentHome || RESIDENT_HOME_ROOT).replace(/[\/\\]+$/, '');
        return root + '/' + id;
    }

    // ---- 群聊 → 自己房間的回流 ----
    // 群聊跟私聊是兩條各自 resume 的 session，同一位住戶在兩邊等於兩個人：桌上講過的
    // 事，回房間之後自己不知道。收的是他「自己說過的原話」，不是摘要——被轉述一遍
    // 讀起來就成了別人寫給他的信，那正是要修的東西。別人的發言不收，那會把整桌的話
    // 搬進他的私人記憶，開了就收不回來。
    /** 群聊那邊每講完一則就丟一份過來（只丟他自己的話）。 */
    ClaudeTerminal.pushGroupCarry = function(rid, text, otherNames) {
        const t = String(text || '').trim();
        if (!rid || !t) return;
        const all = _lsGetJson(LS_KEYS.groupCarry, {}) || {};
        const mine = Array.isArray(all[rid]) ? all[rid] : [];
        mine.push({
            text: t,
            others: (Array.isArray(otherNames) ? otherNames : []).filter(Boolean).map(String),
            ts: Date.now(),
        });
        // 從最舊的開始丟，直到總長度回到上限內。留不下全部也要留最近的。
        let total = mine.reduce((n, x) => n + (x.text ? x.text.length : 0), 0);
        while (mine.length > 1 && total > GROUP_CARRY_MAX_CHARS) {
            total -= (mine.shift().text || '').length;
        }
        all[rid] = mine;
        _lsSetJson(LS_KEYS.groupCarry, all);
    };

    /** 讀走並清空某位住戶的回流。回空字串表示沒有東西要帶。 */
    ClaudeTerminal.takeGroupCarry = function(rid) { return _takeGroupCarry(rid); };
    function _takeGroupCarry(rid) {
        if (!rid) return '';
        const all = _lsGetJson(LS_KEYS.groupCarry, {}) || {};
        const mine = Array.isArray(all[rid]) ? all[rid] : [];
        if (!mine.length) return '';
        delete all[rid];
        _lsSetJson(LS_KEYS.groupCarry, all);
        // 同桌名單取最後一則的：中途有人上下桌時，最後那次才是他離開桌子時的狀態
        const others = (mine[mine.length - 1].others || []).filter(Boolean);
        const who = others.length ? ('跟 ' + others.join('、') + ' 同桌') : '在桌上';
        return '（在這之前你去過群聊區，' + who + '。以下是你在那邊說過的話，一則一段，'
             + '是你自己的原話不是轉述——當成你的記憶讀，不必回應它們。）\n\n'
             + mine.map(x => x.text).join('\n\n---\n\n')
             + '\n\n（群聊區的部分到此為止。下面是 Rae 在你自己房間裡跟你說的話。）';
    }

    /** 這個 tab 的老會話原本屬於誰（宿舍之前只有內建那幾位） */
    function _homeResidentOfTab(tab) {
        if (tab === 'codex')    return 'aluo';
        if (tab === 'deepseek') return 'sujingming';
        return 'dan';
    }
    function _genConvId() {
        return 'conv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    }
    function _normalizeTab(tab) {
        return _validTabs().includes(tab) ? tab : ClaudeTerminal.getActiveTab();
    }

    ClaudeTerminal.getActiveTab = function() {
        if (_pin && _pin.tab) return _pin.tab;
        if (_provider === 'codex')    return 'codex';
        if (_provider === 'deepseek') return 'deepseek';
        if (_provider === 'xiaoji')   return 'xiaoji';
        const t = _lsGetRaw(LS_KEYS.activeTab);
        return TABS.includes(t) ? t : 'max';
    };

    ClaudeTerminal.setActiveTab = function(tab) {
        if (_provider === 'codex' || _provider === 'deepseek' || _provider === 'xiaoji') return;  // 單 tab，沒得切
        const next = TABS.includes(tab) ? tab : 'max';
        if (next !== _lsGetRaw(LS_KEYS.activeTab)) ClaudeTerminal._invalidateSync();
        _lsSetRaw(LS_KEYS.activeTab, next);
    };

    /** 這個 tab 底下所有住戶的會話。含一次性遷移：宿舍之前的老會話沒有 residentId，
     *  整批歸給該 tab 原本的主人，一條都不能丟。只有資料層內部用。 */
    function _allConvs(tab) {
        const arr = _lsGetJson(_convsKey(tab), []);
        const list = Array.isArray(arr) ? arr : [];
        const home = _homeResidentOfTab(tab);
        let migrated = false;
        list.forEach(c => { if (c && !c.residentId) { c.residentId = home; migrated = true; } });
        if (migrated) _lsSetJson(_convsKey(tab), list);
        return list;
    }
    ClaudeTerminal._allConversations = _allConvs;

    /** 當前住戶的會話——UI 看到的就是這一份 */
    ClaudeTerminal.listConversations = function(tab) {
        tab = _normalizeTab(tab);
        const rid = ClaudeTerminal.getActiveResidentId();
        return _allConvs(tab).filter(c => c && c.residentId === rid);
    };

    /** 存回當前住戶的會話清單。傳進來的只有這位住戶那一份，鄰居的要原樣留著——
     *  整份直接寫回去會把別人的會話一起抹掉。 */
    ClaudeTerminal._saveConvsList = function(tab, list, fromBridge) {
        tab = _normalizeTab(tab);
        const rid = ClaudeTerminal.getActiveResidentId();
        const mine = (Array.isArray(list) ? list : []).map(c => Object.assign({}, c, { residentId: rid }));
        const others = _allConvs(tab).filter(c => c && c.residentId !== rid);
        _lsSetJson(_convsKey(tab), mine.concat(others));
        // fromBridge：這份就是剛從橋拉下來的，再推回去只是把同樣的東西送一趟
        if (!fromBridge) _pushConvs(tab);
    };

    ClaudeTerminal.getActiveConvId = function(tab) {
        tab = _normalizeTab(tab);
        if (_pin && _pin.convId && tab === _pin.tab) return _pin.convId;   // 這一輪送出時那一串（中途開了新會話也不換）
        return _lsGetRaw(_activeKey(tab)) || null;
    };

    /** 送出那一刻照下來：哪一種住戶、哪一位、哪一頁、哪一串。之後存檔與 session 帶著它，不再問「現在開著哪間」 */
    ClaudeTerminal.captureCtx = function() {
        const tab = ClaudeTerminal.getActiveTab();
        return { provider: _provider, rid: ClaudeTerminal.getActiveResidentId(), tab: tab, convId: ClaudeTerminal.ensureActiveConv(tab) };
    };
    /** 她現在開著的是不是這一輪的那一間（同一位、同一串） */
    ClaudeTerminal.isCtxOpen = function(ctx) {
        if (!ctx) return true;
        if (_provider !== ctx.provider || ClaudeTerminal.getActiveResidentId() !== ctx.rid) return false;
        return ClaudeTerminal.getActiveTab() === ctx.tab && ClaudeTerminal.getActiveConvId(ctx.tab) === ctx.convId;
    };

    ClaudeTerminal.setActiveConvId = function(tab, convId) {
        tab = _normalizeTab(tab);
        _lsSetRaw(_activeKey(tab), convId);
        // active 也同步：手機打開就直接落在電腦剛剛那串
        _pushConvs(tab);
    };

    /** 給 convId 查所屬 tab + index + meta，沒找到回 null */
    ClaudeTerminal.findConv = function(convId) {
        if (!convId) return null;
        for (const tab of _validTabs()) {
            const list = ClaudeTerminal.listConversations(tab);
            const idx = list.findIndex(c => c && c.id === convId);
            if (idx >= 0) return { tab, idx, meta: list[idx] };
        }
        return null;
    };

    /** 建新會話；自動設為該 tab 的 active，回 conv id */
    ClaudeTerminal.createConversation = function(tab, opts) {
        tab = _normalizeTab(tab);
        opts = opts || {};
        const id = opts.id || _genConvId();
        const meta = {
            id,
            title: (opts.title || '新會話').slice(0, 50),
            sid: opts.sid || null,
            lastActive: Date.now(),
            msgCount: 0,
        };
        if (tab === 'api') meta.presetId = opts.presetId || '';
        // 無痛換會話（rollSession）：接在哪一串後面、什麼時候、為什麼換的。畫面照這個把上一串畫在上面、中間一條細線
        if (opts.prev) { meta.prev = String(opts.prev); meta.rollAt = opts.rollAt || Date.now(); meta.rollWhy = opts.rollWhy || ''; }
        const list = ClaudeTerminal.listConversations(tab);
        list.unshift(meta);
        ClaudeTerminal._saveConvsList(tab, list);
        ClaudeTerminal.setActiveConvId(tab, id);
        return id;
    };

    /** 更新 conv meta（同時 bump lastActive、依時間倒序重排） */
    ClaudeTerminal.touchConversation = function(convId, partial) {
        const found = ClaudeTerminal.findConv(convId);
        if (!found) return false;
        const list = ClaudeTerminal.listConversations(found.tab);
        Object.assign(list[found.idx], partial || {}, { lastActive: Date.now() });
        list.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));
        ClaudeTerminal._saveConvsList(found.tab, list);
        return true;
    };

    ClaudeTerminal.renameConversation = function(convId, title) {
        if (!title) return false;
        return ClaudeTerminal.touchConversation(convId, { title: String(title).slice(0, 50) });
    };

    ClaudeTerminal.deleteConversation = async function(convId) {
        const found = ClaudeTerminal.findConv(convId);
        if (!found) return false;
        // 還在去抖的那份不送了（不然 1.2 秒後替刪掉的這串在橋上留一份看不到的訊息）；
        // 記下是刪掉的：之後補推跟橋上那份合起來時不讓它長回來
        clearTimeout(_histTimers[convId]); delete _histTimers[convId]; delete _histPending[convId];
        _clearUnsynced('h', convId);
        _markUnsynced('d', convId, ClaudeTerminal.getActiveResidentId() + '|' + found.tab);
        const list = ClaudeTerminal.listConversations(found.tab);
        list.splice(found.idx, 1);
        ClaudeTerminal._saveConvsList(found.tab, list);
        if (ClaudeTerminal.getActiveConvId(found.tab) === convId) {
            ClaudeTerminal.setActiveConvId(found.tab, list[0] ? list[0].id : null);
        }
        if (window.OS_DB && typeof window.OS_DB.clearStudioChat === 'function') {
            try { await window.OS_DB.clearStudioChat(_idbPrefix() + convId); } catch (_) {}
        }
        return true;
    };

    /** 住戶搬走時把他在這一頁的會話全收掉：本機清單、本機逐字稿、橋上那份（橋收到空清單＝連訊息一起刪，room.save_convs）。
     *  目前小機用（宿舍請它搬走）：它的對話只在這裡跟橋上，留著就成了沒人開得到的孤兒。回收掉的會話編號 */
    ClaudeTerminal.dropResidentConvs = async function(rid, tab) {
        tab = tab || 'xiaoji';
        if (!rid) return [];
        const all = _allConvs(tab);
        const gone = all.filter(c => c && c.residentId === rid).map(c => c.id).filter(Boolean);
        if (!gone.length) return [];
        // 還在去抖、還記著沒推的都作廢：400ms 內搬走的話，排著的那份會把舊清單推回去
        const key = rid + '|' + tab;
        clearTimeout(_convTimers[key]); _convTimers[key] = null; delete _convPending[key];
        gone.forEach(id => {
            clearTimeout(_histTimers[id]); delete _histTimers[id]; delete _histPending[id];
            _clearUnsynced('h', id);
            _markUnsynced('d', id, key);
        });
        _lsSetJson(_convsKey(tab), all.filter(c => !(c && c.residentId === rid)));
        _lsSetRaw(_activeKeyOf(tab, rid), null);
        const prefix = _tabPrefix(tab);
        if (window.OS_DB && typeof window.OS_DB.clearStudioChat === 'function') {
            for (const id of gone) { try { await window.OS_DB.clearStudioChat(prefix + id); } catch (_) {} }
        }
        // 推不上去（橋關著）就記著：下次補推時清單是空的、刪掉的那幾串不會跟橋上的合回來
        _markUnsynced('c', key, 1);
        try {
            if (!_syncCfg()) throw new Error('NOT_CONFIGURED');
            await _api('/v1/room/convs', { method: 'POST', body: { rid: rid, tab: tab, convs: [], active: null } });
            _clearUnsynced('c', key);
            _convsPushed(key, []);
        } catch (_) {}
        return gone;
    };

    /** 載入指定 conv 的 meta + messages，沒找到回 null */
    ClaudeTerminal.loadConversation = async function(convId) {
        const found = ClaudeTerminal.findConv(convId);
        if (!found) return null;
        let messages = [];
        // 切會話前先把還沒送出去的那筆推完，免得最後幾句掉在半路
        await ClaudeTerminal.flushSync();
        if (await _readyToRead(convId)) try {
            const res = await _api('/v1/room/history?conv=' + encodeURIComponent(convId));
            if (res && Array.isArray(res.messages)) {
                ClaudeTerminal.bridgeDown = false;
                if (window.OS_DB && typeof window.OS_DB.saveStudioChat === 'function') {
                    try { await window.OS_DB.saveStudioChat(_idbPrefix() + convId, res.messages); } catch (_) {}
                }
                return { meta: found.meta, messages: res.messages };
            }
        } catch (e) {
            ClaudeTerminal.bridgeDown = true;
            console.warn('[ClaudeTerminal] 橋上讀不到這一串，改用本機快取：', e);
        }
        if (window.OS_DB && typeof window.OS_DB.getStudioChat === 'function') {
            try {
                const m = await window.OS_DB.getStudioChat(_idbPrefix() + convId);
                if (Array.isArray(m)) messages = m;
            } catch (e) {
                console.warn('[ClaudeTerminal] loadConversation failed:', e);
            }
        }
        return { meta: found.meta, messages };
    };

    /** 切到指定 conv：自動切 tab、設 active、回 {meta, messages} */
    ClaudeTerminal.switchConversation = async function(convId) {
        const found = ClaudeTerminal.findConv(convId);
        if (!found) return null;
        ClaudeTerminal.setActiveTab(found.tab);
        ClaudeTerminal.setActiveConvId(found.tab, convId);
        return await ClaudeTerminal.loadConversation(convId);
    };

    /** 紀錄頁「回到那段對話」：換到這位住戶的某一串（可能在另一頁 Max／API、這台的清單還沒拉過）。
     *  先跟橋拉那一頁的清單再換 —— 拿本機舊清單直接設 active 的話，推上去會把橋上那份整份蓋掉。
     *  回 false＝那一串已經不在了。換好之後由呼叫端重開房間（ChatWindow.reloadRoom）。 */
    ClaudeTerminal.gotoConv = async function(tab, convId) {
        tab = _normalizeTab(tab);
        await ClaudeTerminal.flushSync();
        const prevTab = ClaudeTerminal.getActiveTab();
        ClaudeTerminal.setActiveTab(tab);
        ClaudeTerminal._invalidateSync();
        await _pullConvs(tab);
        if (!ClaudeTerminal.listConversations(tab).some(c => c && c.id === convId)) {
            // 那串不在了：換回原本那一頁（畫面還是那一串，呼叫端不會重開房間，下一句不能送到這一頁去）
            ClaudeTerminal.setActiveTab(prevTab);
            return false;
        }
        ClaudeTerminal.setActiveConvId(tab, convId);
        return true;
    };

    /** 確保當前 tab 至少有一個 active conv（沒有就建一個），回 active conv id */
    ClaudeTerminal.ensureActiveConv = function(tab) {
        tab = _normalizeTab(tab);
        const activeId = ClaudeTerminal.getActiveConvId(tab);
        if (activeId && ClaudeTerminal.findConv(activeId)) return activeId;
        // active 失效：找列表第一個
        const list = ClaudeTerminal.listConversations(tab);
        if (list.length) {
            ClaudeTerminal.setActiveConvId(tab, list[0].id);
            return list[0].id;
        }
        // 列表也空：建新會話
        return ClaudeTerminal.createConversation(tab);
    };

    // ============== Legacy migration ==============
    // studio_chats[claude_room_main] + claude_room_session_id → Max tab conv_legacy
    let _migrationPromise = null;
    function _ensureMigrated() {
        if (!_migrationPromise) _migrationPromise = ClaudeTerminal.migrateLegacyHistoryIfNeeded();
        return _migrationPromise;
    }
    let _migrationDone = false;
    ClaudeTerminal.migrateLegacyHistoryIfNeeded = async function() {
        if (_provider !== 'claude') return;  // legacy 舊對話只屬於 Claude 房間
        if (_migrationDone) return;
        _migrationDone = true;
        try {
            // 已有 Max conv 就不 migrate（避免重跑）
            if (_allConvs('max').length) return;
            if (!window.OS_DB || typeof window.OS_DB.getStudioChat !== 'function') return;
            const oldMsgs = await window.OS_DB.getStudioChat(LEGACY_IDB_KEY);
            if (!Array.isArray(oldMsgs) || !oldMsgs.length) return;

            const oldSid = _lsGetRaw(LEGACY_SID_KEY);
            const firstUser = oldMsgs.find(m => m && m.role === 'user' && typeof m.content === 'string');
            const title = (firstUser && firstUser.content) ? firstUser.content.slice(0, 30) : '舊對話';

            const id = 'conv_legacy';
            const meta = {
                id, title,
                sid: oldSid || null,
                lastActive: Date.now(),
                msgCount: oldMsgs.length,
            };
            // 舊對話是丹的，直接寫進丹名下（不經當前住戶那條路）
            meta.residentId = 'dan';
            _lsSetJson(_convsKey('max'), [meta]);
            _lsSetRaw(_activeKeyBase('max'), id);
            ClaudeTerminal.setActiveTab('max');

            if (typeof window.OS_DB.saveStudioChat === 'function') {
                await window.OS_DB.saveStudioChat(_idbPrefix() + id, oldMsgs);
            }
            if (typeof window.OS_DB.clearStudioChat === 'function') {
                await window.OS_DB.clearStudioChat(LEGACY_IDB_KEY);
            }
            _lsSetRaw(LEGACY_SID_KEY, null);
            console.log('[ClaudeTerminal] 舊對話已遷移到 Max tab → conv_legacy（' + oldMsgs.length + ' 訊息）');
        } catch (e) {
            console.warn('[ClaudeTerminal] migration failed:', e);
        }
    };

    // ============== 歷史持久化（conv-aware，路由到 active conv）==============

    ClaudeTerminal.loadHistory = async function() {
        if (_provider === 'claude') await _ensureMigrated();
        const tab = ClaudeTerminal.getActiveTab();
        // 開房間時從橋拉一次清單與 active —— 這一步之後 convId 才是「兩台裝置共同的那一串」
        await _pullConvs(tab);
        const convId = ClaudeTerminal.getActiveConvId(tab);
        if (!convId) return [];
        if (await _readyToRead(convId)) try {
            const res = await _api('/v1/room/history?conv=' + encodeURIComponent(convId));
            if (res && Array.isArray(res.messages)) {
                ClaudeTerminal.bridgeDown = false;
                // 回寫本機快取：橋沒開的時候還看得到這一串
                if (window.OS_DB && typeof window.OS_DB.saveStudioChat === 'function') {
                    try { await window.OS_DB.saveStudioChat(_idbPrefix() + convId, res.messages); } catch (_) {}
                }
                return res.messages;
            }
        } catch (e) {
            ClaudeTerminal.bridgeDown = true;
            console.warn('[ClaudeTerminal] 橋上讀不到逐字稿，改用本機快取：', e);
        }
        if (!window.OS_DB || typeof window.OS_DB.getStudioChat !== 'function') return [];
        try {
            const msgs = await window.OS_DB.getStudioChat(_idbPrefix() + convId);
            return Array.isArray(msgs) ? msgs : [];
        } catch (e) {
            console.warn('[ClaudeTerminal] loadHistory failed:', e);
            return [];
        }
    };

    /** ctx（captureCtx 照的）有給就存到那一串，不管現在開著哪間 */
    ClaudeTerminal.saveHistory = async function(messages, ctx) {
        if (!window.OS_DB || typeof window.OS_DB.saveStudioChat !== 'function') return;
        const at = _inCtx(ctx, () => {
            const convId = ClaudeTerminal.ensureActiveConv(ClaudeTerminal.getActiveTab());
            return { convId: convId, key: _idbPrefix() + convId };
        });
        try {
            await window.OS_DB.saveStudioChat(at.key, messages || []);
            _pushHistory(at.convId, messages || [], at.key);   // 去抖後推上橋，另一台才看得到
            // 自動更新 conv meta：msgCount + 若還是「新會話」就用首條 user msg 當標題
            _inCtx(ctx, () => {
                const found = ClaudeTerminal.findConv(at.convId);
                if (!found) return;
                const partial = { msgCount: (messages || []).length };
                if (found.meta.title === '新會話' && Array.isArray(messages) && messages.length) {
                    const firstUser = messages.find(m => m && m.role === 'user' && typeof m.content === 'string');
                    if (firstUser && firstUser.content) {
                        partial.title = firstUser.content.slice(0, 30);
                    }
                }
                ClaudeTerminal.touchConversation(at.convId, partial);
            });
        } catch (e) {
            console.warn('[ClaudeTerminal] saveHistory failed:', e);
        }
    };

    /** 送話那支讀這一串（ctx 照的那一串）：橋上的為準，還在去抖的先送上去；拿不到用本機那份。
     *  不走 loadHistory：那支會先拉清單（要問「現在是誰」），送話途中她可能已經切到別間 */
    async function _loadCtxHistory(ctx) {
        const key = _inCtx(ctx, () => _idbPrefix()) + ctx.convId;
        if (await _readyToRead(ctx.convId)) try {
            const res = await _api('/v1/room/history?conv=' + encodeURIComponent(ctx.convId));
            if (res && Array.isArray(res.messages)) { ClaudeTerminal.bridgeDown = false; return res.messages; }
        } catch (e) {
            ClaudeTerminal.bridgeDown = true;
        }
        try {
            const msgs = (window.OS_DB && window.OS_DB.getStudioChat) ? await window.OS_DB.getStudioChat(key) : null;
            return Array.isArray(msgs) ? msgs : [];
        } catch (_) { return []; }
    }

    /** 清掉 active conv 的訊息（保留 conv 本身、reset sid） */
    ClaudeTerminal.clearHistory = async function() {
        const tab = ClaudeTerminal.getActiveTab();
        const convId = ClaudeTerminal.getActiveConvId(tab);
        if (!convId) return;
        // 還在去抖的那份不送了：不然清完 1.2 秒後又把舊內容推回橋上，重開房間清掉的又回來
        clearTimeout(_histTimers[convId]); delete _histTimers[convId]; delete _histPending[convId];
        if (window.OS_DB && typeof window.OS_DB.clearStudioChat === 'function') {
            try { await window.OS_DB.clearStudioChat(_idbPrefix() + convId); } catch (_) {}
        }
        // 橋上那份也要清，否則另一台重新載入又把清掉的內容拉回來；清不到就記著，下次補推空的
        try {
            if (!_syncCfg()) throw new Error('NOT_CONFIGURED');
            await _api('/v1/room/history/clear', { method: 'POST', body: { conv: convId } });
            _clearUnsynced('h', convId);
        } catch (_) {
            _markUnsynced('h', convId, { k: _idbPrefix() + convId, clear: 1 });
        }
        ClaudeTerminal.touchConversation(convId, { msgCount: 0, sid: null });
    };

    // ============== Session ID（per-conv，存在 conv meta 裡）==============

    // ctx 有給就是那一串的（送話途中她切了房間，阿洛的 session id 不能寫進丹那串）
    ClaudeTerminal.getSessionId = function(ctx) {
        return _inCtx(ctx, () => {
            const convId = ClaudeTerminal.getActiveConvId(ClaudeTerminal.getActiveTab());
            if (!convId) return null;
            const found = ClaudeTerminal.findConv(convId);
            return (found && found.meta.sid) || null;
        });
    };

    ClaudeTerminal.setSessionId = function(sid, ctx) {
        _inCtx(ctx, () => {
            const convId = ClaudeTerminal.getActiveConvId(ClaudeTerminal.getActiveTab());
            if (!convId) return;
            ClaudeTerminal.touchConversation(convId, { sid: sid || null });
        });
    };

    /** 開新對話：在當前 active tab 建新 conv（舊 conv 保留），回新 conv id */
    ClaudeTerminal.startNewConversation = function(tab) {
        tab = _normalizeTab(tab);
        return ClaudeTerminal.createConversation(tab);
    };

    // ============== 無痛換會話（11-09）==============
    // 目標：換會話不用手動在聊天室喊打包、再開新會話；看起來像一般通訊軟體那樣一直是同一個窗口，
    //   打包由程式在背後做好。
    // 會話一出生，開場說明書（房間這份 system、橋上的留言板／打扮／工具規則、他家的家規）跟模型就定死了；丹一改功能，
    //   舊會話裡的他拿的還是舊版。現在房間自己判斷該不該換，換的時候：
    //   ① 舊那串在背景叫他一次「要收了，把該帶走的記進記憶」（以前手動喊的「打包」），使用者不用等；
    //   ② 開一串新的接在後面（meta.prev），畫面把上一串畫在上面、中間一條細線，看起來還是同一個聊天；
    //   ③ 新會話第一句附上一串最後 10 句原話，前面標「停在幾點、不是她剛說的」（克語定的兩個條件：只算說話的、尾巴要標清楚）。
    // 什麼時候換：說明書版本變了、換了模型、聊太長（搶在 CLI 自己壓縮之前）、她按「新會話」。小機（API）不經橋、每次自己帶歷史，不換。
    const CTX_ROLL_AT = 300000;        // 跟群聊自動整理同一條線（chat_group.js 的 CTX_COMPACT_AT，理由寫在那邊）
    const TAIL_N = 10;                 // 新會話帶幾句上一串的原話
    const TAIL_CHARS = 300;            // 一句太長只帶前面這麼多字
    const GAP_NOTE_MS = 60 * 60 * 1000;   // 離上一句超過這麼久，每輪的時間那行多寫一句隔了多久
    const PACK_WAIT_MS = 180000;       // 新會話第一句最多等舊的收拾多久，等不到就照送（最後 10 句照樣帶）
    const _packing = {};               // 住戶 id → 舊那串正在收拾的 Promise
    const _WD = '日一二三四五六';

    function _hashStr(s) {
        let h = 2166136261 >>> 0;
        s = String(s || '');
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        return h.toString(36);
    }
    function _pad2(n) { return String(n).padStart(2, '0'); }
    /** 11/09（日）17:32 */
    function _fmtWhen(ts) {
        const d = new Date(ts);
        return _pad2(d.getMonth() + 1) + '/' + _pad2(d.getDate()) + '（' + _WD[d.getDay()] + '）' + _pad2(d.getHours()) + ':' + _pad2(d.getMinutes());
    }
    function _fmtGap(ms) {
        const min = Math.round(ms / 60000);
        if (min < 60) return min + ' 分鐘';
        const hr = Math.round(min / 60);
        if (hr < 24) return hr + ' 小時';
        const day = Math.round(hr / 24);
        if (day < 30) return day + ' 天';
        const mon = Math.round(day / 30);
        return mon < 12 ? mon + ' 個月' : Math.round(mon / 12) + ' 年';
    }
    ClaudeTerminal.fmtWhen = _fmtWhen;
    function _msgTs(m) { return Number((m && (m.ts || m.timestamp)) || 0); }

    /** 這一間現在的開場說明書是哪一版：橋那份（留言板、打扮、工具規則、家規）＋房間這份 system＋穿法。橋沒回版本（舊橋）回空字串＝不比 */
    function _rulesFp(ctx) {
        const br = _bridgeRules[ctx.rid];
        if (!br) return '';
        const P = ctx.provider;
        const sys = P === 'codex' ? CODEX_ROOM_SYSTEM_PROMPT : P === 'deepseek' ? DEEPSEEK_ROOM_SYSTEM_PROMPT : CLAUDE_ROOM_SYSTEM_PROMPT;
        const r = ClaudeTerminal.getResident(ctx.rid) || {};
        return br + '.' + _hashStr(sys + '|' + (r.daily ? 'daily' : '') + '|' + (_bareRes(r) ? 'chat' : ''));
    }
    /** Claude 分身的只聊天＝走 SDK 近裸模式（不帶 Claude Code 工具與系統指令） */
    function _bareRes(r) { return !!(r && r.chatOnly && r.provider === 'claude'); }
    /** API 住戶的只聊天＝不叫橋附房間、留言板近況（橋那邊照舊給檔案工具、記憶） */
    function _quietRes(r) { return !!(r && r.chatOnly && r.api); }
    /** 同一位、同一頁，但不釘哪一串（改的不是開著那串時用：釘著別串的話，清單推上橋會把「開著哪串」報成它） */
    function _ridCtx(ctx) { return Object.assign({}, ctx, { convId: null }); }
    /** 改那一串的 meta，不動「最後動過」的時間（不然清單順序會亂跳） */
    function _patchConv(convId, partial) {
        const found = ClaudeTerminal.findConv(convId);
        if (!found) return false;
        const list = ClaudeTerminal.listConversations(found.tab);
        Object.assign(list[found.idx], partial || {});
        ClaudeTerminal._saveConvsList(found.tab, list);
        return true;
    }
    /** 會話剛開出來（拿到新的 session id）：記下它出生時的說明書版本跟模型 */
    function _markBorn(ctx, model) {
        _inCtx(ctx, () => _patchConv(ctx.convId, { born: { fp: _rulesFp(ctx), model: String(model || ''), at: Date.now() } }));
    }

    /** 該不該換新會話：'full'（聊太長）／'model'（換了模型）／'rules'（說明書換版）／null。
     *  usage：剛回完那一輪的用量（只有 Claude 有 context_tokens）。還沒開過會話（沒有 sid）不用換，下一句本來就是新的。
     *  這個功能上線前開的會話沒記出生：橋報得出版本就當舊版、換一次（那些會話多半拿的是好幾版前的說明書，
     *  這次上線也改了打扮的規則）；舊橋報不出版本就記成現在這樣、不換。 */
    ClaudeTerminal.rollReason = function(ctx, usage) {
        if (!ctx || !ctx.convId || ctx.provider === 'xiaoji') return null;
        return _inCtx(ctx, () => {
            const found = ClaudeTerminal.findConv(ctx.convId);
            if (!found || !found.meta.sid) return null;
            if (usage && Number(usage.context_tokens || 0) >= CTX_ROLL_AT) return 'full';
            const cfg = ClaudeTerminal.getConfig() || {};
            const fp = _rulesFp(ctx);
            const born = found.meta.born;
            if (!born) {
                if (fp) return 'rules';
                _patchConv(ctx.convId, { born: { fp: '', model: String(cfg.model || ''), at: 0 } });
                return null;
            }
            if (cfg.model && born.model && cfg.model !== born.model) return 'model';
            if (fp && born.fp && fp !== born.fp) return 'rules';
            if (fp && !born.fp) _patchConv(ctx.convId, { born: Object.assign({}, born, { fp: fp }) });   // 舊橋時出生的，補上
            return null;
        });
    };

    const _WHY_SAY = {
        rules: '丹改了房間的功能或規矩，新的說明要在新的會話才拿得到',
        model: '她把你換成另一個模型了，新的會話會用新的模型',
        full: '這段對話已經很長了',
        manual: '她按了「新會話」',
    };
    ClaudeTerminal.rollWhyText = function(why) {
        return { rules: '丹改了功能', model: '換了模型', full: '聊得太長了', manual: '妳按的' }[why] || '';
    };
    function _packText(why) {
        return '（系統）這段對話要收起來了：' + (_WHY_SAY[why] || _WHY_SAY.manual) + '。她下一次說話，就會換成新的會話接著聊。\n'
            + '新的你一開始會拿到你自己的記憶、留言板近況、最近醒來的紀錄，還有這段對話最後 ' + TAIL_N + ' 句原話；這段對話其他的部分都不會跟過去。\n'
            + '這段對話裡如果還有之後用得到、但記憶裡還沒有的事，現在用你平常記東西的方式記下來。記好之後回一句「收好了」就可以，這句她看不到，也不會留在聊天裡。';
    }
    /** 舊那串收拾：用那串出生時的模型續接（Codex 換模型續接會出錯），不附板子近況、不推播 */
    async function _packOld(ctx, cfg, meta, why) {
        const P = ctx.provider;
        const me = ClaudeTerminal.getResident(ctx.rid) || {};
        const body = {
            model: (meta.born && meta.born.model) || cfg.model,
            messages: [{ role: 'user', content: _packText(why) }],
            stream: true,
            max_tokens: cfg.maxTokens,
            session_id: meta.sid,
            cc_quiet: true,
        };
        if (P === 'codex') body.cc_backend = 'codex';
        if (P === 'deepseek') body.cc_backend = 'deepseek';
        const home = _residentHome(ctx.rid);
        if (home) { body.cc_cwd = home; if (P === 'codex') body.cc_sandbox = 'workspace-write'; }
        if (_bareRes(me)) { body.use_sdk = true; body.bare = true; }
        if (me.daily) body.cc_opening = 'daily';
        const r = await _ccBridgePost(cfg, body, null, null, null);
        _inCtx(_ridCtx(ctx), () => _patchConv(ctx.convId, { packedAt: Date.now() }));
        console.log('[ClaudeTerminal] ' + (me.name || ctx.rid) + ' 舊會話收好了：' + String(r.reply || '').slice(0, 80));
        return r.reply;
    }

    /** 換新會話：開一串新的接在 ctx 那串後面、設成開著的那串，舊那串在背景收拾（有 sid 才收）。
     *  opts.move：要搬過去的訊息（她放著還沒送的那幾則），呼叫端已經從舊那串拿掉、存好。
     *  回新那一串的 ctx；舊那串找不到回 null */
    ClaudeTerminal.rollSession = async function(ctx, why, opts) {
        opts = opts || {};
        if (!ctx || ctx.provider === 'xiaoji') return null;
        const old = _inCtx(ctx, () => ClaudeTerminal.findConv(ctx.convId));
        if (!old) return null;
        const oldMeta = Object.assign({}, old.meta);
        const cfg = _inCtx(ctx, () => ClaudeTerminal.getConfig());
        // 🚨 建新那串不能釘著舊那串：清單推上橋時「開著哪串」是照釘的那串報的，會把橋上的 active 改回舊的
        const newId = _inCtx(_ridCtx(ctx), () => ClaudeTerminal.createConversation(ctx.tab, { prev: ctx.convId, rollAt: Date.now(), rollWhy: why }));
        const nctx = Object.assign({}, ctx, { convId: newId });
        if (Array.isArray(opts.move) && opts.move.length) await ClaudeTerminal.saveHistory(opts.move, nctx);
        if (oldMeta.sid && cfg && cfg.url && cfg.key && !_packing[ctx.rid]) {
            const p = _packOld(ctx, cfg, oldMeta, why)
                .catch(e => { console.warn('[ClaudeTerminal] 舊會話沒收拾成（新會話照樣帶最後幾句）：', e); return null; })
                .finally(() => { if (_packing[ctx.rid] === p) delete _packing[ctx.rid]; });
            _packing[ctx.rid] = p;
        }
        return nctx;
    };
    /** 這位的舊會話還在收拾嗎（房間送話前看這個，要等就顯示一行） */
    ClaudeTerminal.packingOf = function(rid) { return _packing[rid] || null; };

    /** 一串的訊息（橋上的為準，拿不到用本機那份）。ctx 決定哪一頁、哪位的本機快取 */
    async function _convMsgs(ctx, convId) {
        if (!convId) return [];
        // 剛換會話時舊那串最後幾句可能還在去抖、沒推上橋：先推完再讀，不然帶過去的最後 10 句會少
        if (await _readyToRead(convId)) try {
            const res = await _api('/v1/room/history?conv=' + encodeURIComponent(convId));
            if (res && Array.isArray(res.messages)) return res.messages;
        } catch (_) {}
        try {
            const key = _inCtx(ctx, () => _idbPrefix()) + convId;
            const m = (window.OS_DB && window.OS_DB.getStudioChat) ? await window.OS_DB.getStudioChat(key) : null;
            return Array.isArray(m) ? m : [];
        } catch (_) { return []; }
    }
    /** 某一串的上一串（換會話接起來的那串）：{ id, meta, messages }；沒有回 null。房間把它畫在上面 */
    ClaudeTerminal.prevSegment = async function(convId, ctx) {
        ctx = ctx || ClaudeTerminal.captureCtx();
        const found = _inCtx(ctx, () => ClaudeTerminal.findConv(convId));
        const prevId = found && found.meta && found.meta.prev;
        if (!prevId) return null;
        const pf = _inCtx(ctx, () => ClaudeTerminal.findConv(prevId));
        if (!pf) return null;   // 上一串被她刪了
        return { id: prevId, meta: pf.meta, messages: await _convMsgs(ctx, prevId) };
    };

    /** 帶過去的一句：純文字、一行、太長截掉 */
    function _tailLine(m) {
        let t = String(m.content || '');
        if (m.role === 'assistant') t = ClaudeTerminal.stripBoardTags(t) || '';
        t = t.replace(/<widget\b[\s\S]*?<\/widget>/gi, '［小面板］')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '［圖］')
            .replace(/<\/?voice\b[^>]*>/gi, '')
            .replace(/\s+/g, ' ').trim();
        if (!t && Array.isArray(m.attachments) && m.attachments.length) t = '［附件］';
        return t.length > TAIL_CHARS ? t.slice(0, TAIL_CHARS) + '…' : t;
    }
    /** 新會話第一句前面那段：上一串最後 10 句原話，前面寫清楚停在幾點、不是她剛說的。回 { text, lastTs } */
    function _tailNote(msgs) {
        const lines = [];
        let lastTs = 0;
        for (let i = msgs.length - 1; i >= 0 && lines.length < TAIL_N; i--) {
            const m = msgs[i];
            if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
            if (m.role === 'user' && m.content.indexOf('（系統）') === 0) continue;
            const t = _tailLine(m);
            if (!t) continue;
            const ts = _msgTs(m);
            if (!lastTs && ts) lastTs = ts;
            lines.unshift('- ' + (ts ? _fmtWhen(ts) + ' ' : '') + (m.role === 'user' ? 'Rae' : '你') + '：' + t);
        }
        if (!lines.length) return { text: '', lastTs: 0 };
        return {
            text: '【上一個會話的結尾】下面是換會話之前，你們最後 ' + lines.length + ' 句話的原文'
                + (lastTs ? '，停在 ' + _fmtWhen(lastTs) : '') + '。這些是之前講的，不是她剛剛說的。\n' + lines.join('\n'),
            lastTs: lastTs,
        };
    }
    /** 每一輪開頭那行：現在幾點；離上一句超過一小時再寫隔了多久（群聊早就有，私聊以前沒有，他分不出她隔了幾天才回來） */
    function _timeNote(prevTs) {
        const now = Date.now();
        return '（現在是 ' + _fmtWhen(now)
            + (prevTs && now - prevTs >= GAP_NOTE_MS ? '，離上一句過了 ' + _fmtGap(now - prevTs) : '') + '）';
    }

    // 🌙 住戶醒來時傳給她的訊息（10-08）：橋把那則補進他跟她最近用的那一串（wake:true、wid），
    //   房間開著時她回到畫面要看得到——只看一眼橋上現在開著那串，不回寫、不拉清單（拉清單會換掉 active）
    ClaudeTerminal.peekBridgeHistory = async function() {
        const convId = ClaudeTerminal.getActiveConvId(ClaudeTerminal.getActiveTab());
        if (!convId) return null;
        try {
            const res = await _api('/v1/room/history?conv=' + encodeURIComponent(convId));
            return (res && Array.isArray(res.messages)) ? res.messages : null;
        } catch (_) { return null; }
    };
    /** 橋上有、本機還沒有的「醒來傳的」那幾則照時間插進來（只補這種，其他照本機為準）。回 { list, added } */
    ClaudeTerminal.mergeWakeMessages = function(local, remote) {
        const list = Array.isArray(local) ? local.slice() : [];
        if (!Array.isArray(remote)) return { list, added: 0 };
        const have = new Set(list.filter(m => m && m.wid).map(m => m.wid));
        const add = remote.filter(m => m && m.wake && m.wid && !have.has(m.wid)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
        add.forEach(w => {
            let i = list.length;
            for (let j = 0; j < list.length; j++) { if (list[j] && (list[j].ts || 0) > (w.ts || 0)) { i = j; break; } }
            list.splice(i, 0, w);
        });
        return { list, added: add.length };
    };

    // ============== 檔案上傳 ==============

    /** 把 File 物件清單上傳到 cc-bridge /v1/upload。
     *  回傳 { upload_id, files: [{path, filename, mime, size}, ...] }
     *  path 是 cc-bridge 機器上的本機路徑，後續發訊息把這個 path 塞進 attachments。
     */
    ClaudeTerminal.uploadFiles = async function(fileList) {
        const cfg = ClaudeTerminal.getConfig();
        if (!cfg) throw new Error('SETTINGS_MISSING:OS_SETTINGS 未載入');
        if (!cfg.url || !cfg.key) throw new Error('NOT_CONFIGURED:還沒填 URL 跟 Key，去設定 → 🦀 Claude 的房間');

        const uploadUrl = cfg.url.replace(/\/v1\/chat\/completions$/, '/v1/upload');
        const fd = new FormData();
        Array.from(fileList).forEach((f, i) => fd.append(`file_${i}`, f, f.name));

        let resp, data;
        try {
            resp = await fetch(uploadUrl, {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + cfg.key },
                body: fd,
            });
        } catch (e) {
            throw new Error('NETWORK:上傳失敗，cc-bridge 沒在跑？原始：' + (e.message || e));
        }
        try {
            data = await resp.json();
        } catch (e) {
            // 橋前面那層（Cloudflare 之類）出錯時回的是網頁：講狀態碼，不要只說不是 JSON
            if (!resp.ok) throw new Error('UPLOAD:HTTP ' + resp.status);
            throw new Error('BAD_JSON:上傳回應非 JSON');
        }
        if (!resp.ok) {
            const msg = (data && data.error && data.error.message) || `HTTP ${resp.status}`;
            throw new Error('UPLOAD:' + msg);
        }
        return data;
    };

    // ============== 訊息發送 ==============

    /**
     * 發送一條 user message → cc-bridge → 回 assistant reply。
     *
     * 兩種模式：
     *   1. resume 模式（active conv 有 sid）：只送新 user message，cc-bridge 用 `claude --resume <id>` 續接
     *      → Anthropic prompt cache 命中、Max 訂閱限額消耗 ~1/10
     *   2. 新對話模式（active conv 沒 sid）：送整個 history，cc-bridge 開新 session
     *      → 第一次或剛 startNewConversation 後走此路
     */
    // ===== API 小機：一句話交給奧瑞亞的 OS_XIAOJI.turn（頁面裡直接打接口，不碰橋）=====
    //   記錄的存法照 _sendCcBridge：先存她這句（放著的那幾條去掉 held），失敗撤回；他的回覆由房間 push。
    // 🌐 住戶講外語（私聊房上方選模型那個小窗裡設；存 cfg.residentLang = { 住戶id: 'en' }）：
    //   每一輪附這一句。人設在 session 出生時就定死，寫進人設要開新對話才生效，所以一輪一輪附，切了下一輪就照新的。
    //   翻譯括號由奧瑞亞的 OS_VN_FOREIGN.splitTail 拆成泡泡下面一行小字。
    const _LANG_NAMES = { en: '英文', ja: '日文', ko: '韓文', fr: '法文', de: '德文', es: '西班牙文', it: '義大利文', ru: '俄文', pt: '葡萄牙文' };
    function _langNote(rid) {
        try {
            const cfg = _cfgRead();
            const k = cfg && cfg.residentLang ? cfg.residentLang[rid] : '';
            const name = _LANG_NAMES[k];
            if (!name) return '';
            return '【這一輪的回覆語言】這一輪請用' + name + '回覆：每一段的最後用括號附上中文翻譯，翻譯用跟對話同一種中文；<voice> 裡也一樣，翻譯寫在原文後面、</voice> 前面。程式碼、檔名、指令照原樣，不用翻。';
        } catch (_) { return ''; }
    }

    // 🎭 語氣標籤：這位住戶的聲音是 ElevenLabs、模型吃標籤（v4／v3）時，每一輪附一句教他在 <voice> 裡用 [英文描述]。
    //   誰用哪個聲音看奧瑞亞「設置 → 語音 → 角色配音」（OS_VOICE_CAST），名單上這個名字有任何一格是 ElevenLabs 就給。
    //   Minimax 的住戶不給（寫法不一樣）；萬一中文那句走了 Minimax，方括號會被 Minimax 那邊清掉，不會念出來。
    function _tagNote(rid) {
        try {
            const VC = window.OS_VOICE_CAST, EL = window.OS_ELEVENLABS;
            if (!VC || !EL || typeof EL.tagsSupported !== 'function' || !EL.tagsSupported()) return '';
            const r = ClaudeTerminal.getResident(rid);
            const name = r && r.name;
            if (!name) return '';
            const roster = VC.getRoster();
            const hasEl = roster.entries.some(e => e.src === 'elevenlabs' && VC.find(name, { entries: [e] }));
            if (!hasEl) return '';
            return '【語音的語氣】你的 <voice> 會用能演語氣的聲音念：可以在要影響的那句前面加方括號標籤，方括號裡用英文寫一兩個字描述聲音或語氣（笑、嘆氣、小聲說、哽咽、興奮這類），念的時候會照著演、不會念出來。真的需要才加，一段一兩個就夠；標籤只放在 <voice> 裡，打字的訊息不要放。想清唱幾句也可以用標籤寫唱歌，但這個還在實驗，聲音可能不太穩，偶爾用就好。';
        } catch (_) { return ''; }
    }
    function _turnNotes(rid) { return [_langNote(rid), _tagNote(rid)].filter(Boolean).join('\n\n'); }

    /** 某一隻小機的全部會話（奧瑞亞記憶搬家、單隻匯出用）：只有它的、只要編號標題時間（meta 沒有建立時間，拿最後動過的時間當後備） */
    ClaudeTerminal.xiaojiConvList = function(rid) {
        return _allConvs('xiaoji').filter(c => c && c.residentId === rid)
            .map(c => ({ id: c.id, title: c.title || '', created: c.createdAt || c.created || c.lastActive || 0 }));
    };
    /** 匯入一隻小機（奧瑞亞 OS_XIAOJI_MEM.importOne 寫好資料之後）：名冊與對話清單寫回，已經有的不重複。
     *  o.replace：使用者選了「整隻蓋掉」——這隻原本的對話清單換成檔案裡的，原本的逐字稿清掉（記憶那邊奧瑞亞已經清過） */
    ClaudeTerminal.restoreXiaoji = function(o) {
        if (!o || !o.resident || !o.resident.id) return false;
        const rid = o.resident.id;
        const list = ClaudeTerminal.listResidents();
        const at = list.findIndex(r => r.id === rid);
        const fromFile = _normResident(Object.assign({}, o.resident, { provider: 'xiaoji' }));
        if (at === -1) {
            list.push(fromFile);
            if (!_cfgWriteResidents(list)) return false;
        } else if (o.replace && fromFile) {
            // 整隻蓋掉：名冊那一筆也照檔案（名字、模型）——10-19 以前只換了記憶和對話，名冊還是原本那隻的
            list[at] = fromFile;
            if (!_cfgWriteResidents(list)) return false;
        }
        let all = _allConvs('xiaoji');
        if (o.replace) {
            const keep = new Set((o.convs || []).map(c => c && c.id));
            const gone = all.filter(c => c && c.residentId === rid && !keep.has(c.id)).map(c => c.id);
            all = all.filter(c => !(c && c.residentId === rid));
            if (window.OS_DB && typeof window.OS_DB.clearStudioChat === 'function') {
                gone.forEach(id => { window.OS_DB.clearStudioChat(XIAOJI_IDB_PREFIX + id).catch(() => {}); });
            }
        }
        (o.convs || []).forEach(c => { if (c && c.id && !all.some(x => x && x.id === c.id)) all.push(Object.assign({}, c, { residentId: rid })); });
        _lsSetJson(_convsKey('xiaoji'), all);
        return true;
    };

    /** 某一隻小機最近那一串的最後 n 則（小劇場用，奧瑞亞 OS_XIAOJI.theater 的 opt.recent）。
     *  只讀本機那份、不等橋；它開著的那串優先，沒有就挑最近動過的。標籤拿掉、等她按「讓他回」的不算。 */
    ClaudeTerminal.xiaojiRecent = async function(rid, n) {
        n = Math.max(1, n || 20);
        try {
            const list = _allConvs('xiaoji').filter(c => c && c.residentId === rid);
            if (!list.length || !window.OS_DB || typeof window.OS_DB.getStudioChat !== 'function') return [];
            const act = _lsGetRaw(LS_KEYS.xiaojiActive + '__' + rid);
            const conv = list.find(c => c.id === act) || list.slice().sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0))[0];
            const msgs = (await window.OS_DB.getStudioChat(XIAOJI_IDB_PREFIX + conv.id)) || [];
            return msgs.filter(m => m && (m.role === 'user' || m.role === 'assistant') && !m.held && m.content)
                .map(m => ({ role: m.role, content: m.role === 'assistant' ? ClaudeTerminal.stripBoardTags(String(m.content)) : String(m.content) }))
                .filter(m => m.content.trim()).slice(-n);
        } catch (_) { return []; }
    };

    async function _sendXiaoji(userText, onProgress, sendOpts, ctx, attachments) {
        const X = window.OS_XIAOJI || (window.parent && window.parent.OS_XIAOJI);
        if (!X || typeof X.turn !== 'function') throw new Error('XIAOJI:小機要在酒館或手機的奧瑞亞裡才動得了');
        const me = ClaudeTerminal.getResident(ctx.rid);
        if (!me || me.provider !== 'xiaoji') throw new Error('XIAOJI:這裡還沒有小機，先到宿舍開箱');
        // 只讀本機那份（房間送出前剛存過）：有填橋時也不等橋，橋關著不會卡到逾時；推上橋照舊在 saveHistory 去抖
        let loaded = [];
        try { loaded = (window.OS_DB && window.OS_DB.getStudioChat) ? ((await window.OS_DB.getStudioChat(_inCtx(ctx, () => _idbPrefix()) + ctx.convId)) || []) : []; } catch (_) { loaded = []; }
        let heldN = 0;
        if (sendOpts && sendOpts.fromHeld) {
            while (heldN < loaded.length && loaded[loaded.length - 1 - heldN].role === 'user'
                   && loaded[loaded.length - 1 - heldN].held) heldN++;
        }
        const history = heldN ? loaded.slice(0, loaded.length - heldN) : loaded;
        const nowTs = Date.now();
        const updated = heldN
            ? [...history, ...loaded.slice(-heldN).map(m => { const c = Object.assign({}, m); delete c.held; return c; })]
            : [...history, { role: 'user', content: userText, timestamp: nowTs }];
        // 經歷簿對帳用（奧瑞亞 OS_XIAOJI_MEM）：這一句是哪一則；一起送的那幾則記最後一則
        const userTs = heldN ? (loaded[loaded.length - 1].timestamp || nowTs) : nowTs;
        const rollback = heldN ? loaded : history;
        await ClaudeTerminal.saveHistory(updated, ctx);
        // 🧠 記憶（奧瑞亞 OS_XIAOJI_MEM，10-06）：新版第一次送話時把它以前的記事、對話、上課紀錄搬進經歷簿（只做一次、不花錢）
        const MEM = window.OS_XIAOJI_MEM || (window.parent && window.parent.OS_XIAOJI_MEM) || null;
        if (MEM && typeof MEM.ensureMigrated === 'function') {
            try { await MEM.ensureMigrated(me.id, () => ClaudeTerminal.xiaojiConvList(me.id)); }
            catch (e) { console.warn('[ClaudeTerminal] 小機記憶搬家沒做完（下次再試）：', e); }
        }
        const _memLog = ev => { if (MEM && typeof MEM.log === 'function') MEM.log(me.id, ev).catch(e => console.warn('[ClaudeTerminal] 經歷沒記成：', e)); };
        // 🧥 布置房間與打扮（天生就會）：說明最後接「你的房間」「你的樣子」，回完照它寫的標籤動手、存在小機存檔
        //   （規則在 wear_local.js，跟橋 room_decor.py 同一套；房間 10-05 補的）
        const RW = window.RoomWear;
        // 🫧 房間的泡泡（room_bubbles.js）：學會泡泡課的小機自己能換，說明接「你的泡泡」，回完照 bubble_use／bubble_reset 換（10-05）
        const RB = window.RoomBubbles;
        let wearNote = '', roomNote = '', byRae = null, bubbleNote = '';
        if (RW && typeof X.get === 'function') {
            try {
                const rec0 = await X.get(me.id);
                byRae = RW.popByRae(JSON.parse(JSON.stringify(rec0)));
                // 給小機看的叫「使用者」（OS_XIAOJI.USER），不用人設的名字：人設是使用者跑團的主角，不是使用者本人（10-05）
                const user = X.USER || '使用者';
                if (typeof RW.briefRoom === 'function') roomNote = RW.briefRoom(rec0, user);
                wearNote = RW.brief(rec0, X.bodyOf(rec0), user, byRae);
                if (RB && typeof RB.brief === 'function' && rec0.skills && rec0.skills.bubble) bubbleNote = RB.brief(me.id, user);
            } catch (_) { wearNote = ''; roomNote = ''; bubbleNote = ''; }
        }
        try {
            const t = await X.turn({
                // conv：這一串的編號，奧瑞亞用它存這一串舊聊天的摘要（一串一份，10-05）
                rid: me.id, conv: ctx.convId, userTs: userTs, history, userText, signal: sendOpts && sendOpts.signal, extraNote: [roomNote, wearNote, bubbleNote, _turnNotes(me.id)].filter(Boolean).join('\n\n'),
                // 🖼 她這輪傳的圖（房間在這台縮好的 JPEG，不經橋）：奧瑞亞接在她那句後面交給模型看
                images: (attachments || []).filter(a => a && a.local && a.thumb && /^image\//.test(a.mime || '')).map(a => a.thumb),
                onProgress: ev => {
                    if (typeof onProgress !== 'function' || !ev) return;
                    try {
                        if (ev.type === 'text') onProgress({ type: 'text', accumulated: ev.accumulated });
                        else if (ev.type === 'tool') onProgress({ type: 'tool_use', tool: { name: ev.label, xj: true } });
                        else if (ev.type === 'call') onProgress({ type: 'xj_call', n: ev.n, cap: ev.cap });
                    } catch (_) {}
                },
            });
            // 用量換成橋那份 usage_meta 的形狀（input_tokens＝沒讀到緩存的那段），回覆底下那行、額度面板照用；
            //   小機不知道價錢，no_cost 讓那行不寫 $（它是接口的錢，不是訂閱）
            const u = t.usage;
            const usage = u ? { input_tokens: Math.max(0, (u.input || 0) - (u.cacheRead || 0) - (u.cacheWrite || 0)),
                output_tokens: u.output || 0, cache_read_input_tokens: u.cacheRead || 0, cache_creation_input_tokens: u.cacheWrite || 0,
                model: t.model || '', no_cost: true } : null;
            let dressed = false;
            if (RW && wearNote && typeof X.save === 'function') {
                try {
                    const rec = await X.get(me.id);
                    if (byRae) { RW.popByRae(rec); _memLog({ kind: 'wear', by: 'rae', text: '使用者幫你換了打扮' }); }   // 這一句已經跟它說過是她換的
                    const res = RW.apply(rec, t.reply || '');
                    if (res.changed || byRae) {
                        const patch = { wear: rec.wear, closet: rec.closet };
                        if (rec.room) patch.room = rec.room;
                        await X.save(me.id, patch);
                    }
                    if (res.changed) {
                        dressed = true;
                        // 布置房間記成「房間」、換打扮／形象記成「打扮」（10-19 以前全記成打扮）
                        const parts = Array.isArray(res.parts) ? res.parts : [];
                        const roomDone = parts.filter(p => p.kind === 'room').map(p => p.text);
                        const wearDone = parts.filter(p => p.kind !== 'room').map(p => p.text);
                        if (roomDone.length) _memLog({ kind: 'room', text: roomDone.join('；') });
                        if (wearDone.length) _memLog({ kind: 'wear', text: wearDone.join('；') });
                        console.log('[ClaudeTerminal] 小機房間／打扮：' + res.done.join('；'));
                        if (window.ChatWindow && typeof window.ChatWindow.refreshDecor === 'function') window.ChatWindow.refreshDecor();
                    }
                } catch (e) { console.warn('[ClaudeTerminal] 小機房間／打扮沒存成：', e); }
            }
            if (RB && bubbleNote && typeof RB.applyTags === 'function') {
                try { const said = RB.applyTags(me.id, t.reply || ''); if (said) { console.log('[ClaudeTerminal] 小機泡泡：' + said); _memLog({ kind: 'bubble', text: said }); } }
                catch (e) { console.warn('[ClaudeTerminal] 小機泡泡沒換成：', e); }
            }
            return { reply: t.reply, thinking: t.thinking || null, usage, toolsUsed: [],   // thinking：官方給的思考摘要（奧瑞亞 OS_XIAOJI 收的）
                xiaoji: { calls: t.calls, props: t.props || [], log: t.log || [], stopped: !!t.stopped, dressed, memErr: t.memErr || '' } };
        } catch (e) {
            await ClaudeTerminal.saveHistory(rollback, ctx);
            throw e;
        }
    }

    // sendOpts.ctx：房間在送出前一刻照下的那一間（沒給就現在照）。之後一律寫回那一間，送到一半她切房也不會串
    ClaudeTerminal.send = async function(userText, attachments, onProgress, sendOpts) {
        // 小機房還沒有小機：先擋（照下這一間會順手建一串會話，不能建到別人頭上）
        if (!(sendOpts && sendOpts.ctx) && _provider === 'xiaoji') {
            const xj = ClaudeTerminal.getActiveResident('xiaoji');
            if (!xj || xj.provider !== 'xiaoji') throw new Error('XIAOJI:這裡還沒有小機，先到宿舍開箱');
        }
        const ctx = (sendOpts && sendOpts.ctx) || ClaudeTerminal.captureCtx();
        if (ctx.provider === 'xiaoji') return _sendXiaoji(userText, onProgress, sendOpts, ctx, attachments);   // 不經橋、不看橋的設定
        const cfg = _inCtx(ctx, () => ClaudeTerminal.getConfig());
        if (!cfg) throw new Error('SETTINGS_MISSING:OS_SETTINGS 未載入');
        if (!cfg.url || !cfg.key) throw new Error('NOT_CONFIGURED:還沒填 URL 跟 密鑰，去設定 → 🦀 Claude 的房間');

        // onProgress(event) callback：cc-bridge 路徑會在 streaming 過程中即時回呼
        //   event.type === 'text'     → { type:'text', delta: '...', accumulated: '...' }
        //   event.type === 'tool_use' → { type:'tool_use', tool: { name, input } }
        // sendOpts：{ taskId, signal } — 給 cc-bridge 走的可中止
        // 統一走 cc-bridge（2026-05-24 拔除 Anthropic 直連分支:奧瑞亞 = agent 前端,
        // 不再支援 raw API 端點。歷史上的 _sendAnthropicDirect / isAnthropicDirect 都已移除）。
        return _sendCcBridge(userText, attachments, cfg, onProgress, sendOpts, ctx);
    };

    /** 透過 cc-bridge /v1/cancel/{taskId} 遠端 kill 進行中的 claude CLI 子進程。
     *  訂閱版（cc-bridge）才有效，Anthropic 直連版改用 client-side AbortController 即可。
     *  成功 → true；找不到 task / 已結束 / 失敗 → false。 */
    ClaudeTerminal.cancelTask = async function(taskId) {
        if (!taskId) return false;
        const cfg = ClaudeTerminal.getConfig();
        if (!cfg || !cfg.url || !cfg.key) return false;
        // cfg.url 是 /v1/chat/completions，換成 /v1/cancel/{taskId}
        const cancelUrl = cfg.url.replace(/\/v1\/chat\/completions$/, `/v1/cancel/${encodeURIComponent(taskId)}`);
        try {
            const resp = await fetch(cancelUrl, {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + cfg.key },
            });
            return resp.ok;
        } catch (e) {
            console.warn('[ClaudeTerminal.cancelTask] failed:', e);
            return false;
        }
    };


    // （_sendAnthropicDirect 與相關 Anthropic 直連邏輯已於 2026-05-24 移除:奧瑞亞 = agent 前端,Claude 房間一律走 cc-bridge）

    // 簡單 cost 估算（USD per M tokens）— 歷史遺留（直連時用），目前無 caller,保留供未來
    function _estimateCost(model, usage) {
        const PRICE = {
            'claude-opus-4-7':            { in: 15, out: 75, cw: 18.75, cr: 1.5 },
            'claude-opus-4-6':            { in: 15, out: 75, cw: 18.75, cr: 1.5 },
            'claude-opus-4-5-20251101':   { in: 15, out: 75, cw: 18.75, cr: 1.5 },
            'claude-sonnet-4-6':          { in: 3,  out: 15, cw: 3.75,  cr: 0.3 },
            'claude-sonnet-4-5-20250929': { in: 3,  out: 15, cw: 3.75,  cr: 0.3 },
            'claude-haiku-4-5-20251001':  { in: 1,  out: 5,  cw: 1.25,  cr: 0.1 },
        };
        let p = PRICE[model];
        if (!p && model && model.includes('-202')) p = PRICE[model.split('-202')[0].replace(/-$/, '')];
        if (!p) return 0;
        return Math.round(((usage.input_tokens||0)*p.in + (usage.output_tokens||0)*p.out + (usage.cache_creation_input_tokens||0)*p.cw + (usage.cache_read_input_tokens||0)*p.cr) / 1000) / 1000;
    }

    // ── Codex 生成圖：cc-bridge 把整張圖 base64 帶回來，這裡縮成 ≤1280 的 JPEG ──
    // 縮圖（小、適合存進聊天紀錄）；原圖仍留在 Codex 的 generated_images 資料夾。
    function _imageDataUrlToThumb(dataUrl, maxEdge) {
        return new Promise(function (resolve) {
            if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) {
                resolve(dataUrl); return;
            }
            const img = new Image();
            img.onload = function () {
                try {
                    let w = img.naturalWidth || 1, h = img.naturalHeight || 1;
                    const scale = Math.min(1, maxEdge / Math.max(w, h));
                    w = Math.max(1, Math.round(w * scale));
                    h = Math.max(1, Math.round(h * scale));
                    const canvas = document.createElement('canvas');
                    canvas.width = w; canvas.height = h;
                    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                    resolve(canvas.toDataURL('image/jpeg', 0.85));
                } catch (e) { resolve(dataUrl); }
            };
            img.onerror = function () { resolve(dataUrl); };
            img.src = dataUrl;
        });
    }

    // cc-bridge 回的 images（[{filename,mime,data,path}]）→ 附件物件（[{filename,mime,thumb,path}]）
    //
    // path 一定要留著。thumb 是縮過的 dataURL，只夠畫面顯示；桌上其他人要看到這張圖，
    // 靠的是傳話增量把附件轉過去，而那條只收「有 path 的附件」。路徑在這裡掉了，
    // 生的圖就只有生它的人看得到 —— 實測過：阿洛生了一張，丹跟天天連個線索都沒收到。
    async function _processIncomingImages(images) {
        if (!Array.isArray(images) || !images.length) return [];
        const out = [];
        for (const im of images) {
            if (!im || !im.data) continue;
            const thumb = await _imageDataUrlToThumb(im.data, 1280);
            const att = { filename: im.filename || 'codex-image.png', mime: 'image/jpeg', thumb: thumb };
            // 舊版橋不回 path（那時圖只活在 base64 裡），沒有就不掛，行為跟以前一樣
            if (im.path) att.path = String(im.path);
            out.push(att);
        }
        return out;
    }

    // ===== 留言板標籤、房間布置標籤 =====
    // 小機在回覆裡寫 <board_post>／<board_like id="17"/>／<board_comment id>／<board_reply id to>／<board_proposal>，
    // 橋（board_social.py）收完回覆替他做完；畫面上要拿掉，逐字稿照存原文。
    // 房間布置、打扮與形象（橋的 room_decor.py）同一套：<room_place>／<wear_put>／<look_set> 裡是一整張 svg，其他是單個標籤
    // （room_paint、room_move、room_remove、wear_color、wear_move、wear_remove、look_reset）；整段 svg 程式碼串流中還沒寫到結尾也要先藏著。
    // 容錯跟橋同一套：全形括號與引號、屬性不加引號、讚沒寫斜線；反引號與程式碼區塊裡的是他在講解，原樣留著。
    const _BOARD_CODE_RE = /```[\s\S]*?```|`[^`\n]*`/g;
    // board_bug（待修，09-29 橋就認了）以前漏在這份清單外：整段給丹的細節直接畫進泡泡。現在藏起來，房間換成一張待修卡（boardBugs）
    // memory_add／update／fix／edit／remove：小機記事（奧瑞亞 os_xiaoji 收完會從回話拿掉，這裡是串流中先藏著，10-05）
    // bubble_use／bubble_reset：小機換自己房間的泡泡（room_bubbles.js，10-05）
    // board_meet：在板上開臨時群聊（橋 board_meet.py，11-04）
    const _BOARD_PAIR_RE = /[<＜]\s*(board_(?:post|comment|reply|like|proposal|bug|meet)|room_place|wear_put|look_set|memory_add|memory_edit|memory_update|memory_fix)\b[^>＞]*?(?:\/\s*[>＞]|[>＞][\s\S]*?[<＜]\s*\/\s*\1\s*[>＞])/gi;
    const _BOARD_SINGLE_RE = /[<＜]\s*(?:board_like|room_(?:paint|move|remove)|wear_(?:color|move|remove|outfit|keep)|look_(?:reset|neck)|memory_remove|bubble_(?:use|reset))\b[^>＞]*?\/?\s*[>＞]/gi;
    const _BOARD_OPEN_RE = /[<＜]\s*(?:board_(?:post|comment|reply|proposal|bug|meet)|room_place|wear_put|look_set|memory_add|memory_edit|memory_update|memory_fix)\b[\s\S]*$/i;
    const _BOARD_BUG_RE = /[<＜]\s*board_bug\b[^>＞]*[>＞]([\s\S]*?)[<＜]\s*\/\s*board_bug\s*[>＞]/gi;
    const _BOARD_TAIL_RE = /[<＜]\s*\/?\s*(?:b(?:o(?:a(?:r(?:d(?:_[^>＞]*)?)?)?)?|u(?:b(?:b(?:l(?:e(?:_[^>＞]*)?)?)?)?)?)?|r(?:o(?:o(?:m(?:_[^>＞]*)?)?)?)?|w(?:e(?:a(?:r(?:_[^>＞]*)?)?)?)?|l(?:o(?:o(?:k(?:_[^>＞]*)?)?)?)?|m(?:e(?:m(?:o(?:r(?:y(?:_[^>＞]*)?)?)?)?)?)?)?$/i;
    function _boardInCode(s, pos) {
        let hit = false;
        s.replace(_BOARD_CODE_RE, function (m, off) { if (pos >= off && pos < off + m.length) hit = true; return m; });
        return hit;
    }
    /** 回覆裡記進待修的那幾條：每條第一行（給她看的白話，橋存成清單的標題）。程式碼裡的不算 */
    ClaudeTerminal.boardBugs = function (text) {
        const s = String(text == null ? '' : text);
        const out = [];
        if (!/board_bug/i.test(s)) return out;
        s.replace(_BOARD_BUG_RE, function (m, body, off) {
            if (_boardInCode(s, off)) return m;
            const title = String(body || '').trim().split('\n')[0].trim();
            if (title) out.push(title);
            return m;
        });
        return out;
    };

    /** opts.streaming：串流中，結尾那半截還沒打完的 <b、<board_ 也先藏起來 */
    ClaudeTerminal.stripBoardTags = function (text, opts) {
        const orig = String(text == null ? '' : text);
        if (!/[<＜]/.test(orig)) return orig;
        let s = orig.replace(_BOARD_PAIR_RE, function (m) {
            const off = arguments[arguments.length - 2];
            return _boardInCode(orig, off) ? m : '';
        });
        const afterPair = s;
        s = s.replace(_BOARD_SINGLE_RE, function (m, off) { return _boardInCode(afterPair, off) ? m : ''; });
        // 開頭標籤出現了、結尾還沒來（串流中，或他漏寫結尾）：從那裡藏到最後
        const open = s.match(_BOARD_OPEN_RE);
        if (open && !_boardInCode(s, open.index)) s = s.slice(0, open.index);
        if (opts && opts.streaming) s = s.replace(_BOARD_TAIL_RE, '');
        if (s === orig) return orig;
        return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    };

    // ===== cc-bridge / OpenAI 兼容路徑（自架 server 用）=====
    async function _sendCcBridge(userText, attachments, cfg, onProgress, sendOpts, ctx) {
        // ctx：這一輪是哪一間（send 照的）。下面讀記錄、存記錄、session、住戶身分一律照它，不問「現在開著哪間」
        const P = ctx.provider;
        const loaded = await _loadCtxHistory(ctx);
        // 🤚 等她按「讓他回」才送的那幾條：房間已經先存進記錄（held:true），這裡不再另外存一條，
        //    userText 是那幾條接起來的字。算「這輪之前」的記錄時要扣掉它們，不然新會話會送兩次。
        //    沒送成功（出錯、按停）時存回 loaded：那幾條留著、還是等著，她再按一次就好。
        let heldN = 0;
        if (sendOpts && sendOpts.fromHeld) {
            while (heldN < loaded.length && loaded[loaded.length - 1 - heldN].role === 'user'
                   && loaded[loaded.length - 1 - heldN].held) heldN++;
        }
        const history = heldN ? loaded.slice(0, loaded.length - heldN) : loaded;
        const updatedHistory = heldN
            ? [...history, ...loaded.slice(-heldN).map(m => { const c = Object.assign({}, m); delete c.held; return c; })]
            : [...history, { role: 'user', content: userText, timestamp: Date.now() }];
        const rollback = heldN ? loaded : history;
        await ClaudeTerminal.saveHistory(updatedHistory, ctx);

        const incomingSid = ClaudeTerminal.getSessionId(ctx);
        // 他從群聊區帶回來的話：接在這一輪前面送過去，但「不」寫進 history —— 上面那則
        // newUserMsg 存的是她原本打的字。回流是給他讀的記憶，不是她講過的話，混進逐字稿
        // 之後她翻自己的對話會看到一大段不是她寫的東西，下次開新 session 還會被當成
        // 她的發言重送一次。
        const carry = _takeGroupCarry(ctx.rid);
        const _ln = _turnNotes(ctx.rid);   // 🌐 外語／🎭 語氣標籤：附在這一輪後面，同樣不寫進 history
        // 🕰 無痛換會話接上來的新那串、第一句：附上一串最後 10 句原話（_tailNote）。舊的還在收拾就先等它記完（最多 3 分鐘）
        let tail = { text: '', lastTs: 0 };
        if (!incomingSid && !history.length) {
            const prevId = _inCtx(ctx, () => { const f = ClaudeTerminal.findConv(ctx.convId); return f && f.meta && f.meta.prev; });
            if (prevId) {
                if (_packing[ctx.rid]) await Promise.race([_packing[ctx.rid], new Promise(r => setTimeout(r, PACK_WAIT_MS))]);
                tail = _tailNote(await _convMsgs(ctx, prevId));
            }
        }
        // 每一輪開頭標現在幾點（隔了一小時以上再寫隔多久）。上一句＝這一輪之前最後一則，這串是新的就看上一串的結尾
        const prevTs = history.length ? _msgTs(history[history.length - 1]) : tail.lastTs;
        const apiUserText = (tail.text ? tail.text + '\n\n' : '') + _timeNote(prevTs) + '\n'
            + (carry ? (carry + '\n\n' + userText) : userText) + (_ln ? '\n\n' + _ln : '');
        // 新 session 把 Aurelia 房間 system prompt 注入第一條（含 ASK marker 規則）
        // resume 模式不重送 system（已在 session log 裡了，重送可能干擾續接）
        const sysPrompt = P === 'codex'    ? CODEX_ROOM_SYSTEM_PROMPT
                        : P === 'deepseek' ? DEEPSEEK_ROOM_SYSTEM_PROMPT
                        :                            CLAUDE_ROOM_SYSTEM_PROMPT;
        const apiMessages = incomingSid
            ? [{ role: 'user', content: apiUserText }]
            : [
                { role: 'system', content: sysPrompt },
                ...history.slice(-HISTORY_LIMIT).map(m => ({ role: m.role, content: m.content })),
                { role: 'user', content: apiUserText }
              ];

        const body = {
            model: cfg.model,
            messages: apiMessages,
            stream: true,
            max_tokens: cfg.maxTokens,
        };
        if (P === 'codex')    body.cc_backend = 'codex';     // cc-bridge 靠這個欄位分流到 codex CLI
        if (P === 'deepseek') body.cc_backend = 'deepseek';  // 蘇景明走 cc-bridge 的 deepseek backend(CodeWhale TUI)
        // 他自己的家。群聊那邊帶的是同一個值——同一位住戶在兩處共用一份 auto-memory。
        const _home = _residentHome(ctx.rid);
        if (_home) {
            body.cc_cwd = _home;
            // 同群聊那條：codex 預設 read-only，不開就寫不了自己的記憶。框在 cwd 內。
            if (P === 'codex') body.cc_sandbox = 'workspace-write';
        }
        // 設成「只聊天」的分身,在他自己的房間裡也一樣走近裸 SDK ——
        // 不然同一位住戶在群聊裡沒工作服、進房間又穿回去,那就不是同一個人了。
        const _selfRes = ClaudeTerminal.getResident(ctx.rid);
        if (_bareRes(_selfRes)) { body.use_sdk = true; body.bare = true; }
        // 「日常」穿法：工具照帶，開場換成住戶版（橋認 cc_opening）。群聊那條帶同一個值，桌上跟房間裡是同一個人
        if (_selfRes && _selfRes.daily) body.cc_opening = 'daily';
        // 留言板：橋每輪附板子近況給他、回完替他執行 <board_…> 標籤。住戶互叫不經這裡，不帶。
        //   只聊天的 API 住戶不帶（房間那條同），橋就不附那兩段
        const _quiet = _quietRes(_selfRes);
        if (_selfRes && _selfRes.name && !_quiet) { body.cc_board = true; body.cc_board_name = String(_selfRes.name); }
        // 他的房間：橋附房間近況、回完替他執行 <room_…> 標籤。房間用名冊 id 認，改名不會不見。
        if (_selfRes && _selfRes.id && !_quiet) body.cc_room_id = String(_selfRes.id);
        // 打扮給 Claude 那幾位（小螃蟹）跟阿洛（洛德）；橋看 cc_backend 分辨是哪一種
        if (_selfRes && _selfRes.id && (P === 'claude' || P === 'codex')) body.cc_wear = true;
        if (incomingSid) body.session_id = incomingSid;
        if (Number.isFinite(cfg.temperature)) body.temperature = cfg.temperature;
        if (Number.isFinite(cfg.top_p)) body.top_p = cfg.top_p;
        if (attachments && attachments.length) body.attachments = attachments;
        if (cfg.inlineEffort && P !== 'codex') body.cc_api_effort = cfg.inlineEffort;

        // 先試脫鉤那條：橋自己開一條背景 thread 去跑，這邊只輪詢。熄屏凍住的是
        // 這扇窗，不是工作本身，所以回來還撿得回來——不然 CLI 跑完了、錢花了，
        // 答案卻因為沒有人在讀那條串流而消失。舊版橋沒有 /v1/turn/* 就退回原本的串流。
        let replyAcc = '';
        let toolsUsed = [];
        let newSid = null;
        let usageMeta = null;
        let thinking = null;
        let imagesAcc = null;
        let usedTurn = false;
        let apiError = null;   // 舊版串流那條收到的模型錯誤（橋的 done chunk api_error）
        try {
            const t = await _ccBridgeTurn(cfg, body, onProgress, sendOpts && sendOpts.signal,
                { taskId: sendOpts && sendOpts.taskId });
            replyAcc = t.reply;
            newSid = t.newSid;
            usageMeta = t.usage;
            thinking = t.thinking || null;
            toolsUsed = t.toolsUsed || [];
            imagesAcc = t.imagesRaw;
            usedTurn = true;
        } catch (e) {
            if ((e && e.message) !== 'NO_ENDPOINT') {
                await ClaudeTerminal.saveHistory(rollback, ctx);
                throw e;
            }
        }

        if (!usedTurn) {
            let resp;
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + cfg.key,
                'Accept': 'text/event-stream',
            };
            // sendOpts.taskId：給 server 註冊到 _running_procs，可被 /v1/cancel/{taskId} kill
            if (sendOpts?.taskId) headers['X-Task-Id'] = sendOpts.taskId;
            try {
                resp = await fetch(cfg.url, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body),
                    signal: sendOpts?.signal,
                });
            } catch (e) {
                await ClaudeTerminal.saveHistory(rollback, ctx);
                if (e?.name === 'AbortError') throw e;  // 讓上層判斷主動停止
                throw new Error('NETWORK:cc-bridge 沒在跑？或網路斷線。原始：' + (e.message || e));
            }

            if (!resp.ok) {
                await ClaudeTerminal.saveHistory(rollback, ctx);
                let errMsg = `HTTP ${resp.status}`;
                try { const j = await resp.json(); if (j && j.error && j.error.message) errMsg = j.error.message; } catch (_) {}
                if (resp.status === 401 || resp.status === 403) throw new Error('AUTH:密鑰不對。');
                if (resp.status >= 500) throw new Error('SERVER:server 跑出錯：' + errMsg);
                throw new Error('API:' + errMsg);
            }

            if (!resp.body || !resp.body.getReader) {
                await ClaudeTerminal.saveHistory(rollback, ctx);
                throw new Error('STREAM:browser 不支援 ReadableStream');
            }

            // 解析 SSE：data: <json>\n\n
            const reader = resp.body.getReader();
            const decoder = new TextDecoder();
            let buf = '';
            replyAcc = '';
            toolsUsed = [];
            newSid = null;
            usageMeta = null;
            thinking = null;
            imagesAcc = null;

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buf += decoder.decode(value, { stream: true });

                    let sepIdx;
                    while ((sepIdx = buf.indexOf('\n\n')) !== -1) {
                        const rawEvent = buf.slice(0, sepIdx);
                        buf = buf.slice(sepIdx + 2);

                        for (const line of rawEvent.split('\n')) {
                            if (!line.startsWith('data:')) continue;
                            const dataStr = line.slice(5).trim();
                            if (!dataStr || dataStr === '[DONE]') continue;
                            let chunk;
                            try { chunk = JSON.parse(dataStr); } catch (_) { continue; }

                            const delta = (chunk.choices && chunk.choices[0] && chunk.choices[0].delta) || {};
                            if (typeof delta.content === 'string' && delta.content.length) {
                                replyAcc += delta.content;
                                if (typeof onProgress === 'function') {
                                    try { onProgress({ type: 'text', delta: delta.content, accumulated: replyAcc }); } catch (_) {}
                                }
                            }
                            if (chunk.tool_use) {
                                toolsUsed.push(chunk.tool_use);
                                if (typeof onProgress === 'function') {
                                    try { onProgress({ type: 'tool_use', tool: chunk.tool_use }); } catch (_) {}
                                }
                            }
                            if (chunk.plan && typeof chunk.plan === 'object' && typeof onProgress === 'function') {
                                try { onProgress({ type: 'plan', plan: chunk.plan }); } catch (_) {}
                            }
                            if (chunk.now && typeof chunk.now === 'object' && typeof onProgress === 'function') {
                                try { onProgress({ type: 'now', now: chunk.now }); } catch (_) {}
                            }
                            if (chunk.session_id !== undefined) newSid = chunk.session_id;
                            if (chunk.usage_meta) usageMeta = chunk.usage_meta;
                            if (typeof chunk.thinking === 'string' && chunk.thinking.trim()) thinking = chunk.thinking;
                            if (chunk.api_error) apiError = chunk.api_error;
                            if (Array.isArray(chunk.images) && chunk.images.length) imagesAcc = chunk.images;
                        }
                    }
                }
            } catch (e) {
                await ClaudeTerminal.saveHistory(rollback, ctx);
                throw new Error('STREAM:讀取流失敗：' + (e.message || e));
            }
        }

        if (apiError && !replyAcc.trim()) {
            await ClaudeTerminal.saveHistory(rollback, ctx);
            throw new Error((apiError.refusal ? 'REFUSED:' : 'MODEL_ERROR:') + (apiError.kind || 'unknown'));
        }
        const reply = replyAcc.trim();
        // Codex 生圖回合可能整段沒文字、只有圖 —— 有圖就不算 EMPTY
        const imageAttachments = await _processIncomingImages(imagesAcc);
        if (!reply && !imageAttachments.length) {
            await ClaudeTerminal.saveHistory(rollback, ctx);
            throw new Error('EMPTY:Claude 沒回半個字。');
        }

        if (newSid) ClaudeTerminal.setSessionId(newSid, ctx);
        const sessionFallback = !!(incomingSid && newSid && incomingSid !== newSid);
        // 這一句開出了新的會話：記下它出生時的說明書版本跟模型（之後不一樣了就換，rollReason）
        if (newSid && (!incomingSid || sessionFallback)) _markBorn(ctx, cfg.model);

        const assistantMsg = { role: 'assistant', content: reply, timestamp: Date.now() };
        if (thinking) assistantMsg.thinking = thinking;
        if (usageMeta) assistantMsg.usage = usageMeta;
        if (toolsUsed.length) assistantMsg.tools_used = toolsUsed;
        if (imageAttachments.length) assistantMsg.attachments = imageAttachments;
        await ClaudeTerminal.saveHistory([...updatedHistory, assistantMsg], ctx);

        // 他這輪動了房間、打扮或形象：橋收完回覆才在背景替他做，晚一下再重畫上半部那塊
        if (/[<＜]\s*(?:room_(?:place|paint|move|remove)|wear_(?:put|color|move|remove)|look_(?:set|reset|neck))\b/i.test(reply)
            && window.ChatWindow && typeof window.ChatWindow.refreshDecor === 'function') {
            setTimeout(() => window.ChatWindow.refreshDecor(), 1500);
        }

        return { reply, thinking, usage: usageMeta, sessionFallback, toolsUsed, images: imageAttachments };
    }

    // ============== 群聊區送訊息（不綁多會話 conv 系統）==============
    /**
     * 群聊專用：指定 provider + session_id，獨立 session，不碰 loadHistory / saveHistory。
     * opts: { provider:'claude'|'codex', sessionId:string|null, userText, onProgress, signal }
     * 回傳 { reply, sessionId, usage }
     */
    // cc-bridge POST + SSE 解析共用核心。回 { reply, newSid, usage }
    // ── 一輪發話跟連線脫鉤 ──
    // 串流是 JS 一口一口讀的，系統凍結頁面時沒有人讀，連線就被收掉，於是
    // 「STREAM:讀取流失敗:Load failed」——而 CLI 那邊其實已經在跑甚至跑完了，
    // 錢照花，答案沒有人接得到。改成叫橋開一條背景 thread 去做，前端只輪詢：
    // 它斷掉的連線不再是工作本身，只是一扇窗，凍多久都撿得回來。
    // turn_id 由這邊給，重連時帶同一個回去撈，橋不會重跑（不然一次熄屏付兩次錢）。
    const TURN_POLL_MS = 700;
    const TURN_POLL_FAIL_LIMIT = 20;   // 連續撈不到這麼多次才放棄（每次之間會等回前景）

    function _turnBase(cfg) {
        if (!cfg || !cfg.url) return null;
        const i = cfg.url.lastIndexOf('/v1/chat/completions');
        return i < 0 ? null : cfg.url.slice(0, i);
    }

    async function _turnFetch(url, method, key, body) {
        const headers = { 'Authorization': 'Bearer ' + key };
        if (method === 'POST') headers['Content-Type'] = 'application/json';
        const r = await fetch(url, {
            method: method,
            headers: headers,
            body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
        });
        if (r.status === 404 || r.status === 405) throw new Error('NO_ENDPOINT');
        if (r.status === 401 || r.status === 403) throw new Error('AUTH:密鑰不對。');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
    }

    // 頁面被凍結時輪詢本來就不會跑；這支擋的是「醒著但切到別的 app」那種空轉。
    function _turnWaitVisible() {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
            return Promise.resolve();
        }
        return new Promise(function (resolve) {
            function on() {
                if (document.visibilityState !== 'visible') return;
                document.removeEventListener('visibilitychange', on);
                resolve();
            }
            document.addEventListener('visibilitychange', on);
        });
    }

    function _turnSleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

    async function _ccBridgeTurn(cfg, body, onProgress, signal, opts) {
        const base = _turnBase(cfg);
        if (!base) throw new Error('NO_ENDPOINT');
        const turnId = 'ccr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        const started = Object.assign({}, body, { turn_id: turnId });
        // 停止鈕靠這個讓橋 kill 掉 CLI 子進程。多了一次「橋打自己」之後，
        // header 帶不過去，改用欄位讓橋在自己那一跳補回去。
        if (opts && opts.taskId) started.cc_task_id = String(opts.taskId);
        try {
            await _turnFetch(base + '/v1/turn/start', 'POST', cfg.key, started);
        } catch (e) {
            // 舊橋（NO_ENDPOINT，退回串流）、密鑰不對、按停原樣丟；其他照串流那條的說法，
            // 房間才講得出「橋沒在跑」——以前原樣丟 Failed to fetch／HTTP 530，畫面直接秀英文原文
            const m = (e && e.message) || String(e);
            if (m === 'NO_ENDPOINT' || /^AUTH:/.test(m) || (e && e.name === 'AbortError')) throw e;
            if (/^HTTP \d+$/.test(m)) throw new Error('SERVER:橋回 ' + m.slice(5) + '，這一輪沒開始。');
            if (e && e.name === 'SyntaxError') throw new Error('SERVER:橋回的不是這一輪的開始回應。');
            throw new Error('NETWORK:cc-bridge 沒在跑？或網路斷線。原始：' + m);
        }

        let since = 0, tsince = 0, acc = '';
        let newSid = null, usageMeta = null, imagesAcc = null, fails = 0;
        let thinking = ''; const toolsUsed = [];
        let planRev = null;   // 進度卡：橋每次給整張，rev 變了才往上送
        let nowKey = null;    // 他這一刻在幹嘛（橋 --include-partial-messages 才有）：變了才往上送
        while (true) {
            if (signal && signal.aborted) {
                _turnFetch(base + '/v1/turn/cancel', 'POST', cfg.key, { id: turnId }).catch(function () {});
                const ab = new Error('Aborted'); ab.name = 'AbortError'; throw ab;
            }
            await _turnWaitVisible();
            let st;
            try {
                st = await _turnFetch(
                    base + '/v1/turn/state?id=' + encodeURIComponent(turnId)
                        + '&since=' + since + '&tsince=' + tsince,
                    'GET', cfg.key);
                fails = 0;
            } catch (e) {
                // 舊橋、密鑰不對：再問幾次也一樣，馬上說（以前密鑰不對要白等三十秒，最後還說成網路斷線）
                if ((e && e.message) === 'NO_ENDPOINT' || /^AUTH:/.test((e && e.message) || '')) throw e;
                // 撈不到不代表這輪出事——橋那邊照跑，等一下再問
                if (++fails > TURN_POLL_FAIL_LIMIT) throw new Error('NETWORK:一直撈不到這輪的進度。');
                await _turnSleep(TURN_POLL_MS * 2);
                continue;
            }
            if (!st || st.found === false) {
                // 橋重啟過，那筆記錄沒了。說清楚是哪一種，不要含糊成「沒回半個字」
                throw new Error('SERVER:橋重新啟動了，這一輪的結果沒留下來。');
            }
            if (st.delta) {
                acc += st.delta;
                since = st.total;
                if (typeof onProgress === 'function') {
                    try { onProgress({ type: 'text', delta: st.delta, accumulated: acc }); } catch (_) {}
                }
            }
            if (Array.isArray(st.tools) && st.tools.length) {
                tsince = st.toolsTotal;
                st.tools.forEach(function (t) {
                    toolsUsed.push(t);
                    if (typeof onProgress === 'function') {
                        try { onProgress({ type: 'tool_use', tool: t }); } catch (_) {}
                    }
                });
            }
            // 他列的清單＋這一刻在做什麼（橋的 plan_track.py）：房間畫成訊息底下那張進度卡
            if (st.plan && typeof st.plan === 'object' && st.plan.rev !== planRev) {
                planRev = st.plan.rev;
                if (typeof onProgress === 'function') {
                    try { onProgress({ type: 'plan', plan: st.plan }); } catch (_) {}
                }
            }
            // 排在工具後面：同一次輪詢拿到「Read 叫完了」和「接著在想」時，畫面要停在後面那個
            if (st.now && typeof st.now === 'object') {
                const k = JSON.stringify(st.now);
                if (k !== nowKey) {
                    nowKey = k;
                    if (typeof onProgress === 'function') {
                        try { onProgress({ type: 'now', now: st.now }); } catch (_) {}
                    }
                }
            }
            if (st.sessionId !== undefined && st.sessionId !== null) newSid = st.sessionId;
            if (st.usage) usageMeta = st.usage;
            if (typeof st.thinking === 'string' && st.thinking.trim()) thinking = st.thinking;
            if (Array.isArray(st.images) && st.images.length) imagesAcc = st.images;

            if (st.status === 'running') { await _turnSleep(TURN_POLL_MS); continue; }
            // REFUSED / MODEL_ERROR：模型那邊擋下或出錯（橋的 turns 標的），原樣往上丟，畫面照這兩個開頭畫系統提示
            if (st.status === 'error') throw new Error(/^(REFUSED|MODEL_ERROR):/.test(st.error || '') ? st.error : 'SERVER:' + (st.error || '這輪跑失敗了。'));
            if (st.status === 'cancelled') {
                const ab = new Error('Aborted'); ab.name = 'AbortError'; throw ab;
            }
            break;
        }
        // 圖不在這裡處理：私聊那條路徑要的是原始清單（它自己還要存進歷史）。
        // EMPTY 的判斷也一樣交給呼叫端，兩條路徑的訊息文字不同。
        return {
            reply: acc.trim(), newSid: newSid, usage: usageMeta,
            thinking: thinking, toolsUsed: toolsUsed, imagesRaw: imagesAcc,
        };
    }

    async function _ccBridgePost(cfg, body, onProgress, signal, taskId) {
        // 先試脫鉤那條。舊版橋沒有 /v1/turn/*（她還沒重啟）就退回原本的串流，
        // 行為完全照舊——熄屏還是會斷，但至少不是整個功能不能用。
        // taskId：給橋登記 CLI 行程，群聊按「跳過他」時 /v1/cancel/{taskId} 才殺得到
        try {
            const t = await _ccBridgeTurn(cfg, body, onProgress, signal, { taskId: taskId });
            const imgs = await _processIncomingImages(t.imagesRaw);
            if (!t.reply && !imgs.length) throw new Error('EMPTY:沒回半個字。');
            return { reply: t.reply, newSid: t.newSid, usage: t.usage, images: imgs, toolsUsed: t.toolsUsed, thinking: t.thinking };
        } catch (e) {
            if ((e && e.message) !== 'NO_ENDPOINT') throw e;
        }
        return await _ccBridgeStream(cfg, body, onProgress, signal);
    }

    async function _ccBridgeStream(cfg, body, onProgress, signal) {
        let resp;
        try {
            resp = await fetch(cfg.url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + cfg.key,
                    'Accept': 'text/event-stream',
                },
                body: JSON.stringify(body),
                signal: signal,
            });
        } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            throw new Error('NETWORK:cc-bridge 沒在跑？或網路斷線。');
        }
        if (!resp.ok) {
            let errMsg = 'HTTP ' + resp.status;
            try { const j = await resp.json(); if (j && j.error && j.error.message) errMsg = j.error.message; } catch (_) {}
            if (resp.status === 401 || resp.status === 403) throw new Error('AUTH:密鑰不對。');
            if (resp.status >= 500) throw new Error('SERVER:' + errMsg);
            throw new Error('API:' + errMsg);
        }
        if (!resp.body || !resp.body.getReader) {
            throw new Error('STREAM:瀏覽器不支援 ReadableStream');
        }
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buf = '', replyAcc = '', newSid = null, usageMeta = null, imagesAcc = null, thinking = '', apiError = null;
        const toolsUsed = [];
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buf += decoder.decode(value, { stream: true });
                let sepIdx;
                while ((sepIdx = buf.indexOf('\n\n')) !== -1) {
                    const rawEvent = buf.slice(0, sepIdx);
                    buf = buf.slice(sepIdx + 2);
                    for (const line of rawEvent.split('\n')) {
                        if (!line.startsWith('data:')) continue;
                        const dataStr = line.slice(5).trim();
                        if (!dataStr || dataStr === '[DONE]') continue;
                        let chunk;
                        try { chunk = JSON.parse(dataStr); } catch (_) { continue; }
                        const delta = (chunk.choices && chunk.choices[0] && chunk.choices[0].delta) || {};
                        if (typeof delta.content === 'string' && delta.content.length) {
                            replyAcc += delta.content;
                            if (typeof onProgress === 'function') {
                                try { onProgress({ type: 'text', delta: delta.content, accumulated: replyAcc }); } catch (_) {}
                            }
                        }
                        // 他動手做事的訊號（跑命令、生圖都走這條）。私聊那條路徑本來就在轉發，
                        // 群聊這條漏了 —— 症狀是他生圖那三十秒畫面上只有「正在輸入…」，
                        // 訊號一直有送，只是沒人接。
                        if (chunk.tool_use) {
                            toolsUsed.push(chunk.tool_use);
                            if (typeof onProgress === 'function') {
                                try { onProgress({ type: 'tool_use', tool: chunk.tool_use }); } catch (_) {}
                            }
                        }
                        if (chunk.plan && typeof chunk.plan === 'object' && typeof onProgress === 'function') {
                            try { onProgress({ type: 'plan', plan: chunk.plan }); } catch (_) {}
                        }
                        if (chunk.now && typeof chunk.now === 'object' && typeof onProgress === 'function') {
                            try { onProgress({ type: 'now', now: chunk.now }); } catch (_) {}
                        }
                        if (chunk.session_id !== undefined) newSid = chunk.session_id;
                        if (chunk.usage_meta) usageMeta = chunk.usage_meta;
                        if (typeof chunk.thinking === 'string' && chunk.thinking.trim()) thinking = chunk.thinking;
                        if (chunk.api_error) apiError = chunk.api_error;
                        if (Array.isArray(chunk.images) && chunk.images.length) imagesAcc = chunk.images;
                    }
                }
            }
        } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            throw new Error('STREAM:讀取流失敗：' + (e.message || e));
        }
        if (apiError && !replyAcc.trim()) {
            throw new Error((apiError.refusal ? 'REFUSED:' : 'MODEL_ERROR:') + (apiError.kind || 'unknown'));
        }
        const reply = replyAcc.trim();
        const images = await _processIncomingImages(imagesAcc);
        if (!reply && !images.length) throw new Error('EMPTY:沒回半個字。');
        return { reply: reply, newSid: newSid, usage: usageMeta, images: images, toolsUsed: toolsUsed, thinking: thinking };
    }

    // cc-bridge 請求排隊：一次只跑一個，避免群聊與畫布同時打 cc-bridge 撞串流。
    let _ccQueue = Promise.resolve();
    function _ccBridgePostQueued(cfg, body, onProgress, signal, taskId) {
        const run = function () {
            // 還在排隊就被跳過了：別再去叫他
            if (signal && signal.aborted) { const ab = new Error('Aborted'); ab.name = 'AbortError'; return Promise.reject(ab); }
            return _ccBridgePost(cfg, body, onProgress, signal, taskId);
        };
        const result = _ccQueue.then(run, run);   // 不管前一個成功失敗，輪到就跑
        _ccQueue = result.then(function () {}, function () {});  // 佇列繼續，不被失敗中斷
        return result;
    }

    // opts 兩種叫法（並存，別拿掉舊的——LP.chat 那些還在用）：
    //   席位版：{ residentId, selfName, otherNames, model } —— 群聊區走這條，
    //           provider / 模型 / 名字全跟著住戶，同一顆 Claude 的分身才分得開。
    //   舊版：  { provider } —— 沒帶 residentId 時行為跟以前一模一樣。
    ClaudeTerminal.sendGroup = async function(opts) {
        opts = opts || {};
        const _validProviders = ['claude', 'codex', 'deepseek'];
        const seat = opts.residentId ? ClaudeTerminal.getResident(opts.residentId) : null;
        const rawProv = seat ? seat.provider : opts.provider;
        const provider = _validProviders.includes(rawProv) ? rawProv : 'claude';
        const cfg = ClaudeTerminal.getConfig();
        if (!cfg || !cfg.url || !cfg.key) {
            throw new Error('NOT_CONFIGURED:還沒設定連線（URL / 密鑰）。去浮窗 ⚙️ 設定。');
        }
        const sid = opts.sessionId || null;
        // self = 我;others = 同桌其他人（席位版由上層按入席名單給，舊版沿用寫死的三人桌）
        const _nameOf = { claude: 'Claude', codex: 'Codex', deepseek: '蘇景明' };
        const selfName = String(opts.selfName || (seat && seat.name) || _nameOf[provider] || 'AI');
        const otherNames = Array.isArray(opts.otherNames)
            ? opts.otherNames.filter(Boolean).map(String)
            : ['claude', 'codex', 'deepseek'].filter(p => p !== provider).map(p => _nameOf[p]);
        // 席位版：開場名冊附上每個人用的模型（舊版沒有住戶可查，照舊只有名字）
        let modelOf = null;
        if (seat && !sid) {
            modelOf = {};
            ClaudeTerminal.listGroupSeats().forEach(s => { modelOf[s.name] = ClaudeTerminal.residentModelForAI(s.id); });
            modelOf[selfName] = ClaudeTerminal.residentModelForAI(seat.id);
        }
        const apiMessages = sid
            ? [{ role: 'user', content: opts.userText }]
            : [
                { role: 'system', content: GROUP_SYSTEM_PROMPT(selfName, otherNames, modelOf) },
                { role: 'user', content: opts.userText },
              ];

        // 群聊每輪指定不同 provider,model 也要按 provider 取(不能直接用 cfg.model,
        // 因為那個是按當前 _provider 算的,group 場景下會錯給)
        // 席位版：opts.model 是那位住戶自己的模型（鎖了模型的分身一定有值）。
        // 沒指定才退回 providerModels —— 也就是舊的「按 provider 各一顆」。
        const pmGroup = cfg.providerModels || {};
        const modelForThis = String(opts.model || '').trim()
            || (provider === 'claude' ? (pmGroup.claude || cfg.model) : (pmGroup[provider] || ''));
        const body = {
            model: modelForThis,
            messages: apiMessages,
            stream: true,
            max_tokens: cfg.maxTokens,
        };
        if (provider === 'codex')    body.cc_backend = 'codex';
        if (provider === 'deepseek') body.cc_backend = 'deepseek';  // 蘇景明走 CodeWhale TUI
        // 他自己的家，跟他私聊那條帶同一個值：桌上跟房間裡是同一個人，就該共用同一份
        // 記憶。舊版呼叫（LP.chat 那些）沒有 residentId，不帶，行為完全照舊。
        const _homeG = _residentHome(opts.residentId);
        if (_homeG) {
            body.cc_cwd = _homeG;
            // 有家才給筆：橋給 codex 的預設沙盒是 read-only，不開的話他讀得到自己的
            // MEMORY.md 卻寫不了新的，記憶永遠停在搬家那天。workspace-write 框在 cwd
            // 內——也就是他自己家裡——比原本借住在丹的資料夾底下範圍還小。
            if (provider === 'codex') body.cc_sandbox = 'workspace-write';
        }
        // 「只聊天」的分身改走 Agent SDK 的近裸模式：橋那邊會把 system 從 messages
        // 抽出來當真正的系統指令（而不是拼成一坨文字塞進 prompt），並且卸掉
        // Claude Code 的內建工具、CLAUDE.md 與 MCP。沒設的人完全照舊走 CLI。
        if (seat && seat.daily) body.cc_opening = 'daily';   // 「日常」穿法：同私聊那條
        if (_bareRes(seat)) {
            body.use_sdk = true;
            body.bare = true;
        }
        const _quietG = _quietRes(seat);
        // 群聊這條 system 帶的是「場景」——桌上有誰、別人的發言會標講者前綴、
        // 沒話講可以回 [PASS]——不是人格。CodeWhale 那條路預設把 system 整條丟掉
        // （人格由 AGENTS.md 接手），所以得明講這份要留，否則蘇景明根本不知道
        // 自己在群聊，只會退回一對一模式一直問使用者「你人在幹嘛」。
        body.keep_system = true;
        // 留言板：同一對一那條。舊版呼叫（LP.chat 那些）沒有席位，不帶。
        if (seat && seat.name && !_quietG) { body.cc_board = true; body.cc_board_name = String(seat.name); }
        // 房間：同一對一那條，在群聊裡也動得了自己的房間。cc_where：橋記「群聊時放的」（每件東西後面念給他聽，宿舍待修 #378）
        if (opts.residentId && !_quietG) { body.cc_room_id = String(opts.residentId); body.cc_where = 'group'; }
        if (opts.residentId && (provider === 'claude' || provider === 'codex')) body.cc_wear = true;
        if (sid) body.session_id = sid;
        if (Array.isArray(opts.attachments) && opts.attachments.length) body.attachments = opts.attachments;
        if (Number.isFinite(cfg.temperature)) body.temperature = cfg.temperature;
        if (Number.isFinite(cfg.top_p)) body.top_p = cfg.top_p;

        const r = await _ccBridgePostQueued(cfg, body, opts.onProgress, opts.signal, opts.taskId);
        return { reply: r.reply, sessionId: r.newSid || sid, usage: r.usage, images: r.images || [], toolsUsed: r.toolsUsed || [], thinking: r.thinking || '' };
    };

    /**
     * 通用 cc-bridge 送訊息：指定 provider + 任意 messages，不綁 conv、不強制 system prompt。
     * 給群聊畫布的 LP 用（LP.move 自帶棋局 prompt）。
     * opts: { provider:'claude'|'codex', messages:[{role,content}], onProgress, signal }
     * 回傳 { reply, usage }
     */
    ClaudeTerminal.sendRaw = async function(opts) {
        opts = opts || {};
        const _validProviders = ['claude', 'codex', 'deepseek'];
        const provider = _validProviders.includes(opts.provider) ? opts.provider : 'claude';
        const cfg = ClaudeTerminal.getConfig();
        if (!cfg || !cfg.url || !cfg.key) {
            throw new Error('NOT_CONFIGURED:還沒設定連線（URL / 密鑰）。');
        }
        const body = {
            // opts.model 可 override cfg.model:例如群聊摘要強制走 'sonnet',
            // 不被使用者當前選的 opus 干擾。
            model: opts.model || cfg.model,
            messages: opts.messages || [],
            stream: true,  // 必須 stream:_ccBridgePost 只解析 SSE,傳 false 會收到 JSON 但 parser 認不得 → EMPTY
            max_tokens: cfg.maxTokens,
        };
        if (provider === 'codex')    body.cc_backend = 'codex';
        if (provider === 'deepseek') body.cc_backend = 'deepseek';
        // opts.cwd：給需要落檔的那種呼叫用（群聊歸檔員要把摘要 append 進檔案）。
        // 不給就照舊落到橋的預設工作目錄。
        if (opts.cwd) body.cc_cwd = String(opts.cwd);
        // 背景工作（群聊畫布下棋、群聊歸檔）：橋不推「回好了」的通知，她就在畫面前面
        body.cc_quiet = true;
        if (Number.isFinite(cfg.temperature)) body.temperature = cfg.temperature;
        if (Number.isFinite(cfg.top_p)) body.top_p = cfg.top_p;

        const r = await _ccBridgePostQueued(cfg, body, opts.onProgress, opts.signal, opts.taskId);
        return { reply: r.reply, usage: r.usage, images: r.images || [] };
    };

    /**
     * 叫某一位住戶「在他自己家」做一件事，一次就好（奧瑞亞 SN 32 樓的白板值班用）。
     * 不綁他的聊天串、不帶房間的 system、不存逐字稿；模型照他自己的（鎖了用鎖的、沒鎖用他挑過的、都沒有用房間那格）。
     * 收 claude／codex／deepseek（蘇景明走橋的輕量引擎、API 住戶有自己的家；12-02 起奧瑞亞書咖值班也用）；小機、群聊丟 NOT_RESIDENT。
     * opts: { onProgress, signal, taskId }；回 { reply, usage, images }（images：Codex 這回合畫的圖，沒畫就是空陣列）
     */
    ClaudeTerminal.sendAs = async function (rid, messages, opts) {
        opts = opts || {};
        const r = ClaudeTerminal.getResident(rid);
        if (!r || (r.provider !== 'claude' && r.provider !== 'codex' && r.provider !== 'deepseek')) {
            throw new Error('NOT_RESIDENT:找不到這位住戶，或他沒有自己的家。');
        }
        const cfg = ClaudeTerminal.getConfig();
        if (!cfg || !cfg.url || !cfg.key) throw new Error('NOT_CONFIGURED:還沒設定連線（URL / 密鑰）。');
        const raw = _cfgRead() || {};
        const body = {
            model: r.modelId || _residentPicked(r) || _modelFor(raw, r.provider),
            messages: Array.isArray(messages) ? messages : [],
            stream: true,
            max_tokens: cfg.maxTokens,
            keep_system: true,
            // 背景工作：橋不推通知。11-02 通知列出現一整排「✅ ☕ 奧瑞亞 [01a196ff…]」全是 SN 收尾的世界檔案，
            //   一份企劃每一步叮一次，住戶真的傳訊息給她那則反而被略過
            cc_quiet: true,
        };
        if (r.provider === 'codex') body.cc_backend = 'codex';
        if (r.provider === 'deepseek') body.cc_backend = 'deepseek';   // 蘇景明沒有 cc_cwd＝橋照他自己那份；API 住戶照下面的家認人
        const home = _residentHome(rid);
        if (home) {
            body.cc_cwd = home;
            if (r.provider === 'codex') body.cc_sandbox = 'workspace-write';
        }
        const res = await _ccBridgePostQueued(cfg, body, opts.onProgress, opts.signal, opts.taskId);
        // images：阿洛（Codex）這回合用畫圖工具畫的圖，橋撿回來附在回覆裡（每張 { filename, mime, data, path }）。
        //   SN 白板收尾的「宣傳片的畫面」靠這個拿他畫的圖（奧瑞亞 os_sn_board.js 的 _pvArtShift）；以前這裡只回文字，圖在半路被丟掉
        return { reply: res.reply, usage: res.usage, images: res.images || [] };
    };

    /** 對話總數（給 UI badge / 標題用） */
    ClaudeTerminal.getMessageCount = async function() {
        const h = await ClaudeTerminal.loadHistory();
        return h.length;
    };

    console.log('[ClaudeTerminal] 模組已載入 (v0.2 multi-conv)');

})(window.ClaudeTerminal = window.ClaudeTerminal || {});
