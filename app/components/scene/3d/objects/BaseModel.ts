import * as THREE from 'three'
import { loadGLBModel } from '../scenes/loadGLBModel'
import { assetPath } from '../../../../lib/paths'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export type ModelPosition = Vec3
export type ModelScale = Vec3
export type ModelRotation = Vec3

/** 메시 AABB 대신 쓰는 원기둥 충돌 영역 (램프, 원형 테이블 등) */
export interface CustomBoundingBox {
  type: 'cylinder'
  radius: number
  height: number
  offsetY: number // 모델 원점에서 바운딩박스 바닥까지의 오프셋
}

let idCounter = 0
function generateId(): string {
  idCounter += 1
  return `model_${Date.now().toString(36)}_${idCounter}`
}

export abstract class BaseModel {
  protected model?: THREE.Group
  protected readonly modelPath: string
  protected position: ModelPosition
  protected scale: ModelScale
  protected rotation: ModelRotation
  protected isLoaded = false
  protected readonly id = generateId()
  protected visible = true
  protected customBoundingBox?: CustomBoundingBox

  constructor(
    modelPath: string,
    position: ModelPosition = { x: 0, y: 0, z: 0 },
    scale: ModelScale = { x: 1, y: 1, z: 1 },
    rotation: ModelRotation = { x: 0, y: 0, z: 0 },
  ) {
    this.modelPath = modelPath
    this.position = { ...position }
    this.scale = { ...scale }
    this.rotation = { ...rotation }
  }

  /** 모델 타입 (배치 규칙에 사용). 'wall'은 벽 부착 가구, 'rug'는 바닥 깔개. */
  public abstract getType(): string

  /** 매 프레임 호출 */
  public abstract update(): void

  /** 로드 직후 1회 호출 (바운딩박스, 조명 등 모델별 설정) */
  protected setupModel(): void {}

  public async load(): Promise<void> {
    this.model = await this.createObject()
    this.model.userData.modelId = this.id
    this.applyTransforms()
    this.setupModel()
    this.isLoaded = true
  }

  /** 기본 구현: GLB 파일 로드. 절차적으로 만드는 모델은 재정의한다. */
  protected createObject(): Promise<THREE.Group> {
    return loadGLBModel(assetPath(this.modelPath))
  }

  protected applyTransforms(): void {
    if (!this.model) return
    this.model.position.set(this.position.x, this.position.y, this.position.z)
    this.model.scale.set(this.scale.x, this.scale.y, this.scale.z)
    this.model.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z)
    // 레이캐스트/바운딩박스 계산이 렌더 루프를 기다리지 않도록 즉시 갱신
    this.model.updateMatrixWorld(true)
  }

  public addToScene(scene: THREE.Scene): void {
    if (this.model && this.isLoaded) scene.add(this.model)
  }

  public removeFromScene(scene: THREE.Scene): void {
    if (this.model) scene.remove(this.model)
  }

  public setPosition(position: Partial<ModelPosition>): void {
    this.position = { ...this.position, ...position }
    this.applyTransforms()
  }

  public setScale(scale: Partial<ModelScale>): void {
    this.scale = { ...this.scale, ...scale }
    this.applyTransforms()
  }

  public setRotation(rotation: Partial<ModelRotation>): void {
    this.rotation = { ...this.rotation, ...rotation }
    this.applyTransforms()
  }

  public getPosition(): ModelPosition {
    return { ...this.position }
  }

  public getScale(): ModelScale {
    return { ...this.scale }
  }

  public getRotation(): ModelRotation {
    return { ...this.rotation }
  }

  /** Y축으로 90도 회전 (direction: 1 = 오른쪽, -1 = 왼쪽) */
  public rotateY90(direction: 1 | -1 = 1): void {
    this.setRotation({ y: this.rotation.y + (direction * Math.PI) / 2 })
  }

  public getId(): string {
    return this.id
  }

  public getModel(): THREE.Group | undefined {
    return this.model
  }

  public isModelLoaded(): boolean {
    return this.isLoaded
  }

  public isVisible(): boolean {
    return this.visible
  }

  public setVisible(visible: boolean): void {
    this.visible = visible
    if (this.model) this.model.visible = visible
  }

  /** 테마 변경 알림 (조명이 있는 모델에서 재정의) */
  public setTheme(isDarkMode: boolean): void {
    void isDarkMode
  }

  public getCustomBoundingBox(): CustomBoundingBox | undefined {
    return this.customBoundingBox
  }

  protected setCustomBoundingBox(boundingBox: CustomBoundingBox): void {
    this.customBoundingBox = boundingBox
  }

  /** 현재 모델 AABB에서 원기둥 바운딩박스를 만든다. radius를 주지 않으면 가로/세로 중 큰 쪽의 절반. */
  protected setupCylinderBoundingBox(radius?: number): void {
    if (!this.model) return
    const box = new THREE.Box3().setFromObject(this.model)
    this.setCustomBoundingBox({
      type: 'cylinder',
      radius: radius ?? Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2,
      height: box.max.y - box.min.y,
      offsetY: box.min.y - this.model.position.y,
    })
  }

  public dispose(): void {
    this.model?.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.geometry.dispose()
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) value.dispose()
        }
        material.dispose()
      }
    })
  }
}
