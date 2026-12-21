import { GameEngine3D } from './game/GameEngine3D.js';
import { preloadAll, holdLoading } from './game/preloadAll.js';
import { getSkin } from './data/skinCatalog.js';
import { SkinInventory } from './data/skinInventory.js';
import { PET_CATALOG, DEFAULT_PET_ID } from './data/petCatalog.js';
import { SkinShopUI } from './ui/SkinShopUI.js';
import { QuizUI } from './ui/QuizUI.js';
import { ReunionUI } from './ui/ReunionUI.js';
import { ICONS } from './ui/icons.js';
import { soundEngine } from './audio/soundEngine.js';
import { bgmManager } from './audio/bgmManager.js';
import { AudioControlsUI } from './ui/AudioControlsUI.js';
import { ZoneTransition } from './ui/ZoneTransition.js';
import { SplashScreen } from './ui/SplashScreen.js';
import { MobileControls } from './ui/MobileControls.js';
import { OnlineLobbyUI } from './ui/OnlineLobbyUI.js';
import { OnlineHUD } from './ui/OnlineHUD.js';
import { RoomSession } from './network/RoomSession.js';
import { RewardLedger } from './network/rewardLedger.js';
import { createTrysteroTransport } from './network/transports/trysteroTransport.js';
import { createBroadcastTransport } from './network/transports/broadcastTransport.js';
import { readRoomFromUrl } from './network/roomCode.js';
import { registerServiceWorker } from './pwa/registerSW.js';

registerServiceWorker();

// 將靜態 HTML 中的 data-icon 槽位替換為統一 20px currentColor SVG
document.querySelectorAll('[data-icon]').forEach((el) => {
  const name = el.getAttribute('data-icon');
  if (ICONS[name]) el.innerHTML = ICONS[name];
});

// 背景音樂／遊戲音效音量控制（含還原上次設定，需在第一首 BGM 開始前建立）
new AudioControlsUI(
  { bgm: bgmManager, sfx: soundEngine },
  { onPreview: () => soundEngine.playClick() }
);

const container = document.getElementById('game-container');

const btnZoneLearning = document.getElementById('btn-zone-learning');
const btnZoneNightmarket = document.getElementById('btn-zone-nightmarket');
const btnZoneReunion = document.getElementById('btn-zone-reunion');
const btnPassport = document.getElementById('btn-passport');
const btnGoldBook = document.getElementById('btn-gold-book');
const btnSkin = document.getElementById('btn-skin');
const interactFab = document.getElementById('interact-fab');
const interactFabLabel = document.getElementById('interact-fab-label');

let engine = null;

// 線上對戰：房間規則與傳輸層。網址加 ?transport=local 可在同一個瀏覽器的多個分頁測試（不需網路）
const onlineTransport = new URLSearchParams(location.search).get('transport') === 'local' ? createBroadcastTransport() : createTrysteroTransport();
const session = new RoomSession({ transport: onlineTransport });
const rewardLedger = new RewardLedger();
const btnOnline = document.getElementById('btn-online');
const onlineCountEl = document.getElementById('hud-online-count');

// 行動裝置：搖桿移動、畫面滑動轉視角（取代方向鍵與視角按鈕）（引擎還沒建立前的輸入會被忽略）
new MobileControls({
  onMove: (x, z) => engine && engine.setVirtualInput(x, z),
  onCamera: (dYaw, dPitch, dDist) => {
    if (engine && !engine.isPaused && !engine.isTransitioning) engine.adjustCamera(dYaw, dPitch, dDist);
  },
});

// 開場畫面（載入畫面 + 點擊進入）：點擊進入時解除暫停。
// onEnter 在點擊事件裡同步執行，所以這裡播的音效、以及 BGM 的自動播放解鎖都算使用者啟用。
const splash = new SplashScreen({
  onEnter: () => {
    soundEngine.playPortal();
    if (engine) {
      engine.setPaused(false);
      engine.setRenderMode('full');
    }
  },
});

const onlineHUD = new OnlineHUD({ session });
onlineHUD.trackHeader(document.querySelector('.hud-top'));

