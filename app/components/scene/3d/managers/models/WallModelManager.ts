import * as THREE from 'three'
import type { BaseModel, ModelPosition, ModelRotation } from '../../objects/BaseModel'
import { isWallModel } from '../../objects/modelTypes'
import { BaseModelManager } from './BaseModelManager'
import { calculateBoundingBox, getLocalBounds } from '../visualization/BoundingBoxUtils'
import type { WallRun } from '../SceneIndex'

/** 벽면에서 띄우는 거리 */
const WALL_OFFSET = 0.01
/** 빈자리 탐색 간격 */
const SEARCH_STEP = 0.05
/** 겹침 판정 여유 */
const MARGIN = 0.01

/** 벽 가구 하나를 옮기는 동안의 상태 */
export interface WallMoveSession {
  model: BaseModel
  startPosition: ModelPosition
  startRotation: ModelRotation
  /** 잡은 지점과 가구 중심의 차이 (같은 벽 위에서 손 위치를 유지) */
  run: WallRun | null
  grabAlong: number
  grabY: number
}

/**
 * 벽 가구 배치: 이어진 벽(WallRun) 단위로 붙이고, 벽 범위·높이 안으로 제한하며,
 * 다른 벽 가구와 겹치지 않게 한다.
 */
export class WallModelManager extends BaseModelManager {
  private viewPosition = new THREE.Vector3(10, 10, 10)

  /** 새 벽 가구를 보이는 벽 쪽에 먼저 놓기 위해 카메라 위치를 알려준다 */
  public setViewPosition(position: THREE.Vector3): void {
    this.viewPosition.copy(position)
  }

  /** 보이는 벽부터, 긴 벽부터 빈자리를 찾아 붙인다 */
  public placeNewModel(model: BaseModel): void {
    const runs = this.sceneIndex.getWallRuns()
    if (runs.length === 0) throw new Error('벽 가구를 배치할 수 없습니다. 벽이 없습니다.')

    const exclude = new Set([model.getId()])
    const ordered = [...runs].sort((a, b) => this.runScore(b) - this.runScore(a))
    for (const run of ordered) {
      if (this.findFreeOnRun(model, run, (run.min + run.max) / 2, this.defaultOriginY(model, run), exclude)) return
    }
    throw new Error('벽에 배치할 수 있는 공간이 없습니다. 벽 가구를 줄이거나 바닥을 넓혀 벽을 늘려주세요.')
  }

  // ---------------------------------------------------------------------------
  // 이동
  // ---------------------------------------------------------------------------

  public beginMove(model: BaseModel, hit?: THREE.Intersection): WallMoveSession {
    const p = model.getPosition()
    const run = hit ? (this.sceneIndex.getWallRun(hit.object) ?? null) : this.runOf(model)
    return {
      model,
      startPosition: p,
      startRotation: model.getRotation(),
      run,
      grabAlong: run && hit ? alongOf(run, p) - alongOf(run, hit.point) : 0,
      grabY: hit ? p.y - hit.point.y : 0,
    }
  }

  /** 끄는 중: 포인터가 가리키는 벽 위로 따라 붙는다 */
  public previewMove(session: WallMoveSession, hit: THREE.Intersection): void {
    const run = this.sceneIndex.getWallRun(hit.object)
    if (!run) return
    const along = alongOf(run, hit.point) + (run === session.run ? session.grabAlong : 0)
    const before = { position: session.model.getPosition(), rotation: session.model.getRotation() }
    if (!this.attach(session.model, run, along, hit.point.y + session.grabY)) {
      // 이 벽에는 안 들어감: 직전 자리 유지
      session.model.setRotation(before.rotation)
      session.model.setPosition(before.position)
    }
  }

  /** 내려놓기: 다른 벽 가구와 겹치면 같은 벽의 가까운 빈자리로, 없으면 원위치. 옮겨졌으면 true */
  public commitMove(session: WallMoveSession): boolean {
    const model = session.model
    const exclude = new Set([model.getId()])
    if (!this.collides(model, exclude)) return true

    const run = this.runOf(model)
    const p = model.getPosition()
    if (run && this.findFreeOnRun(model, run, alongOf(run, p), p.y, exclude)) return true
    this.cancelMove(session)
    return false
  }

