import type * as THREE from 'three'
import type { BaseModel, ModelPosition } from '../../objects/BaseModel'
import { isRugModel, isWallModel, RUG_LIFT } from '../../objects/modelTypes'
import { BaseModelManager } from './BaseModelManager'
import { calculateBoundingBox } from '../visualization/BoundingBoxUtils'

type XZ = { x: number; z: number }
type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number }

/** 다른 가구를 올려둘 수 없는 가구 */
const UNSUPPORTABLE_TYPES = new Set(['floorlamp', 'guitar', 'tv', 'synthesizer', 'camera'])

/** 위에 올릴 수 없는 조합 (지지 -> 대상) */
const FORBIDDEN_PAIRS = new Set([
  'stool->chair', 'stool->desk', 'stool->stool',
  'blackstool->chair', 'blackstool->desk', 'blackstool->stool', 'blackstool->blackstool',
])

/** 대상이 특정 가구 위에만 올라갈 수 있는 경우 */
const ONLY_ON: Record<string, string> = { guitar: 'desk', tv: 'desk' }

/** 조합별 지지 판정 완화값 */
const RELAXED_SUPPORT: Record<string, { overlap: number; area: number }> = {
  'chair->stool': { overlap: 0.25, area: 0.6 },
  'chair->floorlamp': { overlap: 0.25, area: 0.6 },
  'woodchair->stool': { overlap: 0.25, area: 0.6 },
  'woodchair->floorlamp': { overlap: 0.25, area: 0.6 },
  'sofa->stool': { overlap: 0.25, area: 0.6 },
  'sofa->floorlamp': { overlap: 0.25, area: 0.6 },
  'stool->floorlamp': { overlap: 0.2, area: 0.5 },
  'blackstool->floorlamp': { overlap: 0.2, area: 0.5 },
}
const DEFAULT_SUPPORT = { overlap: 0.3, area: 0.8 }

/** 이동/삭제 시 영향 범위 (m) */
const INFLUENCE_RADIUS = 3.0

/**
 * 바닥 가구 배치 규칙: 바닥 위 유효 위치 탐색, 충돌 회피, 가구 위에 쌓기(지지 관계).
 */
export class FloorModelManager extends BaseModelManager {
  // ---------------------------------------------------------------------------
  // 추가
  // ---------------------------------------------------------------------------