const quizUI = new QuizUI({
  onModalToggle: (isOpen) => {
    if (engine) {
      engine.setPaused(isOpen);
      engine.setRenderMode(isOpen ? 'background' : 'full');
    }
  },
  // 「觀看動作」會暫時露出清晰的 3D 場景，這段期間恢復全速
  onPeekToggle: (isPeeking) => {
    if (engine) engine.setRenderMode(isPeeking ? 'full' : 'background');
  },
  onProgressChange: (state) => {
    if (engine) engine.syncClearedStalls(state.clearedStalls);
  },
  onTriggerStallAction: (stallId, msg, celebrate) => {
    if (!engine) return;
    const stall = engine.getStallById(stallId);
    if (stall) {
      stall.triggerAction(msg, celebrate);
    }
    if (celebrate && engine.player) {
      engine.player.triggerCelebrate();
    }
  },
  onGotoStall: (stallId) => {
    if (!engine) return;
    // 切到夜市（有過場）之後，再把玩家擺到攤位前面
    const placeAtStall = () => {
      const target = engine.getStallById(stallId);
      if (target) {
        const pt = target.getInteractPoint();
        engine.player.setPosition(pt.x, pt.z);
        engine.player.group.rotation.y = Math.PI;
      }
    };
    if (engine.activeZone !== 'nightmarket') engine.travelToZone('nightmarket', placeAtStall);
    else placeAtStall();
  },
});

// 比賽中／練習中的答對與答錯交給房間計分，不寫入單機存檔
session.on('change', (snap) => {
  const on = snap.phase !== 'offline' && snap.phase !== 'joining';
  quizUI.setCompetition(on ? { onCorrect: (zone) => session.recordCorrect(zone), onWrong: () => session.recordWrong() } : null);
  onlineCountEl.classList.toggle('hidden', !on);
  onlineCountEl.textContent = `${snap.players.length}/${snap.maxPlayers}`;
  btnOnline.classList.toggle('is-live', on);
});

// 過年圍爐：親戚答題視窗（進度自己存，與夜市護照分開）
const reunionUI = new ReunionUI({
  quizUI,
  onProgressChange: (cleared) => {
    if (engine) engine.syncClearedRelatives(cleared);
  },
  onGotoRelative: (relativeId) => {
    if (!engine) return;
    const placeAtRelative = () => {
      const target = engine.getStallById(relativeId);
      if (target) {
        const pt = target.getInteractPoint();
        engine.player.setPosition(pt.x, pt.z);
        engine.player.group.rotation.y = Math.atan2(target.config.worldX - pt.x, target.config.worldZ - pt.z);
      }
    };
    if (engine.activeZone !== 'reunion') engine.travelToZone('reunion', placeAtRelative);
    else placeAtRelative();
  },
});