  public cancelMove(session: WallMoveSession): void {
    session.model.setRotation(session.startRotation)
    session.model.setPosition(session.startPosition)
  }

  /** 회전 버튼: 방을 따라 다음 벽으로 옮긴다 (direction 방향). 옮겨졌으면 true */
  public moveToNextWall(model: BaseModel, direction: 1 | -1): boolean {
    const runs = this.runsAroundRoom()
    const current = this.runOf(model)
    if (!current || runs.length < 2) return false

    const start = runs.indexOf(current)
    const exclude = new Set([model.getId()])
    const y = model.getPosition().y
    const before = { position: model.getPosition(), rotation: model.getRotation() }
    for (let step = 1; step < runs.length; step++) {
      const run = runs[(start + direction * step + runs.length * step) % runs.length]
      if (this.findFreeOnRun(model, run, (run.min + run.max) / 2, y, exclude)) return true
    }
    model.setRotation(before.rotation)
    model.setPosition(before.position)
    return false
  }

  /** 벽이 바뀐 뒤 벽 가구를 다시 붙인다. 붙일 곳이 없는 가구 id 목록을 돌려준다. */
  public repositionWallModelsAfterWallChange(): string[] {
    const toDelete: string[] = []
    const wallModels = [...this.models.values()].filter((m) => isWallModel(m) && m.isModelLoaded())
    for (const model of wallModels) {
      const p = model.getPosition()
      const exclude = new Set([model.getId()])
      const runs = [...this.sceneIndex.getWallRuns()].sort((a, b) => distanceToRun(a, p) - distanceToRun(b, p))
      const placed = runs.some((run) => this.findFreeOnRun(model, run, alongOf(run, p), p.y, exclude))
      if (!placed) toDelete.push(model.getId())
    }
    return toDelete
  }

  // ---------------------------------------------------------------------------
  // 내부
  // ---------------------------------------------------------------------------

  /**
   * run 위 along 지점, 원점 높이 originY에 붙인다. 벽 길이·높이 안으로 밀어 넣고 뒷면을 벽에 붙인다.
   * 가구가 벽보다 크면 false.
   */
  private attach(model: BaseModel, run: WallRun, along: number, originY: number): boolean {
    model.setRotation({ y: run.rotationY })
    const pos: ModelPosition =
      run.axis === 'x' ? { x: along, y: originY, z: run.plane } : { x: run.plane, y: originY, z: along }
    const box = calculateBoundingBox(model, pos.x, pos.z, pos.y)
    if (!box) return false

    const a = run.axis
    const n = a === 'x' ? 'z' : 'x'
    if (box.max[a] - box.min[a] > run.max - run.min + 1e-6) return false
    if (box.max.y - box.min.y > run.height + 1e-6) return false

    if (box.min[a] < run.min) pos[a] += run.min - box.min[a]
    else if (box.max[a] > run.max) pos[a] -= box.max[a] - run.max

    if (box.min.y < 0) pos.y -= box.min.y
    else if (box.max.y > run.height) pos.y -= box.max.y - run.height

    // 벽 쪽 면이 벽에서 WALL_OFFSET만큼 떨어지도록
    pos[n] +=
      run.normal[n] > 0 ? run.plane + WALL_OFFSET - box.min[n] : run.plane - WALL_OFFSET - box.max[n]

    model.setPosition(pos)
    return true
  }

  /** 다른 벽 가구와 겹치는지 */
  private collides(model: BaseModel, exclude: Set<string>): boolean {
    const box = calculateBoundingBox(model)
    if (!box) return false
    for (const [id, other] of this.models) {
      if (exclude.has(id) || !isWallModel(other) || !other.isModelLoaded()) continue
      const o = calculateBoundingBox(other)
      if (!o) continue
      const ox = Math.min(box.max.x, o.max.x) - Math.max(box.min.x, o.min.x)
      const oy = Math.min(box.max.y, o.max.y) - Math.max(box.min.y, o.min.y)
      const oz = Math.min(box.max.z, o.max.z) - Math.max(box.min.z, o.min.z)
      // 벽을 따라 겹치고, 두께 방향으로는 같은 면에 붙어 있으면(5cm 이내) 충돌
      if (oy > MARGIN && ((ox > MARGIN && oz > -0.05) || (oz > MARGIN && ox > -0.05))) return true
    }
    return false
  }

