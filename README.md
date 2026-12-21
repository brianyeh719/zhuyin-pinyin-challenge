# 注音拼音挑戰（Three.js 2.5D 夜市雙拼 × 九份淘金互動學習遊戲）

基於 **Three.js + Vite** 打造的 2.5D 互動學習遊戲，結合 **角色移動探索**、**獨立攤位 Idle／Action 動畫**、**學習區與練習區雙地圖** 以及 **遊戲式注音雙拼挑戰 UI**。

## 兩大區域地圖
1. **📖 學習區（九份淘金與注音學堂）**
   - **注音對照大黑板**：收錄完整 21 聲母 ＋ 16 韻母（含介母 ㄧㄨㄩ 及 `ㄝ / ê` 隱藏教學提示），點擊即可發音。
   - **九份溪邊淘金台**：注音 ⇄ 拼音 雙向識別測驗，蒐集 37 枚金砂圖鑑。
   - **雙拼積木實驗桌**：自由組合聲母、韻母、聲調，即時對照拼音並關聯夜市實戰食物。
   - **聲調圖解桌**：用圖卡說明一、二、三、四聲與輕聲的音高走向，以及注音（一聲不寫）和拼音（輕聲不標）的寫法。
2. **🏮 練習區（台灣夜市 17 攤雙拼街）**
   - 收錄全部 17 個獨立攤位／遊樂設施物件（珍珠奶茶、雞排、大腸、滷味、排骨酥、臭豆腐、肉圓、魚蛋、糖葫蘆、芭樂、烤玉米、炸魷魚、鴨頭、撈魚、打彈珠、娃娃機、烤麻糬）。
   - 每個攤位具備專屬 **Idle**（搖曳燈籠、店員呼吸、金魚游動、娃娃機天車巡航、炭火微光、熱氣飄散）與 **Action**（手搖飲晃動、油鍋酥炸噴花、炭火翻烤、天車下爪夾小熊、紙網撈魚水花、彈珠閃燈跳躍）動畫。
   - 所有題目均標註 **（國語讀音）**，支援 `zh-TW` 語音朗讀、聲母＋韻母積木雙拼、考察點解析與全詞讀音卡。

## 角色商店
- 點右上角「角色」按鈕開啟商店，用答題賺到的**積分**購買皮膚（3 個預設角色免費，另有 8 個商店角色：小機、喵喵、酪梨寶寶、嘎嘎、胖達、小恐龍、星星人、珍奶小子）。
- 商店內有 3D 預覽（原地走路動畫）；所有角色在遊戲中移動時都有走路動畫、答對時有慶祝動作。
- 擁有與裝備狀態存於 `localStorage`（`zhuyin_skin_inventory_v1`），積分仍沿用原本存檔。
- 新增皮膚：在 `src/data/skinCatalog.js` 加一筆；程式角色再到 `src/game/ProceduralSkins.js` 註冊 builder。
- 自備模型（「海綿夥伴」，100 積分）：把 Blender 匯出的 `sponge.glb` 放進 `public/models/` 即會上架；沒有檔案時商店不會顯示它。模型若沒有 `walk` 動畫片段，會自動套用通用的蹦跳走路動畫。

## 啟動方式
```bash
npm install
npm run dev
```
或直接雙擊執行 `start.bat`。

## 操作說明
- **角色移動**：`WASD` / 方向鍵、點擊地面移動、或使用右下角虛擬方向鍵
- **開啟攤位／切換地圖**：靠近攤位或牌樓按 `E` / `Space`、點擊畫面互動鈕、或直接點擊 3D 攤位
- **視角縮放**：滑鼠滾輪

