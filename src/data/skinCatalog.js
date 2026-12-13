/**
 * 角色皮膚目錄（純資料，不依賴 Three.js）
 *
 * - kind: 'glb'        → 使用 /public/models 內的 GLB 模型（自帶骨架動畫）
 * - kind: 'procedural' → 由 src/game/ProceduralSkins.js 以程式建構的原創角色（程式驅動走路動畫）
 * - price: 0 代表預設擁有；其餘以「積分」購買
 *
 * 想新增皮膚：在這裡加一筆；若是 procedural，再到 ProceduralSkins.js 的 PROCEDURAL_BUILDERS 註冊同名 builder。
 * label 維持「emoji + 空白 + 名稱」格式（HUD 會去掉開頭的 emoji）。
 */
export const SKIN_CATALOG = [
  // —— 預設免費角色（沿用原本三款）——
  { id: 'boy', label: '👦 小男孩', emoji: '👦', name: '小男孩', price: 0, kind: 'glb', url: '/models/character-male-a.glb', targetHeight: 1.85, blurb: '預設角色，陪你逛夜市。', tint: '#f4b183' },
  { id: 'girl', label: '👧 小女孩', emoji: '👧', name: '小女孩', price: 0, kind: 'glb', url: '/models/character-female-a.glb', targetHeight: 1.85, blurb: '預設角色，活力滿點。', tint: '#f7a8c4' },
  { id: 'mascot', label: '🌟 萌萌星', emoji: '🌟', name: '萌萌星', price: 0, kind: 'glb', url: '/models/character.glb', targetHeight: 1.55, blurb: '預設角色，閃亮亮的吉祥物。', tint: '#ffd166' },

  // —— 商店販售（原創角色，皆有走路動畫）——
  { id: 'robot', label: '🤖 小機', emoji: '🤖', name: '小機', price: 300, kind: 'procedural', builder: 'robot', blurb: '眼睛會發光的鐵皮機器人，走路喀噠喀噠。', tint: '#8fa6c1' },
  { id: 'cat', label: '🐱 喵喵', emoji: '🐱', name: '喵喵', price: 450, kind: 'procedural', builder: 'cat', blurb: '橘色虎斑貓，尾巴會跟著腳步搖。', tint: '#f0a050' },
  // 使用者提供的模型（public/models/avocado.glb）。沒有動畫片段，做法同海綿夥伴：用 rig 由骨架驅動走路。
  {
    id: 'avocado', label: '🥑 酪梨寶寶', emoji: '🥑', name: '酪梨寶寶', price: 500, kind: 'glb', url: '/models/avocado.glb',
    targetHeight: 1.8, hideNodes: ['Plane'],
    rig: {
      // 手腳的兩端（end / start）是並列的骨頭，要一起轉才不會被拉長
      legs: [
        { bones: ['end.002', 'start.002'], pivot: 'end.002' },
        { bones: ['end.003', 'start.003'], pivot: 'end.003' },
      ],
      arms: [
        { bones: ['end', 'start'], pivot: 'end', lowerZ: -1.05, raiseZ: 0.8 },
        { bones: ['end.001', 'start.001'], pivot: 'end.001', lowerZ: 1.05, raiseZ: -0.8 },
      ],
    },
    blurb: '圓滾滾的酪梨，邁著細細的腳走路。', tint: '#9cbf5a',
  },
  { id: 'duck', label: '🦆 嘎嘎', emoji: '🦆', name: '嘎嘎', price: 600, kind: 'procedural', builder: 'duck', blurb: '搖搖擺擺的小黃鴨，走路左右搖晃。', tint: '#ffd84d' },
  { id: 'panda', label: '🐼 胖達', emoji: '🐼', name: '胖達', price: 800, kind: 'procedural', builder: 'panda', blurb: '圓滾滾的熊貓，走起路來一晃一晃。', tint: '#e8e8e8' },
  { id: 'dino', label: '🦖 小恐龍', emoji: '🦖', name: '小恐龍', price: 1000, kind: 'procedural', builder: 'dino', blurb: '背上有橘色尖刺，尾巴大力甩動。', tint: '#6cc070' },
  { id: 'alien', label: '👽 星星人', emoji: '👽', name: '星星人', price: 1300, kind: 'procedural', builder: 'alien', blurb: '從遠方星球來學注音，觸角會跟著晃。', tint: '#a58be0' },
  // 使用者自備模型（public/models/sponge.glb）。optional：檔案不存在時商店自動隱藏。
  // hideNodes：模型內附的背景平面，載入時移除；rig：沒有動畫片段，由骨架驅動走路（見 BoneRigWalker.js）。
  {
    id: 'sponge', label: '🧽 海綿夥伴', emoji: '🧽', name: '海綿夥伴', price: 100, kind: 'glb', url: '/models/sponge.glb',
    targetHeight: 1.7, optional: true, hideNodes: ['Plane'],
    rig: {
      legs: [
        { bones: ['cone_foot.L', 'cone_legupper.L'], pivot: 'cone_legupper.L' },
        { bones: ['cone_foot.R', 'cone_legupper.R'], pivot: 'cone_legupper.R' },
      ],
      arms: [
        { bones: ['cone_armbase.L', 'cone_hand.L'], pivot: 'arm.L', lowerZ: -1.3, raiseZ: 1.0 },
        { bones: ['cone_armbase.R', 'cone_hand.R'], pivot: 'arm.R', lowerZ: 1.3, raiseZ: -1.0 },
      ],
    },
    blurb: '自備的 3D 角色模型，走路時手腳會前後擺動。', tint: '#f5dc4a',
  },
  { id: 'boba', label: '🧋 珍奶小子', emoji: '🧋', name: '珍奶小子', price: 1600, kind: 'procedural', builder: 'boba', blurb: '夜市限定！一杯會走路的珍珠奶茶。', tint: '#d2a679' },
];

/** 向下相容：原本 Player3D 匯出的清單 */
export const CHARACTER_SKINS = SKIN_CATALOG;

export const DEFAULT_SKIN_ID = 'boy';

export function getSkin(id) {
  return SKIN_CATALOG.find((s) => s.id === id) || null;
}
