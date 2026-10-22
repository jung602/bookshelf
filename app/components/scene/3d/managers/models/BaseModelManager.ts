import * as THREE from 'three'
import type { BaseModel } from '../../objects/BaseModel'
import type { SceneIndex } from '../SceneIndex'
import type { BoundingBoxVisualizer } from '../visualization/BoundingBoxVisualizer'
import { calculateBoundingBox } from '../visualization/BoundingBoxUtils'

/** 바닥 가구/벽 가구 매니저가 함께 쓰는 상태와 헬퍼 */
export abstract class BaseModelManager {
  protected raycaster = new THREE.Raycaster()
  private static readonly DOWN = new THREE.Vector3(0, -1, 0)

  constructor(
    protected scene: THREE.Scene,
    protected models: Map<string, BaseModel>,
    protected sceneIndex: SceneIndex,
    protected visualizer: BoundingBoxVisualizer,
  ) {
    // 드래그 중인 가구(OVERLAY_LAYER)도 레이캐스트 대상에 포함
    this.raycaster.layers.enableAll()
  }

  /** 모델 원점에서 모델 바닥면까지의 높이 차 (보통 음수 또는 0) */
  protected getModelBottomOffset(model: BaseModel): number {
    const custom = model.getCustomBoundingBox()
    if (custom) return custom.offsetY
    const box = calculateBoundingBox(model)
    return box ? box.min.y - model.getPosition().y : 0
  }

  /** (x, z) 바로 아래 바닥 높이. 바닥이 없으면 0 */
  public getFloorHeight(x: number, z: number): number {
    const floorMeshes = this.sceneIndex.getFloorMeshes()
    if (floorMeshes.length === 0) return 0
    this.raycaster.set(new THREE.Vector3(x, 100, z), BaseModelManager.DOWN)
    return this.raycaster.intersectObjects(floorMeshes, false)[0]?.point.y ?? 0
  }

  /** 아래로 레이를 쏴서 맞은 목록 (바닥 + 선택적으로 다른 가구) */
  protected raycastDown(x: number, z: number, originY: number, targets: THREE.Object3D[]): THREE.Intersection[] {
    this.raycaster.set(new THREE.Vector3(x, originY, z), BaseModelManager.DOWN)
    return this.raycaster.intersectObjects(targets, false)
  }

  protected collectMeshes(filter: (model: BaseModel) => boolean): THREE.Mesh[] {
    return collectModelMeshes(this.models, filter)
  }
}

/** 레이캐스트용 가구 메시 목록. 각 메시의 userData.modelId에 소속 가구 id를 기록한다. */
export function collectModelMeshes(models: Map<string, BaseModel>, filter: (model: BaseModel) => boolean = () => true): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = []
  models.forEach((model, id) => {
    if (!model.isModelLoaded() || !filter(model)) return
    model.getModel()?.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.userData.modelId = id
        meshes.push(child)
      }
    })
  })
  return meshes
}