  /** run 위에서 (along, originY)에 가까운 순으로 겹치지 않는 자리를 찾아 붙인다 */
  private findFreeOnRun(model: BaseModel, run: WallRun, along: number, originY: number, exclude: Set<string>): boolean {
    const length = run.max - run.min
    const candidates: { a: number; y: number; d: number }[] = []
    for (let da = -length; da <= length + 1e-9; da += SEARCH_STEP) {
      for (let dy = -run.height; dy <= run.height + 1e-9; dy += SEARCH_STEP * 2) {
        const a = along + da
        if (a < run.min - 1 || a > run.max + 1) continue
        candidates.push({ a, y: originY + dy, d: da * da + dy * dy * 4 }) // 같은 높이에서 옆으로 먼저
      }
    }
    candidates.sort((p, q) => p.d - q.d)

    const before = { position: model.getPosition(), rotation: model.getRotation() }
    let lastKey = ''
    for (const c of candidates) {
      if (!this.attach(model, run, c.a, c.y)) break // 벽보다 큼
      // 밀어 넣기 때문에 같은 자리가 반복되면 건너뛴다
      const p = model.getPosition()
      const key = `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`
      if (key === lastKey) continue
      lastKey = key
      if (!this.collides(model, exclude)) return true
    }
    model.setRotation(before.rotation)
    model.setPosition(before.position)
    return false
  }

  /** 지금 붙어 있는 벽 */
  private runOf(model: BaseModel): WallRun | null {
    const p = model.getPosition()
    let best: WallRun | null = null
    let bestD = Infinity
    for (const run of this.sceneIndex.getWallRuns()) {
      const d = distanceToRun(run, p) + (Math.abs(run.rotationY - model.getRotation().y) < 0.01 ? 0 : 0.5)
      if (d < bestD) {
        bestD = d
        best = run
      }
    }
    return best
  }

  /** 가구 세로 중심이 벽 높이 중간에 오는 원점 높이 */
  private defaultOriginY(model: BaseModel, run: WallRun): number {
    const local = getLocalBounds(model)
    return local ? run.height / 2 - (local.min.y + local.max.y) / 2 : run.height / 2
  }

  /** 새 가구를 놓을 벽 우선순위: 카메라 쪽을 보는 벽 > 긴 벽 */
  private runScore(run: WallRun): number {
    const center = runCenter(run)
    const toCamera = this.viewPosition.clone().sub(center).setY(0).normalize()
    const visible = run.normal.dot(toCamera) > 0 ? 100 : 0
    return visible + (run.max - run.min)
  }

  /** 방 중심을 기준으로 각도 순서로 정렬한 벽 */
  private runsAroundRoom(): WallRun[] {
    const bounds = this.sceneIndex.getFloorBounds()
    const cx = bounds ? (bounds.minX + bounds.maxX) / 2 : 0
    const cz = bounds ? (bounds.minZ + bounds.maxZ) / 2 : 0
    const angle = (r: WallRun) => {
      const c = runCenter(r)
      return Math.atan2(c.z - cz, c.x - cx)
    }
    return [...this.sceneIndex.getWallRuns()].sort((a, b) => angle(a) - angle(b))
  }
}

function alongOf(run: WallRun, p: { x: number; z: number }): number {
  return run.axis === 'x' ? p.x : p.z
}

function runCenter(run: WallRun): THREE.Vector3 {
  const mid = (run.min + run.max) / 2
  return run.axis === 'x' ? new THREE.Vector3(mid, 0, run.plane) : new THREE.Vector3(run.plane, 0, mid)
}

/** 점에서 벽 선분까지의 수평 거리 */
function distanceToRun(run: WallRun, p: { x: number; z: number }): number {
  const along = THREE.MathUtils.clamp(alongOf(run, p), run.min, run.max)
  const across = run.axis === 'x' ? p.z - run.plane : p.x - run.plane
  return Math.hypot(alongOf(run, p) - along, across)
}
