import * as THREE from 'three';
import { createSkyCanvas } from './skyTextures.js';

/**
 * 天空盒：每個場景一張 Canvas 繪製的天空球，外加會動的星空閃爍、孔明燈與煙火。
 *
 * 與遊戲其他部分的耦合方式（刻意保持很小）：
 *   - new Skybox3D(scene)         建立
 *   - skybox.setZone(zoneId)      切換場景時呼叫
 *   - skybox.update(dt, camera)   每幀呼叫一次（讓天空跟著鏡頭，永遠在無限遠處）
 *
 * 渲染細節
 *   - 天空球半徑 100（鏡頭遠裁切面為 130），關閉深度測試／寫入與霧，並最先繪製。
 *   - 星星、孔明燈、煙火放在半徑 92 處，開深度測試，所以場景裡的建築會正確地擋住它們。
 *
 * 讓孔明燈與煙火「看得見」
 *   遊戲鏡頭是俯視角（預設往下約 30°，圍爐區約 45°），畫面最上緣其實只到仰角 -9°（圍爐區 -24°），
 *   天空只會從畫面最上方露出一小條。所以孔明燈與煙火不再隨機散布在整個天球上，
 *   而是每幀用 update() 收到的鏡頭算出「目前畫面看得到的方位與仰角」，
 *   只在那個範圍內生成與回收：玩家旋轉或俯仰鏡頭時，它們會跟著補進新的可視範圍。
 */

const DOME_RADIUS = 100;
const SKY_RADIUS = 92;

const ZONE_PRESETS = {
  learning: {
    stars: { count: 220, minElev: 16, fadeSpan: 14, size: [1.4, 3.0], tints: ['#ffffff', '#cfe0ff', '#fff0d0'] },
    // 九份黃昏的天空本身是亮橘色，孔明燈要用「有深色邊框的紙燈」才不會糊進晚霞裡
    lanterns: {
      count: 52,
      size: [3.6, 6.6], // 燈身高度（世界單位，半徑 92 處約 2.2°～4.1°）
      speed: [0.4, 0.8], // 每秒上升的角度
      band: 9, // 活動帶高度（度）：從畫面上緣往下算，燈在這一帶生成、上升、飄出畫面（鏡頭抬高時會自動加高）
      centerBias: 0.4, // 0 = 左右均勻，1 = 明顯偏向畫面中央
      palette: [
        ['#fff3c4', '#ff9a2e'],
        ['#ffe08a', '#f2701a'],
        ['#ffd9b0', '#e8452c'],
      ],
    },
    fireworks: null,
  },
  nightmarket: {
    stars: { count: 420, minElev: 2, fadeSpan: 14, size: [1.3, 3.2], tints: ['#ffffff', '#ffd9f0', '#d6e8ff'] },
    lanterns: {
      count: 60, // 夜市畫面上緣大多被建築擋住，只剩兩座牌樓之間一塊天空，所以多放一些
      size: [3.4, 6.2],
      speed: [0.4, 0.8],
      band: 9,
      centerBias: 1,
      palette: [
        ['#fff3c4', '#ff9a2e'],
        ['#ffd2e6', '#e8458f'],
        ['#ffe6a0', '#f5a623'],
        ['#ffd0c4', '#e8452c'],
      ],
    },
    fireworks: null,
  },
  reunion: {
    stars: { count: 260, minElev: 4, fadeSpan: 14, size: [1.2, 2.8], tints: ['#fff5dd', '#ffe3b8', '#ffffff'] },
    lanterns: null,
    fireworks: {
      slots: 12, // 同時最多幾發
      interval: [0.35, 1.0], // 兩次發射間隔（秒）；原本是 0.5～1.8
      volleyChance: 0.35, // 發射後接著連發的機率
      // 煙火遵守遮擋規則（被後牆、地板、欄杆擋住）。圍爐預設是 45° 俯視，後牆與地板佔滿畫面，
      // 只有畫面左右兩側露出牆外的天空，所以爆點瞄準那兩個缺口（NDC：-1 ~ 1）。
      // 玩家把鏡頭抬低、露出更多天空時，同一組座標落在更高的天空，一樣看得到。
      overlay: false, // true 會取消深度遮擋，讓煙火疊在整個畫面上（不符合物理，但預設視角下最顯眼）
      // 預設視角下，左上缺口小、右上缺口大，所以兩側各自給一塊範圍與出現機率
      targets: [
        { weight: 0.35, x: [-1.08, -0.8], y: [0.45, 0.95] },
        { weight: 0.65, x: [0.5, 1.05], y: [0.5, 0.98] },
      ],
      radius: [9, 15], // 爆開半徑（世界單位，半徑 92 處約 5.6°～9°）
      life: [2.6, 3.6],
    },
  },
};