  /** 로드된 모델을 바닥의 빈자리(중앙에서 가까운 순)에 놓는다. */
  public placeNewModel(model: BaseModel): void {
    if (!this.hasFloorMeshes()) {
      throw new Error('바닥을 먼저 생성해주세요. 모델은 바닥이 있어야만 배치할 수 있습니다.')
    }
    const position = this.findOptimalPlacement(model)
    if (!position) {
      throw new Error('바닥이 너무 좁아서 가구를 배치할 수 없습니다. 바닥을 넓히거나 다른 가구를 제거해주세요.')
    }
    model.setPosition(position)

    // 러그는 가구보다 먼저 그려 밑에 깔리게 한다
    if (isRugModel(model)) {
      model.getModel()?.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) child.renderOrder = -1
      })
    }
  }

  // ---------------------------------------------------------------------------
  // 바닥 조회
  // ---------------------------------------------------------------------------

  public hasFloorMeshes(): boolean {
    return this.sceneIndex.getFloorMeshes().length > 0
  }

  public getFloorMeshes(): THREE.Mesh[] {
    return this.sceneIndex.getFloorMeshes()
  }

  public getFloorBounds(): Bounds | null {
    return this.sceneIndex.getFloorBounds()
  }

  public hasFloorAt(x: number, z: number): boolean {
    return this.raycastDown(x, z, 1, this.sceneIndex.getFloorMeshes()).length > 0
  }

  /** 모델 AABB의 샘플 지점이 모두 바닥 위에 있는지 (L자/T자 바닥의 빈 칸 감지) */
  public canPlaceOnFloor(model: BaseModel, x: number, z: number): boolean {
    if (!this.hasFloorAt(x, z)) return false
    const box = calculateBoundingBox(model, x, z)
    if (!box) return false
    return sampleFootprint(box).every((p) => this.hasFloorAt(p.x, p.z))
  }

  // ---------------------------------------------------------------------------
  // 높이 계산
  // ---------------------------------------------------------------------------

  /** 바닥만 고려한 모델 Y */
  public calculateModelFloorY(model: BaseModel, x?: number, z?: number): number {
    const pos = model.getPosition()
    return this.getFloorHeight(x ?? pos.x, z ?? pos.z) - this.getModelBottomOffset(model)
  }

  /** 바닥과 지지 가능한 다른 가구 표면 중 가장 높은 곳에 놓였을 때의 Y */
  public calculateSurfaceY(model: BaseModel, x: number, z: number, excludeModelIds: string[] = []): number {
    const bottomOffset = this.getModelBottomOffset(model)
    const targets = [
      ...this.collectMeshes((other) => other !== model && !excludeModelIds.includes(other.getId())),
      ...this.sceneIndex.getFloorMeshes(),
    ]

    let best = -Infinity
    for (const hit of this.raycastDown(x, z, 10, targets)) {
      if (hit.object.userData.isFloor) {
        best = Math.max(best, hit.point.y)
        continue
      }
      const surface = this.models.get(hit.object.userData.modelId)
      if (surface && this.canModelSupportAnother(surface, model, x, z)) best = Math.max(best, hit.point.y)
    }
    return (best > -Infinity ? best : this.getFloorHeight(x, z)) - bottomOffset
  }

  /** (x, z)에 놓였을 때의 최종 Y. 러그는 항상 바닥에 붙여 살짝 띄운다. */
  public restingY(model: BaseModel, x: number, z: number, excludeModelIds: string[] = []): number {
    return isRugModel(model)
      ? this.calculateModelFloorY(model, x, z) + RUG_LIFT
      : this.calculateSurfaceY(model, x, z, excludeModelIds)
  }

  // ---------------------------------------------------------------------------
  // 지지 관계 / 충돌
  // ---------------------------------------------------------------------------

  /** supportModel 위에 targetModel을 (targetX, targetZ)로 올려둘 수 있는지 */
  public canModelSupportAnother(supportModel: BaseModel, targetModel: BaseModel, targetX: number, targetZ: number): boolean {
    if (!supportModel.getModel() || !targetModel.getModel()) return false
    if (isWallModel(targetModel) || isRugModel(targetModel)) return false // 러그는 가구 위에 못 올라감
    if (isRugModel(supportModel)) return true // 러그는 모든 가구를 지지

    const supportType = supportModel.getType()
    const targetType = targetModel.getType()
    if (UNSUPPORTABLE_TYPES.has(supportType)) return false
    if (ONLY_ON[targetType] && ONLY_ON[targetType] !== supportType) return false

    const pairKey = `${supportType}->${targetType}`
    if (FORBIDDEN_PAIRS.has(pairKey)) return false

    const supportBox = calculateBoundingBox(supportModel)
    const targetBox = calculateBoundingBox(targetModel, targetX, targetZ)
    if (!supportBox || !targetBox) return false

    const xOverlap = Math.min(targetBox.max.x, supportBox.max.x) - Math.max(targetBox.min.x, supportBox.min.x)
    const zOverlap = Math.min(targetBox.max.z, supportBox.max.z) - Math.max(targetBox.min.z, supportBox.min.z)
    if (xOverlap <= 0 || zOverlap <= 0) return false

    const targetArea = (targetBox.max.x - targetBox.min.x) * (targetBox.max.z - targetBox.min.z)
    const supportArea = (supportBox.max.x - supportBox.min.x) * (supportBox.max.z - supportBox.min.z)
    const rule = RELAXED_SUPPORT[pairKey] ?? DEFAULT_SUPPORT
    if ((xOverlap * zOverlap) / targetArea < rule.overlap) return false
    if (supportArea < targetArea * rule.area) return false

    // 대상의 중심이 지지 가구 위에 있어야 함
    const cx = (targetBox.min.x + targetBox.max.x) / 2
    const cz = (targetBox.min.z + targetBox.max.z) / 2
    return cx >= supportBox.min.x && cx <= supportBox.max.x && cz >= supportBox.min.z && cz <= supportBox.max.z
  }

  /** (x, z)에 놓으면 다른 가구와 겹치는지 (러그와의 겹침, 지지 관계는 허용) */
  public hasCollisionWithExistingModels(model: BaseModel, x: number, z: number): boolean {
    const testBox = calculateBoundingBox(model, x, z)
    if (!testBox) return false
    const testIsRug = isRugModel(model)

    for (const other of this.models.values()) {
      if (other === model) continue
      const otherBox = calculateBoundingBox(other)
      if (!otherBox || !boxesTouch(testBox, otherBox)) continue
      if (testIsRug || isRugModel(other)) continue
      if (!this.canModelSupportAnother(other, model, x, z)) return true
    }
    return false
  }

  // ---------------------------------------------------------------------------
  // 위치 탐색
  // ---------------------------------------------------------------------------

  /** 바닥 중앙에서 바깥으로 나선형 탐색해 첫 번째 유효 위치 (Y 포함) */
  public findOptimalPlacement(model: BaseModel): ModelPosition | null {
    const pos = this.findValidPosition(model, { gridSize: 0.2, stepMultiplier: 6 })
    return pos ? { x: pos.x, y: this.restingY(model, pos.x, pos.z), z: pos.z } : null
  }

  /** 주어진 지점 근처의 유효 위치 */
  public findNearestValidPositionNear(model: BaseModel, x: number, z: number): XZ | null {
    return this.findValidPosition(model, { center: { x, z }, gridSize: 0.1, stepMultiplier: 8 })
  }

  private findValidPosition(model: BaseModel, options: { center?: XZ; gridSize: number; stepMultiplier: number }): XZ | null {
    const bounds = this.getFloorBounds()
    if (!bounds) return null
    const center = options.center ?? { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 }

    for (const pos of spiralPositions(bounds, center, options.gridSize, options.stepMultiplier)) {
      if (this.canPlaceOnFloor(model, pos.x, pos.z) && !this.hasCollisionWithExistingModels(model, pos.x, pos.z)) return pos
    }
    return null
  }

  /** 바닥 경계 안으로 밀어 넣은 (x, z) */
  public clampToBounds(model: BaseModel, x: number, z: number): XZ {
    const bounds = this.getFloorBounds()
    const box = bounds && calculateBoundingBox(model, x, z)
    if (!bounds || !box) return { x, z }

    let cx = x
    let cz = z
    if (box.min.x < bounds.minX) cx += bounds.minX - box.min.x
    else if (box.max.x > bounds.maxX) cx -= box.max.x - bounds.maxX
    if (box.min.z < bounds.minZ) cz += bounds.minZ - box.min.z
    else if (box.max.z > bounds.maxZ) cz -= box.max.z - bounds.maxZ
    return { x: cx, z: cz }
  }

  /** (x, z)에 바로 놓되, 겹치면 근처 빈자리로 민다. */
  public placeOnFloor(model: BaseModel, x: number, z: number): void {
    if (!this.canPlaceOnFloor(model, x, z)) {
      throw new Error('Cannot place furniture at this position - no valid floor')
    }
    let target: XZ = { x, z }
    if (this.hasCollisionWithExistingModels(model, x, z)) {
      target = this.findNearestValidPositionNear(model, x, z) ?? target
    }
    model.setPosition({ x: target.x, y: this.restingY(model, target.x, target.z), z: target.z })
  }

  /** 드래그로 놓은 위치를 경계 → 바닥 유효성 → 충돌 순으로 보정하고 Y를 계산한다. */
  public calculateAdjustedPosition(model: BaseModel, newX: number, newY: number, newZ: number): ModelPosition {
    const current = model.getPosition()
    const keepCurrent = { x: current.x, y: Math.max(0, current.y), z: current.z }
    if (!model.getModel()) return { x: newX, y: Math.max(0, newY), z: newZ }
    if (!this.hasFloorMeshes()) return keepCurrent

    let { x, z } = this.clampToBounds(model, newX, newZ)

    if (!this.canPlaceOnFloor(model, x, z)) {
      const near = this.findNearestValidPositionNear(model, x, z)
      if (!near) return keepCurrent
      ;({ x, z } = near)
    }

    if (this.hasCollisionWithExistingModels(model, x, z)) {
      const near = this.findNearestValidPositionNear(model, x, z)
      if (near) ({ x, z } = near)
    }

    return { x, y: Math.max(0, this.restingY(model, x, z)), z }
  }

  // ---------------------------------------------------------------------------
  // 재배치 (이동/삭제/바닥 변경 후)
  // ---------------------------------------------------------------------------

  /** 가구를 옮긴 뒤, 그 가구가 받치고 있었거나 새로 받치게 된 가구들의 높이를 다시 계산한다. */
  public recalculateOtherModelPositions(movedModelId: string, previousPosition?: ModelPosition): void {
    const moved = this.models.get(movedModelId)
    if (!moved) return
    const current = moved.getPosition()
    const affected: string[] = []

    this.models.forEach((model, id) => {
      if (id === movedModelId || isWallModel(model)) return // 벽 가구는 항상 벽에 붙어 있음
      const p = model.getPosition()

      // 지금 위치에서 받치고 있는 가구
      const aboveNow = p.y > current.y + 0.1 && horizontalDistance(p, current) <= INFLUENCE_RADIUS
      if (aboveNow && this.canModelSupportAnother(moved, model, p.x, p.z)) {
        affected.push(id)
        return
      }

      // 이전 위치에서 받치고 있던 가구 (이동한 가구를 잠시 이전 위치로 되돌려 판정)
      if (!previousPosition) return
      const abovePrevious = p.y > previousPosition.y + 0.1 && horizontalDistance(p, previousPosition) <= INFLUENCE_RADIUS
      if (!abovePrevious) return
      moved.setPosition(previousPosition)
      const wasSupported = this.canModelSupportAnother(moved, model, p.x, p.z)
      moved.setPosition(current)
      if (wasSupported) affected.push(id)
    })

    this.recalculateAffectedModelPositions(affected)
  }

  /** removedModelId를 지우면 받침을 잃는 가구 목록 (지우기 전에 호출) */
  public findModelsAffectedByRemoval(removedModelId: string): string[] {
    const removed = this.models.get(removedModelId)
    if (!removed) return []
    const removedPos = removed.getPosition()
    const affected: string[] = []

    this.models.forEach((model, id) => {
      if (id === removedModelId || isWallModel(model)) return
      const p = model.getPosition()
      const distance = horizontalDistance(p, removedPos)
      if (distance > INFLUENCE_RADIUS) return

      const heightDiff = p.y - removedPos.y
      if (heightDiff <= 0.005) return

      const supported = this.canModelSupportAnother(removed, model, p.x, p.z)
      const suspiciouslyClose = distance < 1.0 && heightDiff > 0.1 && heightDiff < 1.0
      if ((supported || suspiciouslyClose) && !this.hasAlternativeSupport(model, removedModelId)) affected.push(id)
    })
    return affected
  }

  private hasAlternativeSupport(target: BaseModel, excludeModelId: string): boolean {
    const p = target.getPosition()
    if (this.canPlaceOnFloor(target, p.x, p.z)) return true

    for (const [id, model] of this.models) {
      if (id === excludeModelId || model === target || isWallModel(model)) continue
      if (model.getPosition().y < p.y - 0.01 && this.canModelSupportAnother(model, target, p.x, p.z)) return true
    }
    return false
  }

  private hasSupportingModel(target: BaseModel, x: number, z: number, excludeModelIds: string[]): boolean {
    for (const [id, model] of this.models) {
      if (excludeModelIds.includes(id) || model === target || isWallModel(model) || !model.isModelLoaded()) continue
      if (this.canModelSupportAnother(model, target, x, z)) return true
    }
    return false
  }

  /** 주어진 가구들을 아래에서 위 순서로 다시 앉힌다. */
  public recalculateAffectedModelPositions(modelIds: string[]): void {
    const models = modelIds
      .map((id) => this.models.get(id))
      .filter((m): m is BaseModel => !!m && m.isModelLoaded())
      .sort((a, b) => a.getPosition().y - b.getPosition().y)

    for (const model of models) {
      const id = model.getId()
      const p = model.getPosition()
      try {
        if (this.hasSupportingModel(model, p.x, p.z, [id]) || this.canPlaceOnFloor(model, p.x, p.z)) {
          model.setPosition({ x: p.x, y: this.restingY(model, p.x, p.z, [id]), z: p.z })
        } else {
          const near = this.findNearestValidPositionNear(model, p.x, p.z)
          const next = near ? { x: near.x, y: this.restingY(model, near.x, near.z, [id]), z: near.z } : this.findOptimalPlacement(model)
          if (next) model.setPosition(next)
        }
      } catch {
        // 계산 실패 시 바닥 높이로 복원
        model.setPosition({ y: this.calculateModelFloorY(model, p.x, p.z) + (isRugModel(model) ? RUG_LIFT : 0) })
      }
      this.visualizer.update(model)
    }
  }

  /** 바닥 모양이 바뀐 뒤 가구를 다시 앉힌다. 놓을 곳이 없는 가구 id 목록을 돌려준다. */
  public repositionModelsAfterFloorChange(): string[] {
    const floorModels = [...this.models.values()].filter((m) => !isWallModel(m))
    if (!this.hasFloorMeshes()) return floorModels.map((m) => m.getId())

    const toDelete: string[] = []
    floorModels
      .filter((m) => m.isModelLoaded())
      .sort((a, b) => a.getPosition().y - b.getPosition().y) // 아래에서 위 순서
      .forEach((model) => {
        const p = model.getPosition()
        let next: ModelPosition | null = null
        if (this.canPlaceOnFloor(model, p.x, p.z)) {
          next = { x: p.x, y: this.restingY(model, p.x, p.z), z: p.z }
        } else {
          const near = this.findNearestValidPositionNear(model, p.x, p.z)
          next = near ? { x: near.x, y: this.restingY(model, near.x, near.z), z: near.z } : this.findOptimalPlacement(model)
        }

        if (next) {
          model.setPosition(next)
          model.setVisible(true)
        } else {
          toDelete.push(model.getId())
        }
      })
    return toDelete
  }
}

