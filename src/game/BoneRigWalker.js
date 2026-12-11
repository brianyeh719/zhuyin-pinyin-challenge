import * as THREE from 'three';

/**
 * 骨架驅動的走路動畫：給「有骨架（skin）但沒有動畫片段」的 GLB 模型使用。
 *
 * 做法：把指定的骨頭繞著關節（pivot）旋轉，不依賴骨頭本身的區域軸向，
 * 因此不管模型是用哪套軟體、哪種骨頭朝向匯出的都能使用。
 *  - legs：左右腿，前後交替擺動
 *  - arms：左右手，先從 T-pose 放下（lowerZ），走路時與同側腿反向擺動；慶祝時舉起（raiseZ）
 *
 * spec 範例（見 skinCatalog.js 的 sponge）：
 *   legs: [{ bones: [...], pivot: '骨頭名' }, { ... }]            // 依序為 左、右
 *   arms: [{ bones: [...], pivot: '骨頭名', lowerZ: -1.3, raiseZ: 1.0 }, { ... }]
 * 傳入的 bones 必須是互不為祖孫的骨頭，且它們的父骨頭在動畫中不會被驅動。
 * 找不到任何指定的骨頭時回傳 null，呼叫端應改用通用走路動畫。
 */

const sanitize = (name) => name.replace(/[.[\]:/]/g, ''); // GLTFLoader 會把節點名稱中的 . [ ] : / 移除
const findBone = (root, name) => root.getObjectByName(name) || root.getObjectByName(sanitize(name)) || null;

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

export function createBoneWalker(model, spec) {
  if (!spec || !spec.legs || !spec.arms) return null;

  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();

  const prepare = (limb) => {
    const pivotBone = findBone(model, limb.pivot);
    const bones = limb.bones.map((n) => findBone(model, n));
    if (!pivotBone || bones.some((b) => !b || !b.parent)) return null;
    const pivot = new THREE.Vector3().setFromMatrixPosition(
      new THREE.Matrix4().multiplyMatrices(inv, pivotBone.matrixWorld)
    );
    const items = bones.map((bone) => ({
      bone,
      restModel: new THREE.Matrix4().multiplyMatrices(inv, bone.matrixWorld),
      parentModelInv: new THREE.Matrix4().multiplyMatrices(inv, bone.parent.matrixWorld).invert(),
    }));
    return { ...limb, pivot, items };
  };

  const legs = spec.legs.map(prepare);
  const arms = spec.arms.map(prepare);
  if (legs.some((l) => !l) || arms.some((a) => !a)) return null;

  const baseY = model.position.y;
  const scaleY = model.scale.y;
  const hipHeight = Math.max(...legs.map((l) => l.pivot.y));

  const qx = new THREE.Quaternion();
  const qz = new THREE.Quaternion();
  const rot = new THREE.Quaternion();
  const mPivot = new THREE.Matrix4();
  const mRot = new THREE.Matrix4();
  const mBack = new THREE.Matrix4();
  const mDesired = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();

  /** 讓 limb 的所有骨頭繞著 pivot 旋轉 rotQuat（模型空間） */
  const applyLimb = (limb, rotQuat) => {
    const p = limb.pivot;
    mPivot.makeTranslation(p.x, p.y, p.z);
    mRot.makeRotationFromQuaternion(rotQuat);
    mBack.makeTranslation(-p.x, -p.y, -p.z);
    mDesired.copy(mPivot).multiply(mRot).multiply(mBack);
    limb.items.forEach(({ bone, restModel, parentModelInv }) => {
      mLocal.multiplyMatrices(parentModelInv, mDesired).multiply(restModel);
      mLocal.decompose(bone.position, bone.quaternion, bone.scale);
    });
  };

  const LEG_AMP = 0.5;
  const ARM_SWING = 0.9;

  let phase = 0;
  let blend = 0;
  let celebrate = 0;
  let t = 0;

  const animate = (dt, moving, celebrating) => {
    t += dt;
    blend += ((moving ? 1 : 0) - blend) * Math.min(1, dt * 10);
    celebrate += ((celebrating ? 1 : 0) - celebrate) * Math.min(1, dt * 12);
    phase += dt * 10 * blend;

    const walkW = blend * (1 - celebrate);
    // 左腿往前時右腿往後；正角度＝腳往後
    const legAngle = [Math.sin(phase) * LEG_AMP * walkW, -Math.sin(phase) * LEG_AMP * walkW];

    legs.forEach((leg, i) => applyLimb(leg, rot.setFromAxisAngle(AXIS_X, legAngle[i])));

    arms.forEach((arm, i) => {
      const swing = -legAngle[i] * (ARM_SWING / LEG_AMP) * (1 - celebrate);
      const lower = arm.lowerZ * (1 - celebrate) + arm.raiseZ * celebrate;
      qx.setFromAxisAngle(AXIS_X, swing);
      qz.setFromAxisAngle(AXIS_Z, lower);
      applyLimb(arm, rot.copy(qx).multiply(qz));
    });

    // 腿擺開時腳會被抬高，整體下壓一點讓腳貼地；慶祝時跳躍
    const drop = hipHeight * (1 - Math.cos(legAngle[0])) * scaleY;
    const jump = Math.abs(Math.sin(t * 9)) * 0.32 * celebrate;
    model.position.y = baseY - drop + jump;
    model.rotation.z = Math.sin(phase) * 0.04 * walkW;
  };

  animate(0, false, false); // 立刻套上「手放下」的待機姿勢
  return { animate, disposable: false };
}