const FIREWORK_PALETTES = [
  ['#ffd35a', '#ff7a2f'],
  ['#ff4d6d', '#ffb0c0'],
  ['#5ee7ff', '#7b8cff'],
  ['#ffe9a8', '#ffffff'],
  ['#ff8a3d', '#ffd86b'],
  ['#c77dff', '#ff9bd2'],
  ['#7dffb0', '#fff27a'],
];

const dirFromAngles = (azimuthRad, elevationRad, out = new THREE.Vector3()) =>
  out.set(
    Math.cos(elevationRad) * Math.cos(azimuthRad),
    Math.sin(elevationRad),
    Math.cos(elevationRad) * Math.sin(azimuthRad)
  );

const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rand = (range) => range[0] + Math.random() * (range[1] - range[0]);
const rad = THREE.MathUtils.degToRad;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Skybox3D {
  constructor(scene) {
    this.scene = scene;
    this.time = 0;
    this.zoneId = null;
    this.pixelRatio = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

    this.group = new THREE.Group();
    this.group.frustumCulled = false;
    scene.add(this.group);

    this.domeGeometry = new THREE.SphereGeometry(DOME_RADIUS, 64, 40);
    this.domes = {}; // zoneId -> Mesh（延遲建立，避免一次畫三張圖造成開場卡頓）

    // 目前鏡頭畫面涵蓋的天空範圍（每幀由 _updateView 更新）
    this.view = { az: 0, elTop: 0, hfov: 1, vfov: 1 };
    this._camera = null;
    this._needsScatter = true;
    this._fwd = new THREE.Vector3();
    this._tmp = new THREE.Vector3();

    this._buildStars();
    this._buildLanterns();
    this._buildFireworks();
  }

  /** 由鏡頭算出「畫面現在看得到天空的哪一塊」：中心方位、畫面上緣仰角、水平／垂直視角 */
  _updateView(camera) {
    camera.updateMatrixWorld();
    camera.getWorldDirection(this._fwd);
    const vfov = rad(camera.fov);
    const v = this.view;
    v.az = Math.atan2(this._fwd.z, this._fwd.x);
    v.vfov = vfov;
    v.hfov = 2 * Math.atan(Math.tan(vfov / 2) * (camera.aspect || 1));
    v.elTop = Math.asin(THREE.MathUtils.clamp(this._fwd.y, -1, 1)) + vfov / 2;
  }

  /* ---------- 天空球 ---------- */
  _ensureDome(zoneId) {
    if (this.domes[zoneId]) return this.domes[zoneId];
    const texture = new THREE.CanvasTexture(createSkyCanvas(zoneId));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.BackSide,
      fog: false,
      depthTest: true,
      depthWrite: false,
      toneMapped: false, // 保持貼圖原本的色彩，不被 ACES 色調映射壓暗
    });
    // 深度固定在最遠處＋排在不透明物件最後畫：被場景擋住的像素不必再算天空，畫面不變
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n\tgl_Position.z = gl_Position.w;'
      );
    };
    const dome = new THREE.Mesh(this.domeGeometry, material);
    dome.renderOrder = 1000;
    dome.frustumCulled = false;
    dome.visible = false;
    this.group.add(dome);
    this.domes[zoneId] = dome;
    return dome;
  }

  /* ---------- 星星（閃爍） ---------- */
  _buildStars() {
    this.starMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPR: { value: this.pixelRatio },
        uFade0: { value: 0.1 },
        uFade1: { value: 0.3 },
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSize;
        attribute vec3 aTint;
        uniform float uTime;
        uniform float uPR;
        uniform float uFade0;
        uniform float uFade1;
        varying float vA;
        varying vec3 vC;
        void main() {
          float tw = 0.6 + 0.4 * sin(uTime * (0.8 + aPhase * 1.9) + aPhase * 40.0);
          float h = normalize(position).y;
          vA = tw * smoothstep(uFade0, uFade1, h);
          vC = aTint;
          gl_PointSize = aSize * uPR * (0.85 + 0.35 * tw);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying float vA;
        varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 2.0);
          gl_FragColor = vec4(vC, a * vA);
          #include <colorspace_fragment>
        }
      `,
    });
    this.stars = new THREE.Points(new THREE.BufferGeometry(), this.starMaterial);
    this.stars.renderOrder = -900;
    this.stars.frustumCulled = false;
    this.group.add(this.stars);
  }

  _setupStars(cfg) {
    const n = cfg.count;
    const pos = new Float32Array(n * 3);
    const phase = new Float32Array(n);
    const size = new Float32Array(n);
    const tint = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    const sinMin = Math.sin(THREE.MathUtils.degToRad(cfg.minElev));
    for (let i = 0; i < n; i++) {
      // 在 sin(仰角) 上均勻取樣，星星在球面上才會分布均勻
      const sy = sinMin + Math.random() * (1 - sinMin);
      const el = Math.asin(sy);
      dirFromAngles(Math.random() * Math.PI * 2, el, v).multiplyScalar(SKY_RADIUS);
      pos.set([v.x, v.y, v.z], i * 3);
      phase[i] = Math.random();
      size[i] = cfg.size[0] + Math.pow(Math.random(), 3) * (cfg.size[1] - cfg.size[0]);
      c.set(cfg.tints[Math.floor(Math.random() * cfg.tints.length)]);
      tint.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    this.stars.geometry.dispose();
    this.stars.geometry = g;
    this.starMaterial.uniforms.uFade0.value = sinMin;
    this.starMaterial.uniforms.uFade1.value = Math.sin(THREE.MathUtils.degToRad(cfg.minElev + cfg.fadeSpan));
  }

  /* ---------- 孔明燈 ---------- */
  _makeLanternTexture(light, dark) {
    const key = `${light}|${dark}`;
    this.lanternTextures = this.lanternTextures || {};
    if (this.lanternTextures[key]) return this.lanternTextures[key];

    const W = 128;
    const H = 192;
    const cvs = document.createElement('canvas');
    cvs.width = W;
    cvs.height = H;
    const c = cvs.getContext('2d');

    // 外圈暖光暈（不是 additive，所以在亮橘色晚霞上也看得到燈身輪廓）
    const halo = c.createRadialGradient(64, 112, 4, 64, 112, 64);
    halo.addColorStop(0, 'rgba(255,190,100,0.55)');
    halo.addColorStop(0.5, 'rgba(255,140,60,0.18)');
    halo.addColorStop(1, 'rgba(255,120,40,0)');
    c.fillStyle = halo;
    c.fillRect(0, 0, W, H);

    // 燈身：上窄下寬的紙燈，底部（火源處）最亮
    const top = { l: 46, r: 82, y: 50 };
    const bot = { l: 36, r: 92, y: 150 };
    const mid = new THREE.Color(dark).lerp(new THREE.Color(light), 0.5).getStyle();
    const body = c.createLinearGradient(0, top.y, 0, bot.y);
    body.addColorStop(0, dark);
    body.addColorStop(0.55, mid);
    body.addColorStop(0.9, light);
    body.addColorStop(1, '#fff6d0');
    c.beginPath();
    c.moveTo(top.l, top.y);
    c.lineTo(top.r, top.y);
    c.lineTo(bot.r, bot.y);
    c.lineTo(bot.l, bot.y);
    c.closePath();
    c.fillStyle = body;
    c.fill();

    // 兩側收暗，做出圓筒的立體感
    const side = c.createLinearGradient(bot.l, 0, bot.r, 0);
    side.addColorStop(0, 'rgba(90,25,5,0.65)');
    side.addColorStop(0.3, 'rgba(90,25,5,0)');
    side.addColorStop(0.7, 'rgba(90,25,5,0)');
    side.addColorStop(1, 'rgba(90,25,5,0.65)');
    c.fillStyle = side;
    c.fill();

    // 竹骨與上下緣
    c.strokeStyle = 'rgba(110,40,10,0.45)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(64, top.y);
    c.lineTo(64, bot.y);
    c.moveTo(55, top.y);
    c.lineTo(50, bot.y);
    c.moveTo(73, top.y);
    c.lineTo(78, bot.y);
    c.stroke();
    c.fillStyle = 'rgba(95,30,8,0.9)';
    c.fillRect(top.l - 1, top.y - 3, top.r - top.l + 2, 4);
    c.fillRect(bot.l - 1, bot.y - 1, bot.r - bot.l + 2, 4);

    // 底部火焰
    const flame = c.createRadialGradient(64, 156, 1, 64, 156, 20);
    flame.addColorStop(0, 'rgba(255,255,235,1)');
    flame.addColorStop(0.4, 'rgba(255,214,120,0.8)');
    flame.addColorStop(1, 'rgba(255,150,50,0)');
    c.fillStyle = flame;
    c.fillRect(30, 130, 68, 56);

    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lanternTextures[key] = tex;
    return tex;
  }

  _buildLanterns() {
    this.lanternGroup = new THREE.Group();
    this.lanterns = [];
    this.lanternCfg = null;
    this.group.add(this.lanternGroup);
  }

  _setupLanterns(cfg) {
    this.lanterns.forEach((l) => {
      this.lanternGroup.remove(l.sprite);
      l.sprite.material.dispose();
    });
    this.lanterns = [];
    this.lanternCfg = cfg;
    this.lanternGroup.visible = !!cfg;
    if (!cfg) return;

    for (let i = 0; i < cfg.count; i++) {
      const [light, dark] = cfg.palette[Math.floor(Math.random() * cfg.palette.length)];
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this._makeLanternTexture(light, dark),
          transparent: true,
          depthWrite: false,
          fog: false,
          toneMapped: false,
        })
      );
      sprite.renderOrder = -800;
      const h = rand(cfg.size);
      sprite.scale.set(h * 0.66, h, 1);
      this.lanternGroup.add(sprite);
      this.lanterns.push({ sprite, az: 0, el: 0, speed: 0, drift: 0, sway: 0, flick: 0, age: 0 });
    }
    this._needsScatter = true; // 下一幀拿到鏡頭後，再把它們撒進畫面的可視範圍
  }

  /**
   * 目前的活動帶高度（弧度）。預設視角的畫面上緣約在仰角 -9°，天空只露出最上面一小條，
   * 玩家把鏡頭抬低、畫面上緣升高時，多露出來的天空也要有燈，所以每高 1° 就多加 1°。
   */
  _lanternBand() {
    const extra = Math.max(0, THREE.MathUtils.radToDeg(this.view.elTop) + 9);
    return rad(this.lanternCfg.band + extra);
  }

  /** scatter=true：撒在整條活動帶上（剛進場景、或鏡頭大幅轉動時）；false：從活動帶底部重新升起 */
  _respawnLantern(l, scatter) {
    const cfg = this.lanternCfg;
    const v = this.view;
    const halfW = (v.hfov / 2) * 1.1; // 比畫面左右略寬，轉動鏡頭時邊緣不會空一塊
    // centerBias 越大越偏向畫面中央（用兩個亂數相加做三角分布），左右邊緣較疏
    const bias = cfg.centerBias;
    l.az = v.az + ((1 - bias) * (Math.random() * 2 - 1) + bias * (Math.random() + Math.random() - 1)) * halfW;
    const bandRad = this._lanternBand();
    l.el = scatter ? v.elTop + rad(2) - Math.random() * bandRad : v.elTop - bandRad + Math.random() * rad(4);
    l.speed = rad(rand(cfg.speed));
    l.drift = rad((Math.random() - 0.5) * 0.5);
    l.sway = Math.random() * Math.PI * 2;
    l.flick = 1.5 + Math.random() * 2.5;
    l.age = 0; // 重新淡入，避免突然冒出來
  }

  _updateLanterns(dt) {
    const cfg = this.lanternCfg;
    const v = this.view;
    const v3 = this._tmp;
    const bandRad = this._lanternBand();
    const halfW = (v.hfov / 2) * 1.1;
    const topLimit = v.elTop + rad(5); // 燈已經完全飄出畫面上緣
    const bottomLimit = v.elTop - bandRad - rad(8);

    if (this._needsScatter) {
      this._needsScatter = false;
      for (const l of this.lanterns) this._respawnLantern(l, true);
    }

    for (const l of this.lanterns) {
      l.age += dt;
      l.el += l.speed * dt;
      l.az += l.drift * dt;

      if (l.el > topLimit) {
        // 鏡頭突然往下壓時，燈會一次飄到上緣之外，這時改成整條撒開，避免全部擠在底部
        this._respawnLantern(l, l.el - topLimit > rad(8));
      } else if (l.el < bottomLimit || Math.abs(wrapPi(l.az - v.az)) > halfW + rad(8)) {
        this._respawnLantern(l, true); // 鏡頭旋轉／抬頭後落到畫面之外：搬到新的可視範圍
      }

      const swayAz = l.az + Math.sin(this.time * 0.5 + l.sway) * 0.012;
      dirFromAngles(swayAz, l.el, v3).multiplyScalar(SKY_RADIUS * 0.98);
      l.sprite.position.copy(v3);

      // 活動帶底部淡入，加上剛生成時的淡入；火光輕微閃動
      const deg = THREE.MathUtils.radToDeg(l.el - (v.elTop - bandRad));
      const flicker = 0.9 + 0.1 * Math.sin(this.time * l.flick + l.sway);
      l.sprite.material.opacity = smoothstep(0, 4, deg) * smoothstep(0, 1.6, l.age) * flicker;
    }
  }

  /* ---------- 煙火（過年圍爐） ---------- */
  _buildFireworks() {
    this.fireworkGroup = new THREE.Group();
    this.fireworkGroup.visible = false;
    this.group.add(this.fireworkGroup);
    this.fireworks = [];
    this.fireworkCfg = null;

    // ---- 爆開的粒子（共用一份幾何；最後一顆是爆開瞬間的大閃光 core）----
    const N = 150;
    const dirs = new Float32Array((N + 1) * 3);
    const speeds = new Float32Array(N + 1);
    const mix = new Float32Array(N + 1);
    const sizes = new Float32Array(N + 1);
    const core = new Float32Array(N + 1);
    for (let i = 0; i < N; i++) {
      // 球面均勻分布的方向；少數粒子速度較慢，形成內層的光球
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      dirs.set([r * Math.cos(a), u, r * Math.sin(a)], i * 3);
      speeds[i] = i < N * 0.3 ? 0.55 + Math.random() * 0.2 : 0.9 + Math.random() * 0.15;
      mix[i] = Math.random();
      sizes[i] = 0.8 + Math.random() * 0.9;
    }
    core[N] = 1;
    this.fireworkBaseGeometry = new THREE.BufferGeometry();
    this.fireworkBaseGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 3), 3));
    this.fireworkBaseGeometry.setAttribute('aDir', new THREE.BufferAttribute(dirs, 3));
    this.fireworkBaseGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.fireworkBaseGeometry.setAttribute('aMix', new THREE.BufferAttribute(mix, 1));
    this.fireworkBaseGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.fireworkBaseGeometry.setAttribute('aCore', new THREE.BufferAttribute(core, 1));

    // ---- 升空的火箭尾跡 ----
    const T = 18;
    const trailK = new Float32Array(T);
    for (let i = 0; i < T; i++) trailK[i] = i / (T - 1);
    this.rocketGeometry = new THREE.BufferGeometry();
    this.rocketGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(T * 3), 3));
    this.rocketGeometry.setAttribute('aK', new THREE.BufferAttribute(trailK, 1));

    this._fireworkSlots = 0;
    this.fireworkTimer = 0.6;
    this.volleyLeft = 0;
  }

  _makeFireworkSlot(depthTest) {
    const burstMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uT: { value: -1 }, // 爆開後經過的秒數；< 0 表示還沒爆
        uLife: { value: 3 },
        uRadius: { value: 12 },
        uSize: { value: 13 },
        uFlat: { value: 1 }, // 1 = 球形；越小越扁，搭配 uAxis 形成面向玩家的圓環
        uAxis: { value: new THREE.Vector3(0, 0, 1) },
        uPR: { value: this.pixelRatio },
        uColorA: { value: new THREE.Color('#ffd35a') },
        uColorB: { value: new THREE.Color('#ff7a2f') },
      },
      vertexShader: `
        attribute vec3 aDir;
        attribute float aSpeed;
        attribute float aMix;
        attribute float aSize;
        attribute float aCore;
        uniform float uT;
        uniform float uLife;
        uniform float uRadius;
        uniform float uSize;
        uniform float uFlat;
        uniform vec3 uAxis;
        uniform float uPR;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying float vA;
        varying vec3 vC;
        void main() {
          float t = max(uT, 0.0);
          float n = t / uLife;
          vec3 d = aDir - uAxis * dot(aDir, uAxis) * (1.0 - uFlat);
          float k = 1.0 - exp(-2.6 * t);
          vec3 p = d * aSpeed * k * uRadius;
          p.y -= 0.55 * t * t; // 重力：後段會往下垂落
          float alive = uT < 0.0 ? 0.0 : 1.0;
          float flash = 1.0 + 2.4 * (1.0 - smoothstep(0.0, 0.12, n)); // 爆開瞬間特別亮
          float twinkle = 0.7 + 0.3 * sin(t * 30.0 + aMix * 60.0);
          float sparkA = (1.0 - smoothstep(0.5, 1.0, n)) * twinkle * flash;
          float coreA = (1.0 - smoothstep(0.0, 0.2, n)) * 0.9;
          vA = alive * mix(sparkA, coreA, aCore);
          vC = mix(uColorA, uColorB, aMix);
          float sparkSize = uSize * aSize * (1.0 - 0.4 * n);
          float coreSize = uSize * 4.5 * (0.5 + 1.1 * smoothstep(0.0, 0.18, n));
          gl_PointSize = mix(sparkSize, coreSize, aCore) * uPR;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying float vA;
        varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 1.1);
          vec3 col = mix(vC, vec3(1.0), pow(max(0.0, 1.0 - d), 3.0) * 0.3); // 中心略偏白，更像真的火花，但保留顏色
          gl_FragColor = vec4(col, clamp(a * vA, 0.0, 1.0));
          #include <colorspace_fragment>
        }
      `,
    });
    const burst = new THREE.Points(this.fireworkBaseGeometry, burstMat);
    burst.frustumCulled = false;
    burst.renderOrder = -700;

    const rocketMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uP: { value: -1 }, // 升空進度 0 ~ 1；< 0 表示沒在飛
        uFrom: { value: new THREE.Vector3() },
        uTo: { value: new THREE.Vector3() },
        uSize: { value: 8 },
        uPR: { value: this.pixelRatio },
        uColor: { value: new THREE.Color('#ffd35a') },
      },
      vertexShader: `
        attribute float aK;
        uniform float uP;
        uniform vec3 uFrom;
        uniform vec3 uTo;
        uniform float uSize;
        uniform float uPR;
        varying float vA;
        void main() {
          float pr = clamp(uP, 0.0, 1.0);
          float e = 1.0 - (1.0 - pr) * (1.0 - pr); // 先快後慢，像火箭力道漸弱
          float s = e - aK * 0.2;
          vec3 p = mix(uFrom, uTo, max(s, 0.0));
          p += vec3(sin(aK * 37.0 + uP * 25.0), cos(aK * 29.0 + uP * 19.0), 0.0) * 0.22 * aK; // 尾巴的火星抖動
          float tail = 1.0 - aK;
          vA = (uP < 0.0 || uP >= 1.0 || s < 0.0) ? 0.0 : tail * tail;
          gl_PointSize = uSize * uPR * (0.3 + 0.7 * tail);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 1.6);
          vec3 col = mix(uColor, vec3(1.0, 0.95, 0.8), 0.55);
          gl_FragColor = vec4(col, clamp(a * vA, 0.0, 1.0));
          #include <colorspace_fragment>
        }
      `,
    });
    const rocket = new THREE.Points(this.rocketGeometry, rocketMat);
    rocket.frustumCulled = false;
    rocket.renderOrder = -690;

    this.fireworkGroup.add(burst, rocket);
    return { burst, burstMat, rocket, rocketMat, age: -1, rocketTime: 1, life: 3 };
  }

  _setupFireworks(cfg) {
    this.fireworkCfg = cfg;
    this.fireworkGroup.visible = !!cfg;
    // 煙火槽位依場景需要才建立（只有圍爐用得到），之後切換場景會重複使用
    while (cfg && this.fireworks.length < cfg.slots) this.fireworks.push(this._makeFireworkSlot(!cfg.overlay));
    this.fireworks.forEach((f) => this._resetFirework(f));
    this.fireworkTimer = 0.4;
    this.volleyLeft = 0;
  }

  _resetFirework(fw) {
    fw.age = -1;
    fw.burstMat.uniforms.uT.value = -1;
    fw.rocketMat.uniforms.uP.value = -1;
  }

  _launchFirework(fw) {
    const cfg = this.fireworkCfg;
    const cam = this._camera;
    const bu = fw.burstMat.uniforms;
    const ru = fw.rocketMat.uniforms;

    const palette = FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
    bu.uColorA.value.set(palette[0]);
    bu.uColorB.value.set(palette[1]);
    ru.uColor.value.set(palette[0]);
    bu.uRadius.value = rand(cfg.radius);
    fw.life = rand(cfg.life);
    bu.uLife.value = fw.life;
    fw.rocketTime = 0.7 + Math.random() * 0.4;

    // 爆開位置：直接在「鏡頭畫面」上抽一點（NDC），再換算成天空方向，保證在玩家視野內
    let pick = Math.random() * cfg.targets.reduce((a, t) => a + t.weight, 0);
    const target = cfg.targets.find((t) => (pick -= t.weight) < 0) || cfg.targets[0];
    this._tmp
      .set(rand(target.x), rand(target.y), 0.5)
      .unproject(cam)
      .sub(cam.position)
      .normalize();
    const az = Math.atan2(this._tmp.z, this._tmp.x);
    const el = Math.asin(THREE.MathUtils.clamp(this._tmp.y, -1, 1));
    fw.burst.position.copy(dirFromAngles(az, el).multiplyScalar(SKY_RADIUS));

    // 火箭從爆開點下方約 10°～16° 升起
    const rise = rad(10 + Math.random() * 6);
    ru.uTo.value.copy(fw.burst.position);
    ru.uFrom.value.copy(dirFromAngles(az + (Math.random() - 0.5) * 0.08, el - rise).multiplyScalar(SKY_RADIUS));

    // 約三成是面向玩家的圓環，其餘是球形
    if (Math.random() < 0.3) {
      bu.uFlat.value = 0.06;
      bu.uAxis.value.copy(fw.burst.position).normalize().negate();
    } else {
      bu.uFlat.value = 1;
    }
    fw.age = 0;
  }

  _updateFireworks(dt) {
    const cfg = this.fireworkCfg;
    this.fireworkTimer -= dt;
    if (this.fireworkTimer <= 0) {
      const free = this.fireworks.find((f) => f.age < 0);
      if (free) this._launchFirework(free);
      if (this.volleyLeft > 0) {
        this.volleyLeft--;
        this.fireworkTimer = 0.12 + Math.random() * 0.2; // 連發：幾發幾乎同時升空
      } else {
        this.volleyLeft = Math.random() < cfg.volleyChance ? 1 + Math.floor(Math.random() * 2) : 0;
        this.fireworkTimer = rand(cfg.interval);
      }
    }
    for (const fw of this.fireworks) {
      if (fw.age < 0) continue;
      fw.age += dt;
      fw.rocketMat.uniforms.uP.value = fw.age < fw.rocketTime ? fw.age / fw.rocketTime : -1;
      fw.burstMat.uniforms.uT.value = fw.age - fw.rocketTime; // 火箭還在飛時為負值＝先不顯示
      if (fw.age > fw.rocketTime + fw.life) this._resetFirework(fw);
    }
  }

  /* ---------- 對外介面 ---------- */
  setZone(zoneId) {
    if (this.zoneId === zoneId) return;
    const preset = ZONE_PRESETS[zoneId] || ZONE_PRESETS.nightmarket;
    this.zoneId = zoneId;

    Object.values(this.domes).forEach((d) => (d.visible = false));
    this._ensureDome(zoneId).visible = true;

    this._setupStars(preset.stars);
    this._setupLanterns(preset.lanterns);
    this._setupFireworks(preset.fireworks);

    // 背景閒置時先把其他場景的天空畫好，之後切換場景就不會卡
    if (!this._prewarmed) {
      this._prewarmed = true;
      const rest = Object.keys(ZONE_PRESETS).filter((z) => z !== zoneId);
      rest.forEach((z, i) => setTimeout(() => this._ensureDome(z), 800 + i * 400));
    }
  }

  update(dt, camera) {
    this.time += dt;
    this._camera = camera;
    this.group.position.copy(camera.position);
    this.starMaterial.uniforms.uTime.value = this.time;
    this._updateView(camera);
    if (this.lanternCfg) this._updateLanterns(dt);
    if (this.fireworkCfg) this._updateFireworks(dt);
  }
}
