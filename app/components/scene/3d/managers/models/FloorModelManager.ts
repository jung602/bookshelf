import * as THREE from 'three'
import type { BaseModel, ModelPosition, ModelRotation } from '../../objects/BaseModel'
import { isRugModel, isWallModel, RUG_LIFT } from '../../objects/modelTypes'
import { BaseModelManager } from './BaseModelManager'
import {
  calculateBoundingBox,
  footprintAt,
  footprintsOverlap,
  getBottomOffset,
  heightsOverlap,
  type Footprint,
} from '../visualization/BoundingBoxUtils'
import type { FloorBounds } from '../SceneIndex'

type XZ = { x: number; z: number }

/** 놓일 자리: 위치와 받쳐주는 가구 (null이면 바닥) */
export interface Spot {
  x: number
  y: number
  z: number
  supporterId: string | null
}

interface Cargo {
  model: BaseModel
  /** 옮기는 가구 기준 상대 위치 */
  offset: THREE.Vector3
  startPosition: ModelPosition
  startRotation: ModelRotation
}

/** 가구 한 개(와 그 위에 올려진 물건들)를 옮기는 동안의 상태 */
export interface MoveSession {
  model: BaseModel
  startPosition: ModelPosition
  startRotation: ModelRotation
  startSupporterId: string | null
  /** 위에 올려져 함께 움직이는 가구들 (아래층부터) */
  cargo: Cargo[]
  /** 충돌·지지 판정에서 뺄 가구 (자기 자신 + 짐) */
  exclude: Set<string>
}

interface Other {
  id: string
  model: BaseModel
  fp: Footprint
}

const FLOOR_Y = 0
/** 빈자리 탐색 간격 (m) */
const SEARCH_STEP = 0.05
/** 드롭한 자리가 막혔을 때 근처를 찾아보는 반경 (m) */
const NEAR_RADIUS = 1.2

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

/**
 * 바닥 가구 배치 엔진.
 *
 * - 가구는 바닥 칸 위에만 놓이고, 다른 가구와 겹치지 않는다 (원기둥 가구는 원으로 판정)
 * - 받칠 수 있는 가구 위에는 쌓인다. 누가 누구를 받치는지 기록해 두고,
 *   받치는 가구를 옮기거나 돌리면 위의 물건이 함께 움직이고, 지우면 아래로 떨어진다
 */
export class FloorModelManager extends BaseModelManager {
  private supporterOf = new Map<string, string | null>()

  // ---------------------------------------------------------------------------
  // 추가 / 제거
  // ---------------------------------------------------------------------------

