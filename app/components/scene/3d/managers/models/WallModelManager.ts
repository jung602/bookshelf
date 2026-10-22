import * as THREE from 'three'
import type { BaseModel, Vec3 } from '../../objects/BaseModel'
import { isWallModel } from '../../objects/modelTypes'
import { BaseModelManager } from './BaseModelManager'
import { calculateBoundingBox } from '../visualization/BoundingBoxUtils'

const WALL_OFFSET = 0.01 // 벽에서 띄우는 거리
const PREFERRED_Y = 1.5 // 기본 부착 높이 (벽 중앙)
const COLLISION_MARGIN = 0.05

/** 벽이 X축과 나란한지 (회전 0 또는 π) */
const isAlongX = (rotationY: number) => Math.abs(rotationY) < 0.1 || Math.abs(rotationY - Math.PI) < 0.1

/**
 * 벽 가구 배치 규칙: 가장 가까운 벽에 붙이기, 벽 범위 안으로 제한, 벽 가구끼리 겹침 회피.
 */
export class WallModelManager extends BaseModelManager {
  /** 로드된 벽 가구를 방 중앙에서 가장 가까운 벽의 빈자리에 붙인다. */
  public placeNewModel(model: BaseModel): void {
    if (!this.canPlaceOnWall(model, 0, 0)) {
      throw new Error('벽 가구를 배치할 수 없습니다. 벽이 가구보다 작거나 벽이 없습니다.')
    }
    const position = this.findOptimalWallPosition(model, 0, 0, PREFERRED_Y)
    if (!position) throw new Error('벽에 배치할 수 있는 적절한 공간이 없습니다.')
    if (!this.attachToNearestWall(model, position.x, position.z, position.y)) throw new Error('벽에 부착할 수 없습니다.')
  }

  /** (targetX, targetZ)에서 가장 가까운 벽에 붙인다. 실패하면 false (모델은 일부 변경될 수 있음). */
  public attachToNearestWall(model: BaseModel, targetX: number, targetZ: number, targetY?: number): boolean {
    const wall = this.findNearestWall(targetX, targetZ)
    if (!wall || !this.isModelSmallerThanWall(model, wall)) return false

    const modelBox = calculateBoundingBox(model)
    if (!modelBox) return false
    const halfWidth = (modelBox.max.x - modelBox.min.x) / 2
    const halfHeight = (modelBox.max.y - modelBox.min.y) / 2

    const { position: wallPos, scale: wallScale } = wall
    const wallRotation = wall.rotation.y

    // 높이: 벽 범위 안, 바닥 아래로 뚫고 들어가지 않게
    const minAllowedY = this.getFloorHeight(targetX, targetZ) - this.getModelBottomOffset(model) + halfHeight
    const wallMinY = wallPos.y - wallScale.y / 2 + halfHeight
    const wallMaxY = wallPos.y + wallScale.y / 2 - halfHeight
    const attachY = Math.max(minAllowedY, wallMinY, Math.min(wallMaxY, targetY ?? PREFERRED_Y))

    // 벽을 따라 가구 폭만큼 안쪽으로 제한하고, 벽면에서 살짝 띄운다
    let attachX: number
    let attachZ: number
    if (isAlongX(wallRotation)) {
      attachX = THREE.MathUtils.clamp(targetX, wallPos.x - wallScale.x / 2 + halfWidth, wallPos.x + wallScale.x / 2 - halfWidth)
      attachZ = wallRotation < 0.1 ? wallPos.z + WALL_OFFSET : wallPos.z - WALL_OFFSET
    } else {
      attachZ = THREE.MathUtils.clamp(targetZ, wallPos.z - wallScale.x / 2 + halfWidth, wallPos.z + wallScale.x / 2 - halfWidth)
      attachX = Math.abs(wallRotation - Math.PI / 2) < 0.1 ? wallPos.x + WALL_OFFSET : wallPos.x - WALL_OFFSET
    }
    model.setRotation({ y: wallRotation })

    if (!this.canPlaceAtWallPosition(model, wall, attachX, attachY, attachZ)) return false
    model.setPosition({ x: attachX, y: attachY, z: attachZ })
    return true
  }

