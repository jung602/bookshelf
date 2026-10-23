import * as THREE from 'three'
import type { BaseModel } from '../../objects/BaseModel'
import { isWallModel } from '../../objects/modelTypes'
import { calculateBoundingBox } from './BoundingBoxUtils'

const FLOOR_COLOR = 0x00ffff
const WALL_COLOR = 0xffff00

/** 디버그용 가구 바운딩박스 표시 (B 키 / 상단 버튼) */
export class BoundingBoxVisualizer {
  private helpers = new Map<string, THREE.LineSegments>()
  private enabled = false

  constructor(private scene: THREE.Scene, private models: Map<string, BaseModel>) {}

  public isEnabled(): boolean {
    return this.enabled
  }

  public toggle(): boolean {
    this.enabled = !this.enabled
    if (this.enabled) this.updateAll()
    else this.clear()
    return this.enabled
  }

  public updateAll(): void {
    if (!this.enabled) return
    for (const id of this.helpers.keys()) {
      if (!this.models.has(id)) this.remove(id)
    }
    this.models.forEach((model) => this.update(model))
  }

  public update(model: BaseModel): void {
    if (!this.enabled) return
    const object = model.getModel()
    if (!object) return

    this.remove(model.getId())
    const color = isWallModel(model) ? WALL_COLOR : FLOOR_COLOR
    const custom = model.getCustomBoundingBox()
    let helper: THREE.LineSegments

    if (custom?.type === 'cylinder') {
      const cylinder = new THREE.CylinderGeometry(custom.radius, custom.radius, custom.height, 16, 1, true)
      helper = new THREE.LineSegments(new THREE.EdgesGeometry(cylinder), new THREE.LineBasicMaterial({ color }))
      cylinder.dispose()
      const p = model.getPosition()
      helper.position.set(p.x, p.y + custom.offsetY + custom.height / 2, p.z)
    } else {
      // 배치 엔진이 실제로 쓰는 충돌 상자를 그린다
      helper = new THREE.Box3Helper(calculateBoundingBox(model) ?? new THREE.Box3().setFromObject(object), color)
    }

    this.scene.add(helper)
    this.helpers.set(model.getId(), helper)
  }

  public remove(modelId: string): void {
    const helper = this.helpers.get(modelId)
    if (!helper) return
    this.scene.remove(helper)
    helper.geometry.dispose()
    ;(helper.material as THREE.Material).dispose()
    this.helpers.delete(modelId)
  }

  public clear(): void {
    for (const id of [...this.helpers.keys()]) this.remove(id)
  }
}
