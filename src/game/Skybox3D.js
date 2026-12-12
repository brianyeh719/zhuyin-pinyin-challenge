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
 */

const DOME_RADIUS = 100;
const SKY_RADIUS = 92;

const ZONE_PRESETS = {
  learning: {
    stars: { count: 220, minElev: 16, fadeSpan: 14, size: [1.4, 3.0], tints: ['#ffffff', '#cfe0ff', '#fff0d0'] },
    lanterns: 14,
    fireworks: false,
  },
  nightmarket: {
    stars: { count: 420, minElev: 2, fadeSpan: 14, size: [1.3, 3.2], tints: ['#ffffff', '#ffd9f0', '#d6e8ff'] },
    lanterns: 9,
    fireworks: false,
  },
  reunion: {
    stars: { count: 260, minElev: 4, fadeSpan: 14, size: [1.2, 2.8], tints: ['#fff5dd', '#ffe3b8', '#ffffff'] },
    lanterns: 0,
    fireworks: true,
  },
};

const FIREWORK_PALETTES = [
  ['#ffd35a', '#ff7a2f'],
  ['#ff4d6d', '#ffb0c0'],
  ['#5ee7ff', '#7b8cff'],
  ['#ffe9a8', '#ffffff'],
  ['#ff8a3d', '#ffd86b'],
  ['#c77dff', '#ff9bd2'],
];

