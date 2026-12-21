import * as THREE from 'three';
import { NIGHT_MARKET_STALLS, LEARNING_STATIONS } from '../data/stallsData.js';
import { Stall3D } from './Stall3D.js';
import { assetLoader } from './AssetLoader3D.js';
import { River3D } from './River3D.js';
import { RELATIVES } from '../data/reunionData.js';
import { Relative3D } from './Relative3D.js';
import {
  createWoodFloorTexture,
  createRoundCarpetTexture,
  createFuTexture,
  createCoupletTexture,
  createBannerTexture,
} from './reunionAssets.js';
import {
  createCobblestoneTexture,
  createJiufenGroundTexture,
  createArchPlaqueTexture,
  createBubbleSpriteTexture,
  createGlowHaloTexture,
} from './textureUtils.js';
import { surfaceMaterial, texturedBox, cylinderUV, addBumpFromMap } from './surfaceTextures.js';
import { Fence3D } from './Fence3D.js';

// 各區地板（PlaneGeometry）的尺寸 [寬 x, 深 z]；地板以場景原點為中心。柵欄外側的地面要鋪到地板邊緣，所以共用這份數字。
const FLOOR_SIZE = {
  learning: [36, 30],
  nightmarket: [52, 42],
  reunion: [36, 32],
};

// Player3D 會把角色中心限制在 bounds 內縮 (radius 0.62 + 0.2) = 0.82 的範圍內。
// 想讓角色停在柵欄內側約 0.55 的位置（身體剛好貼近欄杆），bounds 就要比柵欄中心線再外推 0.82 - 0.55 = 0.27。
const FENCE_WALK_MARGIN = 0.27;
const TABLE_SPIN_SPEED = 0.6; // 圍爐圓桌旋轉速度（弧度／秒），約 10 秒一圈

function boundsFromFence(rect, margin = FENCE_WALK_MARGIN) {
  return { minX: rect.minX - margin, maxX: rect.maxX + margin, minZ: rect.minZ - margin, maxZ: rect.maxZ + margin };
}

/**
 * 三區域 3D 地圖場景管理器（全面採用 Kenney CC0 精緻 3D 場景物件）
 * 1. learning（學習區：九份淘金與注音學堂）
 * 2. nightmarket（練習區：台灣夜市 17 攤雙拼挑戰）
 * 3. reunion（過年圍爐：被 14 位親戚圍住，聽一句話、寫出關鍵字的注音／拼音）
 */
export class World3D {
  constructor(scene) {
    this.scene = scene;
    this.glowTex = createGlowHaloTexture();
    this.zoneGroups = {
      learning: new THREE.Group(),
      nightmarket: new THREE.Group(),
      reunion: new THREE.Group(),
    };
    this.stallsByZone = {
      learning: [],
      nightmarket: [],
      reunion: [],
    };
    this.collidersByZone = {
      learning: [],
      nightmarket: [],
      reunion: [],
    };
    // 每個區域可以有多扇門：portals[zoneId] = [{ x, z, targetZone, fabLabel, ring, sprite, colliders }, ...]
    this.portals = { learning: [], nightmarket: [], reunion: [] };
    // 柵欄中心線圍出的矩形（每區一個，包住該區所有物件）。角色可走的邊界由它推算，柵欄與邊界不會各改各的。
    this.fenceRectByZone = {
      learning: { minX: -13.5, maxX: 13.5, minZ: -12.0, maxZ: 14.0 },
      nightmarket: { minX: -19.8, maxX: 19.8, minZ: -15.4, maxZ: 15.4 },
      reunion: { minX: -11.8, maxX: 11.8, minZ: -12.7, maxZ: 11.8 },
    };
    this.boundsByZone = {
      learning: boundsFromFence(this.fenceRectByZone.learning),
      nightmarket: boundsFromFence(this.fenceRectByZone.nightmarket),
      reunion: boundsFromFence(this.fenceRectByZone.reunion),
    };
    this.spawnByZone = {
      learning: { x: 0, z: 11.5 },
      nightmarket: { x: 0, z: -2.2 },
      reunion: { x: 0, z: 2.7 },
    };

    this.lanternStrings = [];
    this.fireflies = [];
    this.rivers = [];
    this.reunionSteam = [];
    this.time = 0;

    this._buildLearningZone();
    this._buildNightMarketZone();
    this._buildReunionZone();

    this.scene.add(this.zoneGroups.learning);
    this.scene.add(this.zoneGroups.nightmarket);
    this.scene.add(this.zoneGroups.reunion);
  }