  /** 로드된 모델을 바닥 중앙에서 가까운 빈자리에 놓는다 (가능하면 바닥에 직접). */
  public placeNewModel(model: BaseModel): void {
    if (!this.hasFloorMeshes()) {
      throw new Error('바닥을 먼저 생성해주세요. 모델은 바닥이 있어야만 배치할 수 있습니다.')
    }
    const exclude = new Set([model.getId()])
    const spot =
      this.findSpot(model, undefined, exclude, { groundOnly: true }) ?? this.findSpot(model, undefined, exclude)
    if (!spot) {
      throw new Error('바닥이 너무 좁아서 가구를 배치할 수 없습니다. 바닥을 넓히거나 다른 가구를 제거해주세요.')
    }
    model.setPosition(spot)
    this.supporterOf.set(model.getId(), spot.supporterId)

    // 러그는 가구보다 먼저 그려 밑에 깔리게 한다
    if (isRugModel(model)) {
      model.getModel()?.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) child.renderOrder = -1
      })
    }
  }

  /** 가구가 지워진 뒤 호출: 그 위에 있던 물건들을 아래로 떨어뜨린다. */
  public handleRemoval(modelId: string): void {
    this.supporterOf.delete(modelId)
    const fallen = [...this.models.values()]
      .filter((m) => this.supporterOf.get(m.getId()) === modelId)
      .sort((a, b) => a.getPosition().y - b.getPosition().y)
    for (const model of fallen) {
      this.supporterOf.set(model.getId(), null)
      this.resettle(model)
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

  public getFloorBounds(): FloorBounds | null {
    return this.sceneIndex.getFloorBounds()
  }

  /** 가구 발자국 전체가 바닥 칸 위에 있는지 */
  public canPlaceOnFloor(model: BaseModel, x: number, z: number): boolean {
    const fp = footprintAt(model, x, z)
    return !!fp && this.sceneIndex.isRectOnFloor(fp.minX, fp.maxX, fp.minZ, fp.maxZ)
  }

  // ---------------------------------------------------------------------------
  // 지지 관계
  // ---------------------------------------------------------------------------

  public getSupporterId(modelId: string): string | null {
    return this.supporterOf.get(modelId) ?? null
  }

  /** 이 가구 위에 (직간접적으로) 올려진 가구들, 아래층부터 */
  public dependentsOf(modelId: string): BaseModel[] {
    const result: BaseModel[] = []
    let frontier = [modelId]
    while (frontier.length > 0) {
      const next: string[] = []
      for (const [id, supporter] of this.supporterOf) {
        if (supporter && frontier.includes(supporter)) {
          const model = this.models.get(id)
          if (model && !result.includes(model)) {
            result.push(model)
            next.push(id)
          }
        }
      }
      frontier = next
    }
    return result
  }

  /** supportModel 위에 targetModel을 (targetX, targetZ)로 올려둘 수 있는지 */
  public canModelSupportAnother(supportModel: BaseModel, targetModel: BaseModel, targetX: number, targetZ: number): boolean {
    if (!supportModel.getModel() || !targetModel.getModel()) return false
    if (isWallModel(supportModel) || isWallModel(targetModel) || isRugModel(targetModel)) return false // 러그는 가구 위에 못 올라감
    if (isRugModel(supportModel)) return true // 러그는 모든 가구를 받친다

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

    // 대상의 중심이 받치는 가구 위에 있어야 한다
    const cx = (targetBox.min.x + targetBox.max.x) / 2
    const cz = (targetBox.min.z + targetBox.max.z) / 2
    return cx >= supportBox.min.x && cx <= supportBox.max.x && cz >= supportBox.min.z && cz <= supportBox.max.z
  }

  // ---------------------------------------------------------------------------
  // 높이 / 충돌 / 유효성
  // ---------------------------------------------------------------------------

  /** (x, z)에 내려놓았을 때 앉게 되는 높이와 받쳐주는 가구 */
  public restingAt(model: BaseModel, x: number, z: number, exclude = new Set([model.getId()]), others = this.others(exclude)): Spot {
    const bottom = getBottomOffset(model)
    if (isRugModel(model)) return { x, z, y: FLOOR_Y + RUG_LIFT - bottom, supporterId: null }

    const fp = footprintAt(model, x, z)
    let top = FLOOR_Y
    let supporterId: string | null = null
    if (fp) {
      for (const other of others) {
        if (isWallModel(other.model) || !footprintsOverlap(fp, other.fp, 0)) continue
        if (!this.canModelSupportAnother(other.model, model, x, z)) continue
        const surface = this.surfaceTop(other, fp)
        if (surface !== null && surface > top) {
          top = surface
          supporterId = other.id
        }
      }
    }
    return { x, z, y: top - bottom, supporterId }
  }

  /** spot에 놓으면 다른 가구와 부딪히는지 (러그, 받쳐주는 가구들과의 겹침은 허용) */
  public collidesAt(model: BaseModel, spot: Spot, others: Other[]): boolean {
    if (isRugModel(model)) return false
    const fp = footprintAt(model, spot.x, spot.z, spot.y)
    if (!fp) return false

    const supporters = new Set<string>()
    for (let id = spot.supporterId; id && !supporters.has(id); id = this.supporterOf.get(id) ?? null) supporters.add(id)

    for (const other of others) {
      if (supporters.has(other.id) || isRugModel(other.model)) continue
      if (footprintsOverlap(fp, other.fp) && heightsOverlap(fp, other.fp)) return true
    }
    return false
  }

  /** (x, z)에 놓을 수 있으면 그 자리를, 아니면 null */
  public validSpotAt(model: BaseModel, x: number, z: number, exclude: Set<string>, others = this.others(exclude)): Spot | null {
    if (!this.canPlaceOnFloor(model, x, z)) return null
    const spot = this.restingAt(model, x, z, exclude, others)
    return this.collidesAt(model, spot, others) ? null : spot
  }

  /**
   * near에서 가까운 순으로 놓을 수 있는 자리를 찾는다 (없으면 바닥 중앙 기준).
   * groundOnly면 다른 가구 위가 아닌 바닥(러그 포함)에 놓이는 자리만.
   */
  public findSpot(
    model: BaseModel,
    near?: XZ,
    exclude = new Set([model.getId()]),
    options: { groundOnly?: boolean; maxRadius?: number } = {},
  ): Spot | null {
    const range = this.centerRange(model)
    if (!range) return null
    const center = near ?? { x: (range.minX + range.maxX) / 2, z: (range.minZ + range.maxZ) / 2 }
    const others = this.others(exclude)
    const maxR2 = options.maxRadius !== undefined ? options.maxRadius ** 2 : Infinity

    // 탐색 격자 + 범위 양 끝 (벽에 딱 붙는 자리)
    const xs = axisSamples(range.minX, range.maxX)
    const zs = axisSamples(range.minZ, range.maxZ)
    const candidates: { x: number; z: number; d: number }[] = []
    for (const x of xs) {
      for (const z of zs) {
        const d = (x - center.x) ** 2 + (z - center.z) ** 2
        if (d <= maxR2) candidates.push({ x, z, d })
      }
    }
    // 정확한 위치(드롭 지점)도 후보에 넣는다
    if (near && near.x >= range.minX && near.x <= range.maxX && near.z >= range.minZ && near.z <= range.maxZ) {
      candidates.push({ x: near.x, z: near.z, d: -1 })
    }
    candidates.sort((a, b) => a.d - b.d)

    for (const c of candidates) {
      const spot = this.validSpotAt(model, c.x, c.z, exclude, others)
      if (!spot) continue
      if (options.groundOnly && spot.supporterId && !isRugModel(this.models.get(spot.supporterId)!)) continue
      return spot
    }
    return null
  }

  /** 가구 중심이 갈 수 있는 범위 (발자국이 바닥 경계 안에 들어오도록) */
  public clampToFloor(model: BaseModel, x: number, z: number): XZ {
    const range = this.centerRange(model)
    if (!range) return { x, z }
    return {
      x: THREE.MathUtils.clamp(x, range.minX, Math.max(range.minX, range.maxX)),
      z: THREE.MathUtils.clamp(z, range.minZ, Math.max(range.minZ, range.maxZ)),
    }
  }

  // ---------------------------------------------------------------------------
  // 이동 / 회전
  // ---------------------------------------------------------------------------

  /** 옮기기 시작: 위에 올려진 물건을 함께 데려간다 */
  public beginMove(model: BaseModel): MoveSession {
    const origin = model.getPosition()
    const cargo = this.dependentsOf(model.getId()).map<Cargo>((m) => {
      const p = m.getPosition()
      return {
        model: m,
        offset: new THREE.Vector3(p.x - origin.x, p.y - origin.y, p.z - origin.z),
        startPosition: p,
        startRotation: m.getRotation(),
      }
    })
    return {
      model,
      startPosition: origin,
      startRotation: model.getRotation(),
      startSupporterId: this.getSupporterId(model.getId()),
      cargo,
      exclude: new Set([model.getId(), ...cargo.map((c) => c.model.getId())]),
    }
  }

  /** 끄는 중: (x, z) 아래 표면(바닥 또는 받칠 수 있는 가구) 위로 따라 움직인다 */
  public previewMove(session: MoveSession, x: number, z: number): Spot {
    const clamped = this.clampToFloor(session.model, x, z)
    const spot = this.restingAt(session.model, clamped.x, clamped.z, session.exclude)
    this.applyMove(session, spot)
    return spot
  }

  /**
   * 내려놓기: 지금 자리가 막혔으면 근처 빈자리로, 그것도 없으면 원래 자리로 되돌린다.
   * 옮겨졌으면 true.
   */
  public commitMove(session: MoveSession): boolean {
    const p = session.model.getPosition()
    const spot =
      this.validSpotAt(session.model, p.x, p.z, session.exclude) ??
      this.findSpot(session.model, { x: p.x, z: p.z }, session.exclude, { maxRadius: NEAR_RADIUS })

    if (!spot) {
      this.cancelMove(session)
      return false
    }

    this.applyMove(session, spot)
    this.supporterOf.set(session.model.getId(), spot.supporterId)
    this.settleCargo(session)
    this.visualizer.update(session.model)
    return true
  }

  /** 옮기기 취소: 가구와 짐을 처음 상태로 */
  public cancelMove(session: MoveSession): void {
    session.model.setRotation(session.startRotation)
    session.model.setPosition(session.startPosition)
    for (const c of session.cargo) {
      c.model.setRotation(c.startRotation)
      c.model.setPosition(c.startPosition)
    }
  }

  /** 90도 회전. 위에 올려진 물건도 같이 돈다. 회전한 모양으로 놓을 곳이 없으면 되돌리고 false. */
  public rotate(model: BaseModel, direction: 1 | -1): boolean {
    const session = this.beginMove(model)
    model.rotateY90(direction)
    const angle = (direction * Math.PI) / 2
    for (const c of session.cargo) {
      c.offset.applyAxisAngle(UP, angle)
      c.model.setRotation({ y: c.model.getRotation().y + angle })
    }
    this.applyMove(session, session.startPosition)
    return this.commitMove(session)
  }

  /** 지금 자리에 다시 내려놓는다 (아래가 바뀌었을 때) */
  public resettle(model: BaseModel): boolean {
    const session = this.beginMove(model)
    const p = model.getPosition()
    this.previewMove(session, p.x, p.z)
    if (this.commitMove(session)) return true
    // 근처에 자리가 없으면 바닥 어디든
    const spot = this.findSpot(model, { x: p.x, z: p.z }, session.exclude)
    if (!spot) return false
    this.applyMove(session, spot)
    this.supporterOf.set(model.getId(), spot.supporterId)
    this.settleCargo(session)
    return true
  }

  /** 바닥 모양이 바뀐 뒤 가구를 다시 앉힌다. 놓을 곳이 없는 가구 id 목록을 돌려준다. */
  public repositionModelsAfterFloorChange(): string[] {
    const floorModels = [...this.models.values()].filter((m) => !isWallModel(m) && m.isModelLoaded())
    if (!this.hasFloorMeshes()) return floorModels.map((m) => m.getId())

    // 바닥에 직접 놓인 가구부터 (위에 올려진 물건은 함께 움직인다)
    const roots = floorModels
      .filter((m) => !this.models.has(this.getSupporterId(m.getId()) ?? ''))
      .sort((a, b) => a.getPosition().y - b.getPosition().y)

    const toDelete: string[] = []
    for (const model of roots) {
      if (!this.resettle(model)) toDelete.push(model.getId())
    }
    return toDelete
  }

  // ---------------------------------------------------------------------------
  // 내부
  // ---------------------------------------------------------------------------

  /** 가구를 spot으로, 짐은 상대 위치를 유지해 함께 */
  private applyMove(session: MoveSession, spot: ModelPosition): void {
    session.model.setPosition({ x: spot.x, y: spot.y, z: spot.z })
    for (const c of session.cargo) {
      c.model.setPosition({ x: spot.x + c.offset.x, y: spot.y + c.offset.y, z: spot.z + c.offset.z })
    }
  }

  /** 함께 옮긴 짐을 아래층부터 새 자리에 맞게 다시 앉힌다 */
  private settleCargo(session: MoveSession): void {
    for (const c of session.cargo) {
      const id = c.model.getId()
      const p = c.model.getPosition()
      const exclude = new Set([id, ...this.dependentsOf(id).map((m) => m.getId())])
      const spot =
        this.validSpotAt(c.model, p.x, p.z, exclude) ??
        this.findSpot(c.model, { x: p.x, z: p.z }, exclude, { maxRadius: NEAR_RADIUS }) ??
        this.findSpot(c.model, { x: p.x, z: p.z }, exclude)
      if (spot) {
        c.model.setPosition(spot)
        this.supporterOf.set(id, spot.supporterId)
      }
      this.visualizer.update(c.model)
    }
  }

  /** 판정에 쓸 다른 가구들의 현재 발자국 */
  private others(exclude: Set<string>): Other[] {
    const result: Other[] = []
    this.models.forEach((model, id) => {
      if (exclude.has(id) || !model.isModelLoaded()) return
      const fp = footprintAt(model)
      if (fp) result.push({ id, model, fp })
    })
    return result
  }

  /** 받치는 가구의 윗면 높이: 대상 발자국 안쪽 몇 지점에서 아래로 쏜 레이 중 가장 높은 곳 */
  private surfaceTop(other: Other, fp: Footprint): number | null {
    const meshes = this.collectMeshes((m) => m === other.model)
    const cx = (fp.minX + fp.maxX) / 2
    const cz = (fp.minZ + fp.maxZ) / 2
    const hx = (fp.maxX - fp.minX) / 4
    const hz = (fp.maxZ - fp.minZ) / 4
    let top: number | null = null
    for (const [x, z] of [[cx, cz], [cx - hx, cz - hz], [cx + hx, cz - hz], [cx - hx, cz + hz], [cx + hx, cz + hz]]) {
      const hit = this.raycastDown(x, z, other.fp.maxY + 1, meshes)[0]
      if (hit && (top === null || hit.point.y > top)) top = hit.point.y
    }
    return top
  }

  /** 발자국이 바닥 경계 안에 들어오는 중심 좌표 범위 */
  private centerRange(model: BaseModel): FloorBounds | null {
    const bounds = this.getFloorBounds()
    const fp = footprintAt(model, 0, 0)
    if (!bounds || !fp) return null
    const range = { minX: bounds.minX - fp.minX, maxX: bounds.maxX - fp.maxX, minZ: bounds.minZ - fp.minZ, maxZ: bounds.maxZ - fp.maxZ }
    return range.minX <= range.maxX + 1e-9 && range.minZ <= range.maxZ + 1e-9 ? range : null
  }
}

const UP = new THREE.Vector3(0, 1, 0)

/** min~max 사이의 탐색 격자 좌표 (정수 인덱스로 만들어 부동소수점 누적 오차가 없다) + 양 끝 */
function axisSamples(min: number, max: number): number[] {
  const values = new Set<number>([min, max])
  const from = Math.ceil(min / SEARCH_STEP - 1e-6)
  const to = Math.floor(max / SEARCH_STEP + 1e-6)
  for (let i = from; i <= to; i++) values.add(THREE.MathUtils.clamp(i * SEARCH_STEP, min, max))
  return [...values]
}