const dirFromAngles = (azimuthRad, elevationRad, out = new THREE.Vector3()) =>
  out.set(
    Math.cos(elevationRad) * Math.cos(azimuthRad),
    Math.sin(elevationRad),
    Math.cos(elevationRad) * Math.sin(azimuthRad)
  );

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

    this._buildStars();
    this._buildLanterns();
    this._buildFireworks();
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
      depthTest: false,
      depthWrite: false,
      toneMapped: false, // 保持貼圖原本的色彩，不被 ACES 色調映射壓暗
    });
    const dome = new THREE.Mesh(this.domeGeometry, material);
    dome.renderOrder = -1000;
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
  _buildLanterns() {
    const cvs = document.createElement('canvas');
    cvs.width = 64;
    cvs.height = 96;
    const c = cvs.getContext('2d');
    const halo = c.createRadialGradient(32, 52, 2, 32, 52, 32);
    halo.addColorStop(0, 'rgba(255,190,90,0.85)');
    halo.addColorStop(0.45, 'rgba(255,140,60,0.28)');
    halo.addColorStop(1, 'rgba(255,120,40,0)');
    c.fillStyle = halo;
    c.fillRect(0, 0, 64, 96);
    const body = c.createLinearGradient(0, 28, 0, 76);
    body.addColorStop(0, '#ffe6a8');
    body.addColorStop(1, '#ff9a3c');
    c.fillStyle = body;
    c.beginPath();
    c.moveTo(22, 28);
    c.lineTo(42, 28);
    c.lineTo(46, 74);
    c.lineTo(18, 74);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(120,40,10,0.35)';
    c.fillRect(30, 28, 1.5, 46);
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;

    this.lanternGroup = new THREE.Group();
    this.lanterns = [];
    this.lanternTexture = tex;
    this.group.add(this.lanternGroup);
  }

  _setupLanterns(count) {
    this.lanterns.forEach((l) => {
      this.lanternGroup.remove(l.sprite);
      l.sprite.material.dispose();
    });
    this.lanterns = [];
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.lanternTexture,
          transparent: true,
          depthWrite: false,
          fog: false,
          toneMapped: false,
          blending: THREE.AdditiveBlending,
        })
      );
      sprite.renderOrder = -800;
      const scale = 2.2 + Math.random() * 2.2;
      sprite.scale.set(scale * 0.66, scale, 1);
      this.lanternGroup.add(sprite);
      const l = { sprite, az: 0, el: 0, speed: 0, sway: 0 };
      this._respawnLantern(l, true);
      this.lanterns.push(l);
    }
    this.lanternGroup.visible = count > 0;
  }

  _respawnLantern(l, scatter) {
    l.az = Math.random() * Math.PI * 2;
    l.el = scatter ? THREE.MathUtils.degToRad(-12 + Math.random() * 46) : THREE.MathUtils.degToRad(-13);
    l.speed = THREE.MathUtils.degToRad(0.35 + Math.random() * 0.5); // 每秒上升的角度
    l.sway = Math.random() * Math.PI * 2;
  }

  _updateLanterns(dt) {
    const v = new THREE.Vector3();
    for (const l of this.lanterns) {
      l.el += l.speed * dt;
      l.az += 0.004 * dt;
      const deg = THREE.MathUtils.radToDeg(l.el);
      if (deg > 38) this._respawnLantern(l, false);
      const swayAz = l.az + Math.sin(this.time * 0.5 + l.sway) * 0.012;
      dirFromAngles(swayAz, l.el, v).multiplyScalar(SKY_RADIUS * 0.98);
      l.sprite.position.copy(v);
      // 低處（還在地平線建築後面）淡入、高處淡出
      l.sprite.material.opacity = smoothstep(-13, -6, deg) * (1 - smoothstep(30, 38, deg)) * 0.95;
    }
  }

  /* ---------- 煙火（過年圍爐） ---------- */
  _buildFireworks() {
    this.fireworkGroup = new THREE.Group();
    this.fireworkGroup.visible = false;
    this.group.add(this.fireworkGroup);
    this.fireworks = [];

    const N = 90;
    const dirs = new Float32Array(N * 3);
    const speeds = new Float32Array(N);
    const mix = new Float32Array(N);
    const sizes = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      // 球面均勻分布的方向；少數粒子速度較慢，形成內層的光球
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      dirs.set([r * Math.cos(a), u, r * Math.sin(a)], i * 3);
      speeds[i] = i < N * 0.3 ? 0.55 + Math.random() * 0.2 : 0.9 + Math.random() * 0.15;
      mix[i] = Math.random();
      sizes[i] = 0.7 + Math.random() * 0.8;
    }
    this.fireworkBaseGeometry = new THREE.BufferGeometry();
    this.fireworkBaseGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.fireworkBaseGeometry.setAttribute('aDir', new THREE.BufferAttribute(dirs, 3));
    this.fireworkBaseGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.fireworkBaseGeometry.setAttribute('aMix', new THREE.BufferAttribute(mix, 1));
    this.fireworkBaseGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    for (let i = 0; i < 5; i++) {
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uT: { value: -1 }, // 秒；< 0 表示尚未發射
          uLife: { value: 2.6 },
          uRadius: { value: 15 },
          uSize: { value: 7 },
          uPR: { value: this.pixelRatio },
          uColorA: { value: new THREE.Color('#ffd35a') },
          uColorB: { value: new THREE.Color('#ff7a2f') },
        },
        vertexShader: `
          attribute vec3 aDir;
          attribute float aSpeed;
          attribute float aMix;
          attribute float aSize;
          uniform float uT;
          uniform float uLife;
          uniform float uRadius;
          uniform float uSize;
          uniform float uPR;
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          varying float vA;
          varying vec3 vC;
          void main() {
            float t = max(uT, 0.0);
            float k = 1.0 - exp(-2.6 * t);
            vec3 p = aDir * aSpeed * k * uRadius;
            p.y -= 0.9 * t * t; // 重力：後段會往下垂落
            float n = t / uLife;
            float flash = 1.0 + 2.2 * (1.0 - smoothstep(0.0, 0.12, n)); // 爆開瞬間特別亮
            float twinkle = 0.75 + 0.25 * sin(t * 30.0 + aMix * 60.0);
            vA = (uT < 0.0 ? 0.0 : 1.0) * (1.0 - smoothstep(0.45, 1.0, n)) * twinkle * flash;
            vC = mix(uColorA, uColorB, aMix);
            gl_PointSize = uSize * aSize * uPR * (1.0 - 0.45 * n);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: `
          varying float vA;
          varying vec3 vC;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float a = pow(max(0.0, 1.0 - d), 1.6);
            gl_FragColor = vec4(vC, clamp(a * vA, 0.0, 1.0));
            #include <colorspace_fragment>
          }
        `,
      });
      const points = new THREE.Points(this.fireworkBaseGeometry, material);
      points.frustumCulled = false;
      points.renderOrder = -700;
      this.fireworkGroup.add(points);
      this.fireworks.push({ points, material, age: -1 });
    }
    this.fireworkTimer = 0.6;
  }

  _launchFirework(fw) {
    const palette = FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
    fw.material.uniforms.uColorA.value.set(palette[0]);
    fw.material.uniforms.uColorB.value.set(palette[1]);
    fw.material.uniforms.uRadius.value = 6 + Math.random() * 5;
    fw.material.uniforms.uLife.value = 2.2 + Math.random() * 0.8;
    const az = Math.random() * Math.PI * 2;
    const el = THREE.MathUtils.degToRad(2 + Math.random() * 22); // 集中在鏡頭容易看到的低仰角
    fw.points.position.copy(dirFromAngles(az, el).multiplyScalar(SKY_RADIUS));
    fw.age = 0;
  }

  _updateFireworks(dt) {
    this.fireworkTimer -= dt;
    if (this.fireworkTimer <= 0) {
      const free = this.fireworks.find((f) => f.age < 0);
      if (free) this._launchFirework(free);
      this.fireworkTimer = 0.5 + Math.random() * 1.3;
    }
    for (const fw of this.fireworks) {
      if (fw.age < 0) continue;
      fw.age += dt;
      fw.material.uniforms.uT.value = fw.age;
      if (fw.age > fw.material.uniforms.uLife.value) {
        fw.age = -1;
        fw.material.uniforms.uT.value = -1;
      }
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
    this.fireworkGroup.visible = preset.fireworks;
    this.fireworks.forEach((f) => {
      f.age = -1;
      f.material.uniforms.uT.value = -1;
    });
    this.fireworkTimer = 0.4;

    // 背景閒置時先把其他場景的天空畫好，之後切換場景就不會卡
    if (!this._prewarmed) {
      this._prewarmed = true;
      const rest = Object.keys(ZONE_PRESETS).filter((z) => z !== zoneId);
      rest.forEach((z, i) => setTimeout(() => this._ensureDome(z), 800 + i * 400));
    }
  }

  update(dt, camera) {
    this.time += dt;
    this.group.position.copy(camera.position);
    this.starMaterial.uniforms.uTime.value = this.time;
    if (this.lanterns.length) this._updateLanterns(dt);
    if (this.fireworkGroup.visible) this._updateFireworks(dt);
  }
}
