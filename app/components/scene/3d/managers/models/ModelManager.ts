import type * as THREE from 'three'
import type { BaseModel } from '../../objects/BaseModel'
import { isWallModel } from '../../objects/modelTypes'
import { SceneIndex } from '../SceneIndex'
import { BoundingBoxVisualizer } from '../visualization/BoundingBoxVisualizer'
import { FloorModelManager } from './FloorModelManager'
import { WallModelManager } from './WallModelManager'
import { collectModelMeshes } from './BaseModelManager'

/** 씬에 놓인 가구 목록과 바닥/벽 배치 매니저를 묶는다. */
export class ModelManager {
  private models = new Map<string, BaseModel>()
  private sceneIndex: SceneIndex
  private visualizer: BoundingBoxVisualizer
  private floorManager: FloorModelManager
  private wallManager: WallModelManager

  constructor(private scene: THREE.Scene) {
    this.sceneIndex = new SceneIndex(scene)
    this.visualizer = new BoundingBoxVisualizer(scene, this.models)
    this.floorManager = new FloorModelManager(scene, this.models, this.sceneIndex, this.visualizer)
    this.wallManager = new WallModelManager(scene, this.models, this.sceneIndex, this.visualizer)
  }

  /** 모델을 로드해 빈자리에 놓는다. 놓을 수 없으면 모델을 정리하고 Error를 던진다. */
  public async addModel(model: BaseModel): Promise<string> {
    try {
      await model.load()
      if (isWallModel(model)) this.wallManager.placeNewModel(model)
      else this.floorManager.placeNewModel(model)
    } catch (error) {
      model.dispose()
      throw error
    }

    model.addToScene(this.scene)
    this.models.set(model.getId(), model)
    this.visualizer.update(model)
    return model.getId()
  }

  public removeModel(modelId: string): void {
    const model = this.models.get(modelId)
    if (!model) return

    model.removeFromScene(this.scene)
    model.dispose()
    this.models.delete(modelId)
    this.visualizer.remove(modelId)

    // 이 가구 위에 올려져 있던 물건은 아래로 떨어진다
    this.floorManager.handleRemoval(modelId)
  }

  public getModel(modelId: string): BaseModel | undefined {
    return this.models.get(modelId)
  }

  public getAllModels(): BaseModel[] {
    return [...this.models.values()]
  }

  /** 레이캐스트용 가구 메시 목록 */
  public collectModelMeshes(filter?: (model: BaseModel) => boolean): THREE.Mesh[] {
    return collectModelMeshes(this.models, filter)
  }

  /** 새 벽 가구를 카메라에서 보이는 벽에 먼저 놓도록 */
  public setViewPosition(position: THREE.Vector3): void {
    this.wallManager.setViewPosition(position)
  }

  /** 벽 메시 (벽 가구 드래그 시 레이캐스트 대상) */
  public getWallMeshes(): THREE.Mesh[] {
    return this.sceneIndex.getWallMeshes()
  }

  public getFloorManager(): FloorModelManager {
    return this.floorManager
  }

  public getWallManager(): WallModelManager {
    return this.wallManager
  }

  public update(): void {
    this.models.forEach((model) => model.update())
  }

  /** 바닥/벽 메시가 바뀐 뒤 호출 */
  public rebuildIndex(): void {
    this.sceneIndex.rebuild()
  }

  public repositionModelsAfterFloorChange(): string[] {
    return this.floorManager.repositionModelsAfterFloorChange()
  }

  public repositionWallModelsAfterWallChange(): string[] {
    return this.wallManager.repositionWallModelsAfterWallChange()
  }

  public toggleBoundingBoxVisualization(): boolean {
    return this.visualizer.toggle()
  }

  public updateModelBoundingBox(modelId: string): void {
    const model = this.models.get(modelId)
    if (model) this.visualizer.update(model)
  }

  public updateAllBoundingBoxes(): void {
    this.visualizer.updateAll()
  }

  public dispose(): void {
    this.visualizer.clear()
    this.models.forEach((model) => {
      model.removeFromScene(this.scene)
      model.dispose()
    })
    this.models.clear()
  }
}