## 線上對戰（最多 5 人，不需要自己的後端）
- 點右上角「線上」：**建立房間**（你是房主）或**輸入房號加入**。房號是三組「注音聲母＋英文字母」，例如 `ㄅA-ㄇK-ㄕP`；用畫面上的注音／字母按鍵輸入（手機不用切換輸入法），也可按「貼上房號」。房主可「複製房號」或「分享邀請連結」（`?room=ㄅA-ㄇK-ㄕP`，點開會自動帶入房號）。
- **流程**：全員先在**九份學堂**練習（不計分、不能切換場景）→ 每個人走過溪上的橋到北岸才算「過河」→ 全員過河後，房主設定比賽時間（1／2／3／5 分鐘或自訂，預設 2 分鐘）並開賽 → 3、2、1 倒數 → 比賽中可自由切換三個場景，答對得分：**九份學堂 ×1、夜市 ×3、過年圍爐 ×6**，連續答對最多再加 50%（數值都在 `src/data/onlineConfig.js`）→ 時間到公布排名，依名次發放遊戲積分（300／220／160／100／60，有得分至少 20），直接存進原本的積分錢包，可在商店買角色與寵物。至少 2 人才能開賽、才發獎勵。
- **看得到彼此**：其他玩家會以他們選的角色造型、寵物出現在同一個場景，有走路動畫與頭上名牌；對方答對時會做慶祝動作。畫面上方有狀態列／倒數，右側有即時排行榜（手機上收成一行，點一下展開）。
- 線上期間答題**不會**改動單機存檔（積分、連勝、攤位／金砂／親戚進度），只有最後的名次獎勵會入帳；同一場比賽的獎勵只會領一次（`src/network/rewardLedger.js`）。
- 房主可在練習階段請人離開；房主離線時由剩下的人自動接任（id 最小者）；比賽開始後不能再加入；有人中途離線，分數保留在排名中。
- **連線原理**：`src/network/transports/trysteroTransport.js` 使用 [Trystero](https://github.com/dmotz/trystero)（WebRTC 點對點）。房號就是房間名稱，玩家靠公開的 Nostr relay 互相找到對方（只交換加密過的連線資訊），之後的位置、分數都是瀏覽器之間直接傳送，沒有部署任何自己的伺服器。函式庫是動態載入，單機遊玩不會下載。需要網路；嚴格的企業／校園防火牆或部分行動網路可能連不上，這時要在 `CONNECTION_OPTIONS` 加入自己的 TURN 伺服器。
- **信任模型**：沒有伺服器，分數由各玩家自己回報；房主決定階段與計時，其他人會擋掉「比賽外加分」「單次加分過大」「分數倒退」，但這不是防作弊系統，適合朋友、班級之間比賽。
- **程式結構（低耦合）**：`RoomSession`（房間規則、不碰 DOM／3D／網路）←傳輸層介面（Trystero／BroadcastChannel／測試用記憶體，可任意抽換）；3D 只多了 `RemotePlayers3D`（顯示其他玩家，重用 `Player3D`／`PetDog3D` 的動畫）；`QuizUI` 只多一個 `setCompetition()` 接口（沒連線時等於不存在）；畫面是 `OnlineLobbyUI`（彈窗）與 `OnlineHUD`（排行榜／倒數），樣式在 `styles/online.css`（含手機直放、橫放、小螢幕）。
- **本機測試**：`npm test`（房號、計分、5 人完整流程、畫面）。不連網路想手動測，開兩個分頁，網址都加 `?transport=local`（同一個瀏覽器的分頁互連）。
- **PWA**：沒有新增需要快取的素材；連線函式庫是 `/assets/` 下的 js，會一起被預先快取。離線時單機照常玩，線上功能會提示無法連線。

## 第三區域：過年圍爐
- 點上方「過年圍爐」分頁進入，或在夜市後牆走進右邊的「過年圍爐」門（左邊的門回九份學堂；圍爐的牌樓可返回夜市）。主角站在圍爐圓桌旁，被 14 位親戚圍成兩圈。
- 點任何一位親戚（或靠近按 `E`），他會**用語音說一整句話**；玩家要寫出**關鍵字**的注音或拼音（可切換「寫注音／寫拼音」。關鍵字每個字一格：寫完一個字（打了聲調）會自動跳下一格，也能點任一格改寫；只能點擊畫面上的注音鍵盤與拼音鍵盤輸入，不接受實體鍵盤打字或貼上）。
- 親戚說的原句預設顯示，可按「隱藏文字」改為模糊練聽力；這個選擇會套用到所有親戚並記住；錯兩次以上會給開頭提示；答對後出現逐字讀音卡，可點擊聽單字。
- 右上角「話家常」按鈕可查看與親戚的聊天紀錄（說過的話、關鍵字、注音拼音），並可一鍵前往某位親戚。
- 進度存在 `localStorage`（`zhuyin_reunion_save_v1`），與夜市護照 17 攤分開計算；答對加積分，14 位全數回話另有一次性 300 積分獎勵。
- 新增親戚：在 `src/data/reunionData.js` 的 `RAW_RELATIVES` 加一筆，站位會自動重新排列。
- 新增檔案：`data/reunionData.js`、`game/Relative3D.js`、`game/reunionAssets.js`、`ui/ReunionUI.js`；既有檔案只做小幅擴充（World3D 多一個區域、GameEngine3D 允許第三區域、QuizUI 多兩個加分方法、main.js／index.html 多一個分頁）。
- 答對後仍可按「再練習一次」重寫，或切換「寫注音／寫拼音」再練一次（同一次對話內不重複加分）。
- 想加背景音樂：放 `public/audio/bgm/zone-reunion.mp3`（沒有檔案時就沒有音樂）。

## 夜市攤位多題目
- 每個攤位有多題，**依序出題**：第 1 題一定是攤名（原本的題目），答對後按「下一題」，最後一題答對後可離開或「再練一輪」。進度只記在本次遊玩中，重新整理頁面會回到第 1 題。
- 答題時 **ㄧ ㄨ ㄩ 獨立成「介母」一欄**（和九份學堂的雙拼積木實驗桌相同）：聲母＋介母＋韻母＋聲調。這個音節沒有的部分選「無」（例如「王」ㄨㄤˊ 沒有聲母、「米」ㄇㄧˇ 沒有另外的韻母）。
- 加題目：在 `src/data/stallsData.js` 的攤位物件加 `questions`，每題 `{ word, pinyin, zhuyin, at }`（`at` = 目標字是詞裡的第幾個字，從 0 開始）。注音會自動拆成聲母／介母／韻母／聲調，干擾選項與「教學考察點」也會自動產生；想自己寫說明可加選填的 `point`（考察點）與 `tip`（教學說明）。展開邏輯在 `src/data/stallQuestions.js`。
- 輕聲的點統一寫在注音前面（˙ㄗ），和雙拼積木實驗桌一致。
- 過年圍爐的注音鍵盤也把 ㄧ ㄨ ㄩ 獨立成「介母」一組。

## 答對後複誦（answerEcho）
- 三個場景的測驗答對時，都會先播答對音效，**音效結束後再把答案唸一遍**：九份淘金複誦該注音符號的發音；夜市攤位複誦這一題的詞語（沿用題目的 `audioText` 唸法）；過年圍爐複誦剛寫對的關鍵字。
- `src/audio/answerEcho.js`（新檔）只有一個函式：`playCorrectWithEcho(echo)`。測驗只決定「複誦什麼」，寫法是 `{ symbol }`（單一注音符號，優先播預錄音檔）或 `{ text, rate? }`（一段文字，可用 `|` 拆段），傳 `null` 就只播音效。新增測驗時，把原本的 `soundEngine.playCorrect()` 換成這個函式即可。
- 等待時間 `ECHO_DELAY_MS`（預設 620ms，略長於答對音效的 0.52 秒）寫在 `answerEcho.js` 最上方。
- 等待期間如果有別的朗讀開始（例如玩家馬上按「下一題」、新題目已經在唸題目），複誦會自動取消，不會蓋掉新語音。做法是 `soundEngine.voiceSeq`：每次 `speak`／`speakSymbol`／`speakSyllable` 都會加 1，複誦排程時記下序號，時間到發現序號變了就放棄。
- 靜音時 `soundEngine` 本來就不出聲，複誦也跟著靜音；音量沿用 `soundEngine.volume`。

## 店員站位（Stall3D）
- 攤位／桌子旁的店員（夜市 14 個小吃攤、九份學堂的注音黑板與聲調桌）**站在攤位的左／右側邊**，不再站在桌子裡面，也不與攤位本體、桌板、棚頂重疊。原因：攤位模型的桌板在正中間，店員站在桌面上會穿過去；站到桌後又會被棚頂擋住（鏡頭是斜上方俯視），所以改站到側邊，微微轉向攤位顧攤。
- 預設站在「離場景中線較遠的那一側」（左半邊的攤位站左側、右半邊站右側），相鄰兩攤之間的空隙剛好容得下一位店員，各排攤位也不會互相擠在一起。想指定哪一側，在 `stallsData.js` 的攤位物件加 `vendorSide: -1`（左）或 `vendorSide: 1`（右）。
- 站位由 `Stall3D._computeVendorSlot()` 依「攤位縮放後的寬度」與「店員模型寬度」算出，換攤位大小（`STALL_BODY_HEIGHT`／`STALL_BOARD_HEIGHT`）或店員模型（`VENDOR_MODEL_HEIGHT`）時會一起跟著動；`VENDOR_GAP` 是店員與攤位邊緣的空隙、`VENDOR_TURN` 是轉向角度。
- 店員自己有碰撞盒（`Stall3D.getExtraColliders()`，由 `World3D` 與攤位本體的碰撞盒一起登記），玩家不會穿過店員；點擊感應區也把店員包進去，點店員一樣會開啟該攤位。沒有店員的攤位（娃娃機、打彈珠、撈魚、淘金台、雙拼積木桌）不受影響。

## 材質與貼圖（surfaceTextures／modelMaterials）
- `src/game/surfaceTextures.js`：程式繪製、可無縫平鋪的表面材質庫（紅漆、藍琉璃瓦、灰泥、石磚、木紋、岩石、蘆葦、金屬水溝蓋、紅織錦、紅牆、細緻布料凹凸），每種同時有顏色貼圖與凹凸貼圖；貼圖與材質依參數快取共用，第一次使用才繪製。`surfaceMaterial(kind, opts)` 取得材質，`texturedBox / cylinderUV` 讓貼圖密度不受方塊大小影響，`addBumpFromMap` 替既有地板貼圖補凹凸。
- `src/game/modelMaterials.js`：GLB 模型載入後由 `AssetLoader3D`（以及 `Player3D` 載入角色時）呼叫一次，在原本的色票貼圖上疊一層表面顆粒細節（以模型自身座標三向投影，骨架動畫與旋轉時不會游動）。想調整強度／密度改 `DEFAULT_DETAIL`；針對特定模型／材質客製寫在 `OVERRIDES`（目前有海綿夥伴的孔洞）。
- 新增物件要貼材質：`import { surfaceMaterial, texturedBox } from './surfaceTextures.js'`，把 `new THREE.MeshStandardMaterial({ color })` 換成 `surfaceMaterial('woodPlank', { color, params })` 即可；新增種類在 `GENERATORS` 加一筆。

## 場景柵欄與可走邊界（Fence3D）
- 三個場景的地板周圍各圍一圈柵欄，樣式配合場景：**九份學堂＝原木尖頭籬笆**（溪水流出的地方留缺口，兩端立石柱）、**夜市＝朱紅欄杆**（金色橫條與柱頭，隔幾根柱子掛紅燈籠）、**過年圍爐＝紅柱木格窗欄杆**（後牆前方也圍一道）。四個轉角都有石基柱與燈籠；柵欄外側到地板邊緣鋪一圈不同材質的地面（草地／深色石板／深色木地板），柵欄才看得出是邊界。
- `src/game/Fence3D.js`（新檔，獨立模組，仿 `River3D` 的耦合方式）：`new Fence3D({ rect, style, gaps, groundRect, glowTexture })`，把 `fence.group` 加進場景即可。同一種零件合併成 `InstancedMesh`，不需要每幀 update，也不產生碰撞盒。
- **邊界與柵欄共用同一個矩形**：`World3D` 的 `fenceRectByZone` 是每區柵欄中心線的矩形，`boundsByZone` 由它推算（`boundsFromFence`），`getBounds()` 與 `Player3D` 的碰撞流程完全沒變。角色會停在柵欄內側約 0.55 的位置。想調整場景大小，只改 `fenceRectByZone` 那一處，柵欄與邊界會一起動。
- 地板尺寸抽成 `FLOOR_SIZE` 常數（數值與原本相同），讓外側地面對齊地板邊緣。不想要外側地面，把 `_buildFence` 裡的 `groundRect` 拿掉即可（原地板照舊延伸）。
- 新增樣式：在 `Fence3D.js` 的 `STYLE_DEFS` 加一筆（尺寸、材質、欄條種類 `pickets` / `balusters` / `lattice`）。

## 區域切換過場（ZoneTransition）
- 切換區域（左上角分頁按鈕、走進牌樓門按 `E`、圖鑑／護照裡的「前往」）都有過場：**圓形光圈從玩家身上收合（鏡頭同時推進）→ 顯示區域名稱卡 → 光圈從新場景的玩家位置展開（鏡頭拉回）**，光圈收合約 0.7 秒、名稱卡顯示 1.85 秒、展開約 0.8 秒，全程約 3.5 秒。過場中會暫時鎖住移動、互動與重複切換，系統設定「減少動態效果」時改成單純淡入淡出。
- `src/ui/ZoneTransition.js`（新檔）只負責畫面遮罩，不認識引擎，用 callbacks 傳入：`new GameEngine3D(container, { transition: new ZoneTransition(), ... })`。不傳 `transition` 就退回立即切換。樣式在 `styles/main.css` 最後一段。
- `GameEngine3D.travelToZone(zoneId, afterSwitch)` 是帶過場的切換；原本的 `setZone` 仍是立即切換（初始化用）。`afterSwitch` 會在場景切換後、畫面還是全黑時呼叫，需要在新區域擺放玩家時用（圖鑑「前往攤位」就是這樣）。
- 調整：名稱卡文字與顏色在 `ZoneTransition.js` 的 `ZONE_CARDS`；速度改 constructor 裡的 `coverMs / holdMs / revealMs`（引擎的鏡頭推進會跟著同步）；鏡頭推進／拉遠的幅度在 `travelToZone` 裡的 `0.78` 與 `1.22`。

## 開場畫面（SplashScreen）
- 開啟遊戲時先出現一個載入畫面：九份夜景（夜空、月亮、亮著窗戶的山城剪影）、帶著注音符號往上飄的天燈、上方吊著的紅燈籠，標題「注音拼音挑戰」每個字上面都標著注音。畫面下方是載入進度條，載入完成後進度條會換成「**點擊進入**」，點畫面任何地方（或按 `Enter` / `Space`）才進遊戲。底部會輪播幾則遊戲規則小提醒。
- 這個畫面**不是選單**，也不改變遊戲的任何流程：進入後的行為與原本完全相同（初始區域、BGM、HUD 都沒變）。
- 點擊的當下同步呼叫 `onEnter`：`main.js` 在那裡播放進入音效並解除暫停；這一下點擊同時也是瀏覽器要求的「使用者互動」，所以被擋住的 BGM 自動播放會在這時開始（`bgmManager` 原本就在等第一次點擊）。開場期間引擎是暫停的（`engine.setPaused(splash.active)`），底下的 HUD 與場景也被設為 `inert`，滑鼠點不到、Tab 也跳不進去。
- 新增檔案：`src/ui/SplashScreen.js`、`styles/splash.css`、`public/splash/skyline.svg`。既有檔案只做小幅擴充：`index.html`（多一個 `<link>` 與 `#splash-screen` 區塊）、`main.js`（三處：import、建立、`setPaused`）。**要拿掉這個功能，只要移除這三處接線即可**，其他程式不認識它。
- `SplashScreen` 只負責畫面，不認識引擎、音訊或任何遊戲模組（與 `ZoneTransition` 同樣的低耦合方式）：`new SplashScreen({ onEnter })`、`splash.active`。載入進度直接掛在 three 的 `DefaultLoadingManager`（GLTFLoader 沒指定 manager 時都走它），引擎不用傳任何東西；原本設定在 manager 上的 callback 會被保留，畫面結束時還原。
- markup 直接寫在 `index.html`，是為了讓畫面與 CSS 動畫在 JS 還在載入、主執行緒被擋住時就已經出現。找不到 `#splash-screen` 時模組什麼都不做，不會擋住遊戲。
- 進度條的規則：進度會平滑地追上實際載入進度，在資源全部載完並安靜 0.6 秒之前不會到 100%；至少顯示 2.8 秒讓開場動畫演完；模型、背景音樂、注音發音檔與三個場景的 GPU 資源都準備好才開放進入（見 `src/game/preloadAll.js`；這些工作等開場動畫播完才開始），最久等 3 分鐘保底。常數在 `SplashScreen.js` 最上方（`MIN_SHOW_MS`、`MAX_WAIT_MS`、`SETTLE_MS`、`TIP_MS`）。
- 開發時網址加上 `?nosplash` 可以略過開場畫面（例如 `http://localhost:5173/?nosplash`）。
- 調整：標題與注音、天燈符號、吊燈籠在 `index.html` 的 `#splash-screen` 裡；顏色與動畫在 `styles/splash.css`（`.splash` 上的 `--sp-*` 變數）；小提醒文字與載入階段文字在 `SplashScreen.js` 的 `TIPS` / `STAGES`；山城剪影是 `public/splash/skyline.svg`（自帶窗戶閃爍動畫，可直接換成別的 SVG）。
- 系統設定「減少動態效果」時：天燈、星空、進度光澤都不動，離場改成單純淡出。窄螢幕與矮螢幕會自動減少吊燈籠與天燈數量。

## 寵物（PetDog3D）
- 一隻寵物沿著玩家走過的路跟在身後，切換區域時一起移動。玩家走遠一段距離後牠才起身，速度比玩家慢；距離與速度常數在 `PetDog3D.js` 最上方。
- 只能用**滑鼠左鍵點擊**互動（`E` 鍵與互動鈕不會觸發），點一下會做點擊動畫，並隨機說一句鼓勵或遊戲提示。
- 預設寵物是小螃蟹；在商店的「寵物」分頁用積分購買其他寵物（原本的小狗免費保留）。擁有／裝備狀態存在 `zhuyin_pet_inventory_v1`。
- 寵物清單與價格在 `src/data/petCatalog.js`，模型在 `public/models/pets/`，外型與動畫在 `src/game/PetModel.js`（使用模型自帶的 `idle` / `walk` / `dance`），台詞在 `src/data/petDogLines.js`。

## PWA（可安裝、可離線）

- `public/manifest.webmanifest`：應用程式名稱、主題色與圖示；`public/icons/`：192／512／maskable／apple-touch／favicon。
- `public/sw.js`：Service Worker。安裝時快取程式外殼；載入完成後在背景補齊模型與音效，之後可離線遊玩。
- `vite.config.js`：建置時產生 `dist/precache-manifest.json`（檔案清單與版本號，內容一變快取就自動更新）。
- `src/pwa/registerSW.js`：只在正式建置（`npm run build`）註冊 Service Worker；`npm run dev` 不會註冊。
- 重新產生圖示：修改 `tools/icon-source.svg` 後執行 `node tools/make-icons.cjs`（需要 playwright）。
- 必須用 HTTPS（或 localhost）才能安裝；Vercel 部署預設即為 HTTPS。
