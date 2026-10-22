import * as THREE from 'three'
import type { BaseModel } from '../../objects/BaseModel'

/**
 * 모델 메시의 월드 AABB를 계산한다.
 * x, z(, y)를 주면 모델을 그 위치로 옮겼다고 가정한 AABB를 돌려준다 (모델 상태는 바뀌지 않음).
 */
export function calculateBoundingBox(model: BaseModel, x?: number, z?: number, y?: number): THREE.Box3 | null {
  const object = model.getModel()
  if (!object) return null

  const position = model.getPosition()
  const original = object.position.clone()

  object.position.set(x ?? position.x, y ?? position.y, z ?? position.z)
  object.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(object)

  object.position.copy(original)
  object.updateMatrixWorld(true)
  return box
}