  _buildArchwayPortal(parentGroup, title, plaqueBg, x, z, targetZone, titleEn = '', opts = {}) {
    const arch = new THREE.Group();
    arch.position.set(x, 0, z);

    // 紅漆柱樑、藍琉璃瓦、金色脊飾（貼圖與材質由 surfaceTextures 快取共用）
    const redMat = surfaceMaterial('lacquer', { bump: 0.5, props: { roughness: 0.42 } });
    const roofMat = surfaceMaterial('roofTile', { bump: 1.2, props: { roughness: 0.4 } });
    const goldMat = surfaceMaterial('lacquer', {
      params: { base: [253, 224, 71], shade: [176, 128, 24] },
      bump: 0.3,
      props: { roughness: 0.28, metalness: 0.45 },
    });
    const stoneMat = surfaceMaterial('stoneBlock', { color: 0xdde3ec, bump: 1.0 });

    [-2.4, 2.4].forEach((px) => {
      const base = new THREE.Mesh(
        texturedBox(0.75, 0.42, 0.75, 0.8),
        stoneMat
      );
      base.position.set(px, 0.21, 0);
      const pillar = new THREE.Mesh(cylinderUV(new THREE.CylinderGeometry(0.26, 0.3, 3.6, 12), 1.6), redMat);
      pillar.position.set(px, 2.0, 0);
      pillar.castShadow = true;
      arch.add(base, pillar);
    });

    const beam = new THREE.Mesh(texturedBox(5.8, 0.46, 0.58, 1.6), redMat);
    beam.position.set(0, 3.55, 0);
    const roof1 = new THREE.Mesh(texturedBox(6.6, 0.4, 1.55, 1.6), roofMat);
    roof1.position.set(0, 4.15, 0);
    roof1.castShadow = true;
    const roof2 = new THREE.Mesh(texturedBox(4.6, 0.36, 1.15, 1.6), roofMat);
    roof2.position.set(0, 4.52, 0);
    const ridge = new THREE.Mesh(texturedBox(4.9, 0.16, 0.24, 1.6), goldMat);
    ridge.position.set(0, 4.74, 0);
    arch.add(beam, roof1, roof2, ridge);

    const plaqueTex = createArchPlaqueTexture(title, plaqueBg, '#fef08a', titleEn);
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(2.85, 1.0, 0.26),
      new THREE.MeshStandardMaterial({
        map: plaqueTex,
        emissive: 0xffe4a0,
        emissiveMap: plaqueTex,
        emissiveIntensity: 0.18,
      })
    );
    plaque.position.set(0, 3.35, 0.3);
    arch.add(plaque);

    [-1.8, 1.8].forEach(async (lx) => {
      const { object: lObj } = await assetLoader.createInstance('/assets3d/holiday/lantern-hanging.glb', {
        targetHeight: 0.9,
        alignBottom: false,
      });
      lObj.position.set(lx, 2.85, 0.38);
      arch.add(lObj);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xffb347,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.scale.set(2.0, 2.0, 1);
      halo.position.set(lx, 2.75, 0.38);
      arch.add(halo);
    });