// -----------------------------------------------------------------------------
// 순수 헬퍼
// -----------------------------------------------------------------------------

function horizontalDistance(a: XZ, b: XZ): number {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

function boxesTouch(a: THREE.Box3, b: THREE.Box3): boolean {
  return (
    a.max.x >= b.min.x && a.min.x <= b.max.x &&
    a.max.z >= b.min.z && a.min.z <= b.max.z &&
    a.max.y >= b.min.y && a.min.y <= b.max.y
  )
}

/** AABB 바닥면에서 바닥 존재 여부를 검사할 지점들 (모서리 + 크기에 따라 내부 격자) */
function sampleFootprint(box: THREE.Box3): XZ[] {
  const width = box.max.x - box.min.x
  const depth = box.max.z - box.min.z
  const step = Math.min(0.25, Math.max(0.1, Math.max(width, depth) / 8))
  const points: XZ[] = [
    { x: box.min.x, z: box.min.z },
    { x: box.max.x, z: box.min.z },
    { x: box.min.x, z: box.max.z },
    { x: box.max.x, z: box.max.z },
  ]

  if (width > step * 2 || depth > step * 2) {
    const xs = [0.25, 0.5, 0.75].map((t) => box.min.x + width * t)
    const zs = [0.25, 0.5, 0.75].map((t) => box.min.z + depth * t)
    for (const x of xs) for (const z of zs) points.push({ x, z })

    if (width > step * 4 && depth > step * 4) {
      for (let x = box.min.x + step; x < box.max.x; x += step) {
        for (let z = box.min.z + step; z < box.max.z; z += step) points.push({ x, z })
      }
    }
  }

  // 1cm 이내 중복 제거
  return points.filter((p, i) => points.findIndex((q) => Math.abs(q.x - p.x) < 0.01 && Math.abs(q.z - p.z) < 0.01) === i)
}

/** 중심에서 바깥으로 동심원을 그리며 후보 위치를 만든다. */
function spiralPositions(bounds: Bounds, center: XZ, gridSize: number, stepMultiplier: number): XZ[] {
  const positions: XZ[] = [center]
  const maxRadius = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2

  for (let radius = gridSize; radius <= maxRadius; radius += gridSize) {
    const steps = Math.max(8, Math.floor(radius * stepMultiplier))
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2
      const x = center.x + Math.cos(angle) * radius
      const z = center.z + Math.sin(angle) * radius
      if (x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ) positions.push({ x, z })
    }
  }
  return positions
}