  /** 레이가 맞힌 벽에 붙인다 (드래그로 놓을 때). */
  public attachToVisibleWall(model: BaseModel, raycaster: THREE.Raycaster, camera: THREE.Camera): boolean {
    const hit = raycaster.intersectObjects(this.sceneIndex.getWallMeshes(), false)[0]
    if (!hit) return false
    return this.attachToSpecificWall(model, hit.object as THREE.Mesh, hit.point, camera)
  }

  /** 벽이 바뀐 뒤 벽 가구를 다시 붙인다. 붙일 수 없는 가구 id 목록을 돌려준다. */
  public repositionWallModelsAfterWallChange(): string[] {
    const toDelete: string[] = []
    this.models.forEach((model) => {
      if (!isWallModel(model) || !model.isModelLoaded()) return
      const p = model.getPosition()
      if (!this.attachToNearestWall(model, p.x, p.z, p.y)) toDelete.push(model.getId())
    })
    return toDelete
  }

  // ---------------------------------------------------------------------------

  private findNearestWall(x: number, z: number): THREE.Mesh | null {
    let nearest: THREE.Mesh | null = null
    let minDistance = Infinity
    for (const wall of this.sceneIndex.getWallMeshes()) {
      const distance = Math.hypot(x - wall.position.x, z - wall.position.z)
      if (distance < minDistance) {
        minDistance = distance
        nearest = wall
      }
    }
    return nearest
  }

  private isModelSmallerThanWall(model: BaseModel, wall: THREE.Mesh): boolean {
    const box = calculateBoundingBox(model)
    if (!box) return false
    return box.max.x - box.min.x < wall.scale.x && box.max.y - box.min.y < wall.scale.y
  }

  private canPlaceOnWall(model: BaseModel, x: number, z: number): boolean {
    const wall = this.findNearestWall(x, z)
    return !!wall && this.isModelSmallerThanWall(model, wall)
  }

  private isPointInWallBounds(point: Vec3, wall: THREE.Mesh): boolean {
    const { position: p, scale: s } = wall
    if (point.y < p.y - s.y / 2 || point.y > p.y + s.y / 2) return false
    return isAlongX(wall.rotation.y)
      ? point.x >= p.x - s.x / 2 && point.x <= p.x + s.x / 2
      : point.z >= p.z - s.x / 2 && point.z <= p.z + s.x / 2
  }

  /** (x, y, z)에 두면 가구 AABB가 벽 면 안에 완전히 들어가는지 */
  private canPlaceAtWallPosition(model: BaseModel, wall: THREE.Mesh, x: number, y: number, z: number): boolean {
    const box = calculateBoundingBox(model, x, z)
    if (!box) return false

    const halfHeight = (box.max.y - box.min.y) / 2
    const minY = y - halfHeight
    const maxY = y + halfHeight
    const midX = (box.min.x + box.max.x) / 2
    const midZ = (box.min.z + box.max.z) / 2

    const samples: Vec3[] = [{ x: midX, y, z: midZ }, { x: midX, y: minY, z: midZ }, { x: midX, y: maxY, z: midZ }]
    for (const px of [box.min.x, box.max.x]) {
      for (const py of [minY, maxY]) {
        for (const pz of [box.min.z, box.max.z]) samples.push({ x: px, y: py, z: pz })
      }
    }
    return samples.every((point) => this.isPointInWallBounds(point, wall))
  }

  /** 벽 바깥쪽(카메라를 향하는 쪽) 법선 */
  private getWallNormal(wall: THREE.Mesh, camera?: THREE.Camera): THREE.Vector3 {
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(wall.matrixWorld).normalize()
    if (camera) {
      const cameraDirection = camera.getWorldDirection(new THREE.Vector3())
      if (normal.dot(cameraDirection) > 0) normal.negate()
    }
    return normal
  }

