/**
 * 寵物目錄（純資料，不依賴 Three.js），格式比照 skinCatalog.js。
 *
 * - kind: 'glb' → /public/models/pets 內的模型，使用模型自帶的 idle / walk / dance 動畫
 * - kind: 'dog' → 原本以程式建構的小狗（src/game/PetModel.js）
 * - price: 0 代表預設擁有；其餘以「積分」購買
 * - sound: 被點擊時台詞裡的叫聲（取代 petDogLines.js 裡的 {sound}）
 *
 * 想新增寵物：把 .glb 放進 public/models/pets，再在這裡加一筆。
 */
const pet = (id, emoji, name, price, sound, blurb, tint) => ({
  id, emoji, name, price, sound, blurb, tint, kind: 'glb', url: `/models/pets/animal-${id}.glb`,
});

export const PET_CATALOG = [
  pet('crab', '🦀', '小螃蟹', 0, '喀嚓喀嚓', '預設寵物，揮著大螯陪你逛夜市。', '#e4572e'),
  { id: 'dog', emoji: '🐶', name: '小狗', price: 0, sound: '汪', kind: 'dog', blurb: '一直陪著大家的小狗，搖著尾巴跟上來。', tint: '#e0a15a' },
  pet('parrot', '🦜', '小鸚鵡', 300, '嘎嘎', '紅通通的鸚鵡，翅膀一拍一拍。', '#e0533d'),
  pet('penguin', '🐧', '小企鵝', 450, '啾啾', '搖搖擺擺跟在後面的企鵝。', '#6b7280'),
  pet('hog', '🐗', '小山豬', 600, '哼哼', '鼻子圓圓、獠牙小小的山豬。', '#b8653f'),
  pet('fox', '🦊', '小狐狸', 800, '嗷嗚', '大耳朵、大尾巴的橘色狐狸。', '#ef8a3c'),
  pet('tiger', '🐯', '小老虎', 1000, '吼', '身上有條紋，很有精神的小老虎。', '#f2a03d'),
  pet('polar', '🐻‍❄️', '北極熊', 1200, '嗚嗚', '雪白蓬鬆的北極熊寶寶。', '#cfe3f0'),
];

export const DEFAULT_PET_ID = 'crab';

export function getPet(id) {
  return PET_CATALOG.find((p) => p.id === id) || null;
}
