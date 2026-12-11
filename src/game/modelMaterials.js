import { getSurfaceMap } from './surfaceTextures.js';

/**
 * GLB 模型的材質強化（由 AssetLoader3D 在模型載入完成時呼叫一次）。
 *
 * Kenney 模型的 UV 全部指向同一張 4x4 色票（colormap.png），所以無法直接換貼圖。
 * 這裡的做法是「不動原本的色票貼圖」，只在片段著色器上疊一層表面細節貼圖：
 *   - 以模型自身的頂點座標（綁定姿勢，乘上縮放，所以不同大小的實例顆粒密度一致）做三向投影取樣，
 *     所以模型旋轉、浮動、骨架動畫時，細節都跟著物件走，不會游動或拉伸。
 *   - 材質在同一個 GLB 的所有複製體間共用，所以只需處理一次。
 * 沒有任何貼圖的自備模型（海綿夥伴）則依材質名稱疊上海綿孔洞。
 */

const DEFAULT_DETAIL = { kind: 'detail', strength: 0.34, tiles: 3.2 };

// 依 GLB 檔名／材質名稱客製：{ 材質名: 細節設定 }。沒列到的材質用預設細節。
const OVERRIDES = {
  '/sponge.glb': {
    bread: { kind: 'spongePores', strength: 0.55, tiles: 5 },
    crust: { kind: 'spongePores', strength: 0.35, tiles: 5 },
    // 眼睛、瞳孔、嘴巴、嘴唇保持原樣
    eyes: null,
    pupil: null,
    mouth: null,
    LIPS: null,
    BGE: null,
  },
};

function addSurfaceDetail(material, { kind, strength, tiles }) {
  if (material.userData.surfaceDetail) return;
  material.userData.surfaceDetail = kind;
  const detailTex = getSurfaceMap(kind);
  const prev = material.onBeforeCompile;

  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uDetail = { value: detailTex };
    shader.uniforms.uDetailScale = { value: tiles };
    shader.uniforms.uDetailStrength = { value: strength };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNrm;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDetailPos = transformed * length(vec3(modelMatrix[0]));
        vDetailNrm = objectNormal;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDetailPos;
        varying vec3 vDetailNrm;
        uniform sampler2D uDetail;
        uniform float uDetailScale;
        uniform float uDetailStrength;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 bw = pow(abs(normalize(vDetailNrm)), vec3(4.0));
          bw /= (bw.x + bw.y + bw.z + 1e-4);
          vec3 p = vDetailPos * uDetailScale;
          float d = texture2D(uDetail, p.zy).r * bw.x
                  + texture2D(uDetail, p.xz).r * bw.y
                  + texture2D(uDetail, p.xy).r * bw.z;
          diffuseColor.rgb *= 1.0 + (d - 0.5) * 2.0 * uDetailStrength;
        }`
      );
  };
  // 不同細節貼圖／強度要編成不同的 shader 程式
  material.customProgramCacheKey = () => `surfaceDetail:${kind}:${strength}:${tiles}`;
  material.needsUpdate = true;
}

/**
 * @param {import('three/examples/jsm/loaders/GLTFLoader.js').GLTF} gltf
 * @param {string} url
 */
export function enhanceGltfMaterials(gltf, url) {
  const key = Object.keys(OVERRIDES).find((k) => url.endsWith(k));
  const overrides = key ? OVERRIDES[key] : null;
  const done = new Set();
  gltf.scene.traverse((child) => {
    if (!child.isMesh) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    mats.forEach((mat) => {
      if (!mat || done.has(mat)) return;
      done.add(mat);
      if (overrides) {
        const cfg = overrides[mat.name];
        if (cfg) addSurfaceDetail(mat, cfg);
        return;
      }
      if (!mat.map) return; // 一般模型只強化有色票貼圖的 Kenney 素材
      addSurfaceDetail(mat, DEFAULT_DETAIL);
    });
  });
}