  private attachToSpecificWall(model: BaseModel, wall: THREE.Mesh, hitPoint: THREE.Vector3, camera?: THREE.Camera): boolean {
    if (!this.isModelSmallerThanWall(model, wall)) return false

    const normal = this.getWallNormal(wall, camera)
    const attach = hitPoint.clone().addScaledVector(normal, WALL_OFFSET)

    // 벽/모델 높이 기준 Y 제한
    const wallBox = new THREE.Box3().setFromObject(wall)
    let minY = wallBox.min.y + 0.05
    let maxY = wallBox.max.y - 0.05
    const object = model.getModel()
    if (object) {
      const modelBox = new THREE.Box3().setFromObject(object)
      const modelHeight = modelBox.max.y - modelBox.min.y
      if (Number.isFinite(modelHeight) && modelHeight > 0) {
        minY = wallBox.min.y + modelHeight * 0.5
        maxY = wallBox.max.y - modelHeight * 0.05
      }
    }
    attach.y = THREE.MathUtils.clamp(hitPoint.y, minY, maxY)

    model.setPosition({ x: attach.x, y: attach.y, z: attach.z })
    model.setRotation({ y: Math.atan2(normal.x, normal.z) })
    return this.canPlaceAtWallPosition(model, wall, attach.x, attach.y, attach.z)
  }

  /** 다른 벽 가구와 겹치지 않는 위치 탐색: 목표 지점 → 같은 벽 다른 높이 → 다른 벽 */
  private findOptimalWallPosition(model: BaseModel, x: number, z: number, preferredY: number): Vec3 | null {
    if (!this.hasWallCollisionAt(model, x, z, preferredY)) return { x, y: preferredY, z }

    const sameWallYs = [preferredY + 0.3, preferredY - 0.3, preferredY + 0.6, preferredY - 0.6, 2.0, 1.0, 0.5]
    const offsets = [
      { x: 0, z: 0 },
      { x: 0.2, z: 0 },
      { x: -0.2, z: 0 },
      { x: 0, z: 0.2 },
      { x: 0, z: -0.2 },
    ]
    for (const y of sameWallYs) {
      for (const o of offsets) {
        if (!this.hasWallCollisionAt(model, x + o.x, z + o.z, y)) return { x: x + o.x, y, z: z + o.z }
      }
    }

    for (const wall of this.sceneIndex.getWallMeshes()) {
      const w = wall.position
      if (Math.hypot(x - w.x, z - w.z) < 0.5) continue // 같은 벽
      const candidates: Vec3[] = [
        { x: w.x, y: preferredY, z: w.z },
        { x: w.x, y: PREFERRED_Y, z: w.z },
        { x: w.x + 0.3, y: preferredY, z: w.z },
        { x: w.x - 0.3, y: preferredY, z: w.z },
        { x: w.x, y: preferredY, z: w.z + 0.3 },
        { x: w.x, y: preferredY, z: w.z - 0.3 },
      ]
      for (const c of candidates) {
        if (this.canPlaceOnWall(model, c.x, c.z) && !this.hasWallCollisionAt(model, c.x, c.z, c.y)) return c
      }
    }
    return null
  }

  private hasWallCollisionAt(model: BaseModel, x: number, z: number, y: number): boolean {
    const box = calculateBoundingBox(model)
    if (!box) return false
    const size = box.getSize(new THREE.Vector3())

    for (const other of this.models.values()) {
      if (other === model || !isWallModel(other)) continue
      const otherBox = calculateBoundingBox(other)
      if (!otherBox) continue
      const otherSize = otherBox.getSize(new THREE.Vector3())
      const p = other.getPosition()
      if (
        Math.abs(x - p.x) < (size.x + otherSize.x) / 2 + COLLISION_MARGIN &&
        Math.abs(y - p.y) < (size.y + otherSize.y) / 2 + COLLISION_MARGIN &&
        Math.abs(z - p.z) < (size.z + otherSize.z) / 2 + COLLISION_MARGIN
      ) {
        return true
      }
    }
    return false
  }
}
