import * as THREE from 'three'
import type { BaseModel } from '../../objects/BaseModel'

/*
 * 가구의 충돌 형상.
 * 정점은 처음 한 번만 훑어 "원점·회전 0" 기준 상자를 캐시하고,
 * 이후에는 그 상자를 회전·이동만 해서 쓴다 (배치 탐색 중 수천 번 호출되므로).
 */

interface CachedBounds {
  scaleKey: string
  box: THREE.Box3
}

const cache = new WeakMap<BaseModel, CachedBounds>()
const rotation = new THREE.Matrix4()
const offset = new THREE.Vector3()

/** 원점·회전 0 기준 AABB (스케일 포함) */
export function getLocalBounds(model: BaseModel): THREE.Box3 | null {
  const object = model.getModel()
  if (!object) return null

  const s = model.getScale()
  const scaleKey = `${s.x},${s.y},${s.z}`
  const cached = cache.get(model)
  if (cached && cached.scaleKey === scaleKey) return cached.box

  const position = object.position.clone()
  const rot = object.rotation.clone()
  object.position.set(0, 0, 0)
  object.rotation.set(0, 0, 0)
  object.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(object, true)
  object.position.copy(position)
  object.rotation.copy(rot)
  object.updateMatrixWorld(true)

  cache.set(model, { scaleKey, box })
  return box
}

/** 모델 원점에서 모델 바닥면까지의 높이 차 (보통 0 이하) */
export function getBottomOffset(model: BaseModel): number {
  return getLocalBounds(model)?.min.y ?? 0
}

/**
 * 모델의 월드 AABB. x, z(, y)를 주면 모델을 그 위치로 옮겼다고 가정한 상자를 돌려준다
 * (모델 상태는 바뀌지 않음).
 */
export function calculateBoundingBox(model: BaseModel, x?: number, z?: number, y?: number): THREE.Box3 | null {
  const local = getLocalBounds(model)
  if (!local) return null
  const p = model.getPosition()
  const r = model.getRotation()
  const box = local.clone()
  if (r.y) box.applyMatrix4(rotation.makeRotationY(r.y))
  return box.translate(offset.set(x ?? p.x, y ?? p.y, z ?? p.z))
}

// -----------------------------------------------------------------------------
// 바닥 위 발자국 (XZ 평면)
// -----------------------------------------------------------------------------

export interface Footprint {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  minY: number
  maxY: number
  /** 원기둥 가구(원형 테이블, 램프, 스툴)는 원으로 충돌한다 */
  circle?: { x: number; z: number; r: number }
}

export function footprintAt(model: BaseModel, x?: number, z?: number, y?: number): Footprint | null {
  const box = calculateBoundingBox(model, x, z, y)
  if (!box) return null
  const fp: Footprint = { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, minY: box.min.y, maxY: box.max.y }
  const custom = model.getCustomBoundingBox()
  if (custom?.type === 'cylinder') {
    fp.circle = { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, r: custom.radius }
  }
  return fp
}

/** 두 발자국이 XZ 평면에서 margin 이상 겹치는지 (맞닿기만 한 것은 겹침이 아님) */
export function footprintsOverlap(a: Footprint, b: Footprint, margin = 0.01): boolean {
  if (a.circle && b.circle) {
    return Math.hypot(a.circle.x - b.circle.x, a.circle.z - b.circle.z) < a.circle.r + b.circle.r - margin
  }
  if (a.circle || b.circle) {
    const c = (a.circle ?? b.circle)!
    const box = a.circle ? b : a
    const dx = c.x - THREE.MathUtils.clamp(c.x, box.minX, box.maxX)
    const dz = c.z - THREE.MathUtils.clamp(c.z, box.minZ, box.maxZ)
    return Math.hypot(dx, dz) < c.r - margin
  }
  return Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > margin && Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > margin
}

/** 두 발자국의 높이 구간이 margin 이상 겹치는지 */
export function heightsOverlap(a: Footprint, b: Footprint, margin = 0.01): boolean {
  return Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > margin
}