    const portalRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.48, 32),
      new THREE.MeshBasicMaterial({
        color: targetZone === 'nightmarket' ? 0xfde047 : 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    portalRing.rotation.x = -Math.PI / 2;
    portalRing.position.set(0, 0.04, 0.9);
    arch.add(portalRing);

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createBubbleSpriteTexture(
          opts.promptText ||
            (targetZone === 'nightmarket'
              ? '按 E / 走入前往【夜市練習區】'
              : targetZone === 'reunion'
                ? '按 E / 走入前往【過年圍爐】'
                : '按 E / 走入回到【學習區】'),
          'prompt'
        ),
        transparent: true,
        depthTest: false,
      })
    );
    sprite.position.set(0, 5.25, 0);
    sprite.scale.set(4.4, 0.92, 1);
    sprite.renderOrder = 20; // 同攤位氣泡：不能被半透明的河面蓋住
    sprite.visible = false;
    arch.add(sprite);

    parentGroup.add(arch);

    return {
      x,
      z: z + 0.9,
      targetZone,
      fabLabel:
        opts.fabLabel ||
        (targetZone === 'nightmarket'
          ? '進入夜市練習區 (E)'
          : targetZone === 'reunion'
            ? '前往過年圍爐 (E)'
            : '返回九份學堂 (E)'),
      ring: portalRing,
      sprite,
      colliders: [
        { minX: x - 2.85, maxX: x - 1.95, minZ: z - 0.45, maxZ: z + 0.45 },
        { minX: x + 1.95, maxX: x + 2.85, minZ: z - 0.45, maxZ: z + 0.45 },
      ],
    };
  }

  _buildLanternString(parentGroup, y, z, xStart, xEnd, count) {
    const group = new THREE.Group();
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x3b1d0c });
    const length = xEnd - xStart;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, length, 6), cableMat);
    cable.rotation.z = Math.PI / 2;
    cable.position.set((xStart + xEnd) / 2, y, z);
    group.add(cable);

    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const lx = xStart + length * t;
      const sag = Math.sin(t * Math.PI) * 0.42;

      const pivot = new THREE.Group();
      pivot.position.set(lx, y - sag, z);

      assetLoader
        .createInstance('/assets3d/holiday/lantern-hanging.glb', {
          targetHeight: 0.65,
          alignBottom: false,
        })
        .then(({ object: lObj }) => {
          lObj.position.y = -0.32;
          pivot.add(lObj);
        });

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xffb347,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.scale.set(1.5, 1.5, 1);
      halo.position.y = -0.32;
      pivot.add(halo);

      group.add(pivot);
      this.lanternStrings.push({ pivot, phase: i * 0.7 });
    }

    parentGroup.add(group);
  }

  _placeProp(parentGroup, url, x, z, targetHeight, rotY = 0, colliders = null, colRadius = 0) {
    assetLoader.createInstance(url, { targetHeight }).then(({ object }) => {
      object.position.set(x, 0, z);
      object.rotation.y = rotY;
      parentGroup.add(object);
    });
    if (colliders && colRadius > 0) {
      colliders.push({
        minX: x - colRadius,
        maxX: x + colRadius,
        minZ: z - colRadius,
        maxZ: z + colRadius,
      });
    }
  }

  _buildBackgroundTown(parentGroup) {
    // 暮色灰泥牆（貼圖偏白灰，用色彩乘數染成夜市背景的紫藍色）與深紫瓦頂
    const houseMat = surfaceMaterial('plaster', { color: 0x6a5e9e, bump: 0.7, props: { roughness: 0.92 } });
    const roofMat = surfaceMaterial('roofTile', {
      params: { base: '#4a3f86', mid: '#5f53a6', edge: '#211a45' },
      bump: 1.2,
      props: { roughness: 0.7 },
    });
    const winMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });

    const buildings = [
      { x: -16, z: -17.5, w: 5.5, h: 6.2 },
      { x: -9.5, z: -18.0, w: 5.0, h: 7.4 },
      { x: 9.5, z: -18.0, w: 5.2, h: 6.8 },
      { x: 16, z: -17.5, w: 5.8, h: 6.0 },
    ];

    buildings.forEach((b) => {
      const g = new THREE.Group();
      g.position.set(b.x, 0, b.z);
      const body = new THREE.Mesh(texturedBox(b.w, b.h, 3.2, 2.2), houseMat);
      body.position.y = b.h / 2;
      const roof = new THREE.Mesh(texturedBox(b.w + 0.5, 0.5, 3.6, 1.6), roofMat);
      roof.position.y = b.h + 0.25;
      g.add(body, roof);

      for (let r = 0; r < 2; r++) {
        for (let c = -1; c <= 1; c += 2) {
          const win = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.95), winMat);
          win.position.set(c * 1.1, b.h - 1.5 - r * 1.7, 1.62);
          g.add(win);
        }
      }
      parentGroup.add(g);
    });
  }

  _buildFireflies(parentGroup, spreadX, spreadZ) {
    const tex = assetLoader.getSoftParticleTexture();
    const count = 42;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * spreadX;
      positions[i * 3 + 1] = 0.8 + Math.random() * 2.8;
      positions[i * 3 + 2] = (Math.random() - 0.5) * spreadZ;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: tex,
      color: 0xfef08a,
      size: 0.26,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    parentGroup.add(pts);
    this.fireflies.push(pts);
  }

  /** 在指定區域沿 fenceRectByZone 圍一圈柵欄（只負責外觀；角色能走的範圍見 boundsByZone） */
  _buildFence(zoneId, style, gaps = []) {
    const [w, d] = FLOOR_SIZE[zoneId];
    const fence = new Fence3D({
      rect: this.fenceRectByZone[zoneId],
      style,
      gaps,
      groundRect: { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 },
      glowTexture: this.glowTex,
    });
    this.zoneGroups[zoneId].add(fence.group);
    return fence;
  }

  _buildLearningZone() {
    const g = this.zoneGroups.learning;
    const colliders = this.collidersByZone.learning;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(...FLOOR_SIZE.learning),
      addBumpFromMap(new THREE.MeshStandardMaterial({ map: createJiufenGroundTexture(), roughness: 0.9 }), 0.8)
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    g.add(ground);

    // 九份山溪：蜿蜒的寬溪（水面約 4.4 寬），只有兩座木橋能過溪。
    // 視覺與碰撞由 River3D 以同一條中線／寬度產生，所以看得到水的地方就走不過去。
    const river = new River3D({ centerZ: 2.2, halfWidth: 2.2, bridgeXs: [-5.8, 5.8] });
    g.add(river.group);
    colliders.push(...river.colliders);
    this.rivers.push(river);

    // 溪邊岩石、花草、燈籠與大樹
    this._placeProp(g, '/assets3d/forest/rocks-high.glb', -9.5, 2.5, 1.4, 0.4, colliders, 0.8);
    this._placeProp(g, '/assets3d/forest/rocks-high.glb', 9.5, 2.5, 1.4, -0.5, colliders, 0.8);
    this._placeProp(g, '/assets3d/town/tree-high-round.glb', -11.2, -9.2, 4.6, 0.2);
    this._placeProp(g, '/assets3d/town/tree-high-round.glb', 11.2, -9.2, 4.6, -0.3);
    this._placeProp(g, '/assets3d/town/lantern.glb', -9.2, 6.2, 2.1, 0, colliders, 0.45);
    this._placeProp(g, '/assets3d/town/lantern.glb', 9.2, 6.2, 2.1, 0, colliders, 0.45);
    this._placeProp(g, '/assets3d/holiday/bench.glb', -6.8, 9.0, 0.95, 0, colliders, 0.7);
    this._placeProp(g, '/assets3d/holiday/bench.glb', 6.8, 9.0, 0.95, 0, colliders, 0.7);

    this._buildLanternString(g, 3.8, -7.2, -10.5, 10.5, 9);

    const portal = this._buildArchwayPortal(g, '前往夜市 ➔', '#1e3a8a', 0, -9.2, 'nightmarket', 'To the Night Market');
    this.portals.learning.push(portal);
    colliders.push(...portal.colliders);

    LEARNING_STATIONS.forEach((cfg, idx) => {
      const stall = new Stall3D(cfg, idx);
      g.add(stall.group);
      this.stallsByZone.learning.push(stall);
      colliders.push(stall.getCollider(), ...stall.getExtraColliders());
    });

    // 場景邊緣的木柵欄；溪水流出柵欄的地方留缺口（缺口只開在水面上，兩岸仍是柵欄）
    const fr = this.fenceRectByZone.learning;
    const waterGap = (side, x) => {
      const e = river.edgesAt(x);
      return { side, from: e.north - 0.3, to: e.south + 0.3 };
    };
    this._buildFence('learning', 'wood', [waterGap('west', fr.minX), waterGap('east', fr.maxX)]);

    this._buildFireflies(g, 24, 18);
  }

  _buildNightMarketZone() {
    const g = this.zoneGroups.nightmarket;
    const colliders = this.collidersByZone.nightmarket;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(...FLOOR_SIZE.nightmarket),
      addBumpFromMap(new THREE.MeshStandardMaterial({ map: createCobblestoneTexture(), roughness: 0.85 }), 1.0)
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    this._buildBackgroundTown(g);

    // 精緻 3D 圓樹與樹籬
    this._placeProp(g, '/assets3d/town/tree-high-round.glb', -18.5, -13.5, 5.2, 0.3);
    this._placeProp(g, '/assets3d/town/tree-high-round.glb', -13.0, -14.2, 4.4, -0.4);
    this._placeProp(g, '/assets3d/town/tree-high-round.glb', 13.0, -14.2, 4.4, 0.5);
    this._placeProp(g, '/assets3d/town/tree-high-round.glb', 18.5, -13.5, 5.2, -0.2);

    // 廣場樹籬花台與燈柱
    this._placeProp(g, '/assets3d/town/hedge.glb', -3.2, -5.2, 1.35, 0, colliders, 0.85);
    this._placeProp(g, '/assets3d/town/hedge.glb', -3.2, 2.2, 1.35, 0, colliders, 0.85);
    this._placeProp(g, '/assets3d/town/lantern.glb', -4.2, -9.8, 2.4, 0, colliders, 0.45);
    this._placeProp(g, '/assets3d/town/lantern.glb', 4.2, -9.8, 2.4, 0, colliders, 0.45);

    // 廣場水溝蓋
    const manhole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.72, 0.03, 32),
      surfaceMaterial('manhole', { color: 0xc8d2e0, bump: 1.4, props: { roughness: 0.5, metalness: 0.45 } })
    );
    manhole.position.set(-3.8, 0.015, -1.6);
    g.add(manhole);

    // 精緻木椅與木推車
    this._placeProp(g, '/assets3d/holiday/bench.glb', -11.4, -10.8, 0.95, 0, colliders, 0.8);
    this._placeProp(g, '/assets3d/town/cart.glb', 11.4, -10.6, 1.65, -0.4, colliders, 0.95);

    this._buildLanternString(g, 4.1, -11.4, -17, -8.0, 4);
    this._buildLanternString(g, 4.1, -11.4, 8.0, 17, 4);
    this._buildLanternString(g, 4.1, 8.2, -16, 16, 12);

    // 後牆兩扇門：左＝回九份學堂、右＝前往過年圍爐
    const jiufenDoor = this._buildArchwayPortal(g, '回九份學堂', '#1e3a8a', -4.3, -12.4, 'learning', 'Back to Jiufen');
    const reunionDoor = this._buildArchwayPortal(g, '過年圍爐 ➔', '#a8241d', 4.3, -12.4, 'reunion', 'Lunar New Year Reunion');
    this.portals.nightmarket.push(jiufenDoor, reunionDoor);
    colliders.push(...jiufenDoor.colliders, ...reunionDoor.colliders);

    NIGHT_MARKET_STALLS.forEach((cfg, idx) => {
      const stall = new Stall3D(cfg, idx);
      g.add(stall.group);
      this.stallsByZone.nightmarket.push(stall);
      colliders.push(stall.getCollider(), ...stall.getExtraColliders());
    });

    // 場景邊緣的朱紅欄杆
    this._buildFence('nightmarket', 'chinese');

    this._buildFireflies(g, 36, 26);
  }

  /**
   * 過年圍爐：中央圍爐圓桌（火鍋），14 位親戚分內外兩圈圍著玩家。
   * 親戚資料見 data/reunionData.js，答題流程見 ui/ReunionUI.js。
   */
  _buildReunionZone() {
    const g = this.zoneGroups.reunion;
    const colliders = this.collidersByZone.reunion;

    // 木地板與中央紅地毯
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(...FLOOR_SIZE.reunion),
      addBumpFromMap(new THREE.MeshStandardMaterial({ map: createWoodFloorTexture(), roughness: 0.8 }), 0.7)
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    const carpet = new THREE.Mesh(
      new THREE.CircleGeometry(9.0, 48),
      new THREE.MeshStandardMaterial({ map: createRoundCarpetTexture(), transparent: true, roughness: 0.95 })
    );
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.y = 0.012;
    carpet.receiveShadow = true;
    g.add(carpet);

    // 後牆：紅牆＋福字斗方＋春聯＋橫批
    const wall = new THREE.Mesh(
      texturedBox(36, 7.4, 0.5, 2.4),
      surfaceMaterial('redWall', { color: 0xd8b8b8, bump: 0.9, props: { roughness: 0.9 } })
    );
    wall.position.set(0, 3.7, -13.6);
    g.add(wall);

    const decorPlane = (tex, w, h, x, y) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({
          map: tex,
          transparent: true,
          emissive: 0xffd9a0,
          emissiveMap: tex,
          emissiveIntensity: 0.16,
        })
      );
      m.position.set(x, y, -13.32);
      g.add(m);
    };
    [-7.4, 7.4].forEach((x) => decorPlane(createFuTexture(), 2.6, 2.6, x, 3.6));
    decorPlane(createCoupletTexture('新春納福迎吉祥'), 0.9, 3.6, -4.9, 3.2);
    decorPlane(createCoupletTexture('闔家團圓慶豐年'), 0.9, 3.6, 4.9, 3.2);
    decorPlane(createBannerTexture('闔家團圓'), 4.2, 1.05, 0, 6.2);

    // 紅燈籠串與角落燈柱
    this._buildLanternString(g, 5.3, -9.4, -10, 10, 9);
    [
      [-9.6, -9.4],
      [9.6, -9.4],
      [-9.6, 8.6],
      [9.6, 8.6],
    ].forEach(([x, z]) => this._placeProp(g, '/assets3d/town/lantern.glb', x, z, 2.3, 0, colliders, 0.45));

    // 圍爐圓桌：紅桌巾、金邊、中央火鍋與一桌菜
    const table = new THREE.Group();
    const wood = surfaceMaterial('woodPlank', {
      params: { planks: 5, light: [150, 96, 52], dark: [84, 48, 22] },
      bump: 0.9,
      props: { roughness: 0.6 },
    });
    const cloth = surfaceMaterial('damask', { bump: 0.5, props: { roughness: 0.85 } });
    const gold = surfaceMaterial('lacquer', {
      params: { base: [251, 191, 36], shade: [170, 118, 14] },
      bump: 0.2,
      props: { roughness: 0.32, metalness: 0.5 },
    });
    const base = new THREE.Mesh(cylinderUV(new THREE.CylinderGeometry(1.35, 1.5, 0.86, 28), 1.2), wood);
    base.position.y = 0.43;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.64, 1.64, 0.08, 36), cloth);
    top.position.y = 0.9;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.64, 0.035, 8, 48), gold);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.94;
    base.castShadow = true;
    top.castShadow = true;
    top.receiveShadow = true;
    table.add(base, top, rim);
    g.add(table);
    this.reunionTable = table; // 在 update() 裡讓整張桌子轉；鍋和菜掛在桌子底下一起轉
    colliders.push({ minX: -1.75, maxX: 1.75, minZ: -1.75, maxZ: 1.75 });

    const TABLE_TOP = 0.95;
    assetLoader.createInstance('/assets3d/food/pot-stew.glb', { targetHeight: 0.78 }).then(({ object }) => {
      object.position.set(0, TABLE_TOP, 0);
      table.add(object);
    });
    [
      '/assets3d/food/fish.glb',
      '/assets3d/food/dim-sum.glb',
      '/assets3d/food/plate-dinner.glb',
      '/assets3d/food/bowl-soup.glb',
      '/assets3d/food/turkey.glb',
      '/assets3d/food/pear.glb',
    ].forEach((url, i, arr) => {
      const a = (i / arr.length) * Math.PI * 2 + 0.3;
      assetLoader.createInstance(url, { targetHeight: 0.36 }).then(({ object }) => {
        object.position.set(Math.cos(a) * 1.08, TABLE_TOP, Math.sin(a) * 1.08);
        object.rotation.y = -a;
        table.add(object);
      });
    });

    // 火鍋熱氣
    const steamTex = assetLoader.getSoftParticleTexture();
    for (let i = 0; i < 5; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: steamTex,
          color: 0xfff8ef,
          transparent: true,
          opacity: 0.3,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sprite.scale.set(0.7, 0.7, 1);
      g.add(sprite);
      this.reunionSteam.push({ sprite, phase: i / 5 });
    }

    // 爐火暖光
    const warm = new THREE.PointLight(0xff9a4d, 2.4, 15, 1.4);
    warm.position.set(0, 2.6, 0);
    g.add(warm);

    // 返回夜市牌樓（北側，避開親戚站位）
    const portal = this._buildArchwayPortal(g, '返回夜市', '#a8241d', 0, -11.4, 'nightmarket', 'Back to Night Market', {
      promptText: '按 E / 走入回到【夜市】',
      fabLabel: '返回夜市 (E)',
    });
    this.portals.reunion.push(portal);
    colliders.push(...portal.colliders);

    // 親戚們
    RELATIVES.forEach((cfg) => {
      const rel = new Relative3D(cfg);
      g.add(rel.group);
      this.stallsByZone.reunion.push(rel);
      colliders.push(rel.getCollider());
    });

    // 場景邊緣的木格窗欄杆（後牆前方也圍一道）
    this._buildFence('reunion', 'lattice');

    this._buildFireflies(g, 22, 22);
  }

  setActiveZone(zoneId) {
    this.zoneGroups.learning.visible = zoneId === 'learning';
    this.zoneGroups.nightmarket.visible = zoneId === 'nightmarket';
    this.zoneGroups.reunion.visible = zoneId === 'reunion';
  }

  getStalls(zoneId) {
    return this.stallsByZone[zoneId] || [];
  }

  getColliders(zoneId) {
    return this.collidersByZone[zoneId] || [];
  }

  getBounds(zoneId) {
    return this.boundsByZone[zoneId];
  }

  getSpawn(zoneId) {
    return this.spawnByZone[zoneId];
  }

  /**
   * 玩家是否已經走過九份山溪、站在北岸（出生點在南岸，只有橋能過）。
   * 線上模式用它判斷「過河」；多留 0.6 的距離，確保是真的下橋站上岸，而不是站在橋上。
   */
  hasCrossedRiver(x, z) {
    const river = this.rivers[0];
    if (!river) return false;
    return z < river.edgesAt(x).north - 0.6;
  }

  getPortals(zoneId) {
    return this.portals[zoneId] || [];
  }

  update(dt, activeZone, playerPos) {
    this.time += dt;

    this.lanternStrings.forEach((l) => {
      l.pivot.rotation.z = Math.sin(this.time * 2.0 + l.phase) * 0.06;
    });

    this.fireflies.forEach((pts) => {
      pts.position.y = Math.sin(this.time * 1.1) * 0.16;
    });

    this.rivers.forEach((river) => river.update(dt));

    if (activeZone === 'reunion') {
      if (this.reunionTable) this.reunionTable.rotation.y += dt * TABLE_SPIN_SPEED;
      this.reunionSteam.forEach((st) => {
        const t = (this.time * 0.35 + st.phase) % 1;
        st.sprite.position.set(Math.sin(this.time + st.phase * 6) * 0.1, 1.5 + t * 1.3, Math.cos(this.time * 0.8 + st.phase * 6) * 0.1);
        const sc = 0.5 + t * 0.9;
        st.sprite.scale.set(sc, sc, 1);
        st.sprite.material.opacity = 0.32 * (1 - t);
      });
    }

    // 目前區域有多扇門：回傳最近且在範圍內的那一扇（沒有就是 null），只有它會顯示「按 E」提示
    let nearPortal = null;
    let nearDist = 2.2;
    const portals = this.getPortals(activeZone);
    if (playerPos) {
      portals.forEach((portal) => {
        const dist = Math.hypot(playerPos.x - portal.x, playerPos.z - portal.z);
        if (dist < nearDist) {
          nearDist = dist;
          nearPortal = portal;
        }
      });
    }
    portals.forEach((portal) => {
      const isNear = portal === nearPortal;
      portal.sprite.visible = isNear;
      portal.ring.material.opacity = isNear ? 0.98 : 0.6 + Math.sin(this.time * 3) * 0.15;
    });

    return nearPortal;
  }
}
