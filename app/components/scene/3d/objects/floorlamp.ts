import * as THREE from 'three'
import { BaseModel, type ModelPosition, type ModelScale, type ModelRotation } from './BaseModel'

/** 플로어 램프 (불은 꺼진 상태) */
export class FloorLampModel extends BaseModel {
  private lightIntensity = 1

  constructor(
    position: ModelPosition = { x: 0, y: 0, z: 0 },
    scale: ModelScale = { x: 1.5, y: 1.5, z: 1.5 },
    rotation: ModelRotation = { x: 0, y: 0, z: 0 },
  ) {
    super('/3d/main/models/floorlamp.glb', position, scale, rotation)
  }

  public getType(): string {
    return 'floorlamp'
  }

  public update(): void {}

  public setLightIntensity(intensity: number): void {
    this.lightIntensity = THREE.MathUtils.clamp(intensity, 0, 2)
    this.forEachLight((light) => (light.intensity = this.lightIntensity))
  }

  protected setupModel(): void {
    if (!this.model) return
    this.setupCylinderBoundingBox()

    // glTF에 포함된 조명 정리: Directional/Spot은 아래로 살짝 내리고, PointLight는 아래를 비추는 SpotLight로 교체
    const pointLights: THREE.PointLight[] = []
    this.model.traverse((child) => {
      if (child instanceof THREE.DirectionalLight || child instanceof THREE.SpotLight) {
        child.intensity = this.lightIntensity
        child.color.setRGB(1, 1, 1)
        child.position.y -= 0.3
        if (child instanceof THREE.SpotLight) {
          Object.assign(child, { distance: 30, angle: Math.PI / 2, penumbra: 10, decay: 1 })
          child.target.position.set(0, -2, 0)
        }
      } else if (child instanceof THREE.PointLight) {
        pointLights.push(child)
      }
    })

    for (const pointLight of pointLights) {
      const parent = pointLight.parent
      if (!parent) continue
      const position = pointLight.position.clone()
      const spotLight = new THREE.SpotLight(pointLight.color, pointLight.intensity || this.lightIntensity)
      spotLight.position.copy(position)
      spotLight.position.y -= 0.3
      Object.assign(spotLight, { distance: 30, angle: Math.PI / 2, penumbra: 1, decay: 1 })
      spotLight.target.position.set(position.x, position.y - 2, position.z)
      parent.remove(pointLight)
      parent.add(spotLight, spotLight.target)
    }

    this.turnOff()
  }

  /** 발광과 조명을 끈다 (밝은 종이 위 판화에서는 램프가 빛나지 않는다) */
  private turnOff(): void {
    if (!this.model) return

    this.model.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
        child.material.emissive.setRGB(0, 0, 0)
        child.material.emissiveIntensity = 0
      }
    })
    this.forEachLight((light) => (light.visible = false))
  }

  private forEachLight(fn: (light: THREE.DirectionalLight | THREE.SpotLight) => void): void {
    this.model?.traverse((child) => {
      if (child instanceof THREE.DirectionalLight || child instanceof THREE.SpotLight) fn(child)
    })
  }
}