// 以下是需要 3D 引擎的部分
async function startGame() {
  // 建立 3D 場景很吃主執行緒與顯示卡，等開場動畫播完再開始，動畫才會順
  holdLoading(); // 這段等待期間，載入進度不能被當成「已經載完」
  await splash.introDone();

  engine = new GameEngine3D(container, {
    transition: new ZoneTransition(), // 區域切換的過場動畫（不傳就是立即切換）
    onZoneChange: (zoneId) => {
      bgmManager.playZone(zoneId);
      [
        [btnZoneLearning, 'learning'],
        [btnZoneNightmarket, 'nightmarket'],
        [btnZoneReunion, 'reunion'],
      ].forEach(([btn, id]) => {
        btn.classList.toggle('active', zoneId === id);
        btn.setAttribute('aria-selected', String(zoneId === id));
      });
    },
    // 線上對戰：練習期間與倒數時不能自己切換場景；比賽開始後才放行
    canTravelToZone: (zoneId, fromZone) => !session.active || (session.canTravel && zoneId !== fromZone),
    onTravelBlocked: (zoneId) => {
      if (!session.active || zoneId === engine.activeZone) return;
      soundEngine.playWrong();
      onlineHUD.toast(session.phase === 'lobby' ? '要等所有人過河、房主開賽後才能切換場景' : '比賽還沒開始，先在這裡準備！');
    },
    // 每一幀把自己的位置交給房間（內部會節流），並偵測是否已過河
    onPlayerState: (state) => {
      if (!session.active) return;
      session.updateLocal(state);
      if (session.phase === 'lobby' && !session.me?.crossed && engine.hasCrossedRiver()) {
        soundEngine.playCorrect();
        session.setCrossed(true);
        onlineHUD.toast('過河成功！等其他玩家過河，再由房主開賽');
      }
    },
    // 引擎每一幀都會呼叫：文字有變才寫入 DOM，避免按鈕不斷重新排版
    onProximityChange: (nearestStall, nearPortal) => {
      let label = null;
      if (nearPortal) label = nearPortal.fabLabel || '切換區域 (E)';
      else if (nearestStall) label = `開啟 ${nearestStall.name} (E)`;
      interactFab.classList.toggle('hidden', label === null);
      if (label !== null && interactFabLabel.textContent !== label) interactFabLabel.textContent = label;
    },
    onOpenStall: (stall) => {
      if (stall.config.kind === 'relative') {
        reunionUI.open(stall.config);
      } else if (stall.id === 'gold_pan') {
        quizUI.openGoldPanning();
      } else if (stall.id === 'zhuyin_board') {
        quizUI.openCompendium('initials');
      } else if (stall.id === 'combo_lab') {
        quizUI.openComboLab();
      } else if (stall.id === 'tone_desk') {
        quizUI.openToneDesk();
      } else {
        quizUI.openStallChallenge(stall.config);
      }
    },
  });

  // 開場畫面還在時先鎖住移動與互動，點擊進入後由 onEnter 解除
  engine.setPaused(splash.active);
  if (splash.active) engine.setRenderMode('hidden');

  // 初始化 HUD 與已解鎖星號狀態
  quizUI.updateHUD();
  engine.syncClearedStalls(quizUI.state.clearedStalls);
  engine.syncClearedRelatives(reunionUI.cleared);
  engine.setZone('learning');
  engine.start();
  // 模型、音樂、發音檔與三個場景都準備好之後，開場畫面才會開放進入
  preloadAll({ engine, bgm: bgmManager, sfx: soundEngine });

  // 區域切換按鈕
  btnZoneLearning.onclick = () => {
    soundEngine.playPortal();
    engine.travelToZone('learning');
  };

  btnZoneNightmarket.onclick = () => {
    soundEngine.playPortal();
    engine.travelToZone('nightmarket');
  };

  btnZoneReunion.onclick = () => {
    soundEngine.playPortal();
    engine.travelToZone('reunion');
  };

  // 頂部進度開啟圖鑑／護照
  btnGoldBook.onclick = () => {
    soundEngine.playClick();
    quizUI.openCompendium('initials');
  };

  document.getElementById('btn-reunion-log').onclick = () => {
    soundEngine.playClick();
    reunionUI.openLog();
  };

  btnPassport.onclick = () => {
    soundEngine.playClick();
    quizUI.openNightMarketPassport();
  };

  // 角色商店：以積分購買並裝備皮膚
  const skinLabelEl = document.getElementById('hud-skin-label');
  const skinInventory = new SkinInventory();

  function applySkin(skin) {
    if (!skin) return;
    session.setProfile({ skin: skin.id });
    if (skinLabelEl) skinLabelEl.textContent = skin.name;
    engine.setCharacterSkin(skin.id);
  }

  // 寵物：同一套擁有／裝備邏輯，存檔鍵分開
  const petInventory = new SkinInventory({
    catalog: PET_CATALOG,
    storageKey: 'zhuyin_pet_inventory_v1',
    defaultId: DEFAULT_PET_ID,
  });
  const applyPet = (pet) => {
    engine.setPet(pet.id);
    session.setProfile({ pet: pet.id });
  };

  const skinShop = new SkinShopUI({
    quizUI,
    inventory: skinInventory,
    onEquip: applySkin,
    petInventory,
    onEquipPet: applyPet,
  });

  // 還原上次帶著的寵物（引擎預設就是小螃蟹）
  engine.setPet(petInventory.equipped);

  // 還原上次裝備的皮膚（預設角色不需重新載入）
  if (skinInventory.equipped !== 'boy') applySkin(getSkin(skinInventory.equipped));
  else if (skinLabelEl) skinLabelEl.textContent = getSkin('boy').name;

  // 線上對戰：把房間資料接到 3D 場景與畫面
  const remoteStates = new Map();
  engine.setRemoteStateSource(() => {
    remoteStates.clear();
    session.players.forEach((p, id) => {
      if (id !== session.selfId && !p.left) remoteStates.set(id, p);
    });
    return remoteStates;
  });
  const syncRoster = (snap) => {
    engine.setRemoteRoster(
      snap.players.filter((p) => !p.isSelf && !p.left).map((p) => ({ id: p.id, name: p.name, skin: p.skin, pet: p.pet, isHost: p.isHost }))
    );
  };
  session.on('change', syncRoster);
  session.on('celebrate', ({ id }) => engine.remotePlayers.celebrate(id));
  // 回到九份學堂南岸重新開始（加入房間、再來一局）
  const toStart = () => engine.travelToZone('learning', null, { force: true });

  const lobby = new OnlineLobbyUI({
    quizUI,
    session,
    getProfile: () => ({ skin: skinInventory.equipped, pet: petInventory.equipped }),
    onEntered: (code) => {
      quizUI.closeModal();
      toStart();
      history.replaceState(null, '', location.pathname);
      onlineHUD.toast(`已進入房間 ${code}：先走過溪上的橋到北岸`, 5000);
    },
  });
  onlineHUD.onOpenResults = () => lobby.open();
  btnOnline.onclick = () => {
    soundEngine.playClick();
    lobby.open();
  };

  session.on('countdown', () => quizUI.closeModal()); // 倒數時收起視窗，大家一起看 3、2、1
  session.on('raceEnd', () => quizUI.closeModal()); // 時間到，進行中的題目直接結束
  session.on('rematch', () => {
    toStart();
    onlineHUD.toast('新的一局！先過河，等房主開賽');
  });
  session.on('results', ({ matchId, mine }) => {
    let granted = null;
    if (mine?.reward && rewardLedger.claim(matchId)) {
      quizUI.awardScore(mine.reward, false); // 直接進原本的積分錢包，可買角色與寵物
      granted = { reward: mine.reward, balance: quizUI.state.score };
    }
    lobby.openResults(granted);
  });
  session.on('closed', ({ reason }) => {
    syncRoster({ players: [] });
    if (reason === 'kicked') onlineHUD.toast('你被房主請出房間了', 4500);
  });
  session.on('notice', (n) => {
    if (n.kind === 'peer-left') onlineHUD.toast(`${n.name} 離開了房間`);
    else if (n.kind === 'you-are-host') onlineHUD.toast('原房主離開了，現在由你擔任房主', 4500);
    else if (n.kind === 'new-host') onlineHUD.toast(`${n.name} 成為新的房主`);
  });

  // 從邀請連結（?room=）進來：開啟加入畫面並填好房號，等開場畫面結束後再顯示
  const invited = readRoomFromUrl();
  if (invited) {
    const wait = setInterval(() => {
      if (splash.active) return;
      clearInterval(wait);
      lobby.open({ prefillCode: invited });
    }, 400);
  }

  btnSkin.onclick = () => {
    soundEngine.playClick();
    skinShop.open();
  };

  // 視角控制列
  document.getElementById('btn-cam-left').onclick = () => {
    soundEngine.playClick();
    engine.adjustCamera(0.32, 0, 0);
  };
  document.getElementById('btn-cam-right').onclick = () => {
    soundEngine.playClick();
    engine.adjustCamera(-0.32, 0, 0);
  };
  document.getElementById('btn-cam-up').onclick = () => {
    soundEngine.playClick();
    engine.adjustCamera(0, 0.12, 0);
  };
  document.getElementById('btn-cam-down').onclick = () => {
    soundEngine.playClick();
    engine.adjustCamera(0, -0.12, 0);
  };
  document.getElementById('btn-cam-in').onclick = () => {
    soundEngine.playClick();
    engine.adjustCamera(0, 0, -2.0);
  };
  document.getElementById('btn-cam-out').onclick = () => {
    soundEngine.playClick();
    engine.adjustCamera(0, 0, 2.0);
  };
  document.getElementById('btn-cam-reset').onclick = () => {
    soundEngine.playClick();
    engine.resetCamera();
  };


  // 浮動互動鈕
  interactFab.onclick = () => {
    engine.interactNearest();
  };

  // 虛擬方向鍵控制
  document.querySelectorAll('.dpad-btn').forEach((btn) => {
    const dx = Number(btn.dataset.x || 0);
    const dz = Number(btn.dataset.z || 0);

    const press = (e) => {
      e.preventDefault();
      engine.setVirtualInput(dx, dz);
    };
    const release = (e) => {
      e.preventDefault();
      engine.setVirtualInput(0, 0);
    };

    btn.addEventListener('mousedown', press);
    btn.addEventListener('mouseup', release);
    btn.addEventListener('mouseleave', release);
    btn.addEventListener('touchstart', press, { passive: false });
    btn.addEventListener('touchend', release, { passive: false });
  });
}

startGame();
