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
  private isDarkMode = false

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

    model.setTheme(this.isDarkMode)
    model.addToScene(this.scene)
    this.models.set(model.getId(), model)
    this.visualizer.update(model)
    return model.getId()
  }

  public removeModel(modelId: string): void {
    const model = this.models.get(modelId)
    if (!model) return

    // 지우기 전에, 이 가구가 받치고 있던 가구를 찾아둔다
    const affected = this.floorManager.findModelsAffectedByRemoval(modelId)

    model.removeFromScene(this.scene)
    model.dispose()
    this.models.delete(modelId)
    this.visualizer.remove(modelId)

    if (affected.length > 0) {
      this.floorManager.recalculateAffectedModelPositions(affected)
    } else if (!isWallModel(model)) {
      // 폴백: 바닥 가구가 빠졌으면 남은 바닥 가구 전체를 재검증
      const remaining = [...this.models.values()].filter((m) => !isWallModel(m)).map((m) => m.getId())
      this.floorManager.recalculateAffectedModelPositions(remaining)
    }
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

  public getFloorManager(): FloorModelManager {
    return this.floorManager
  }

  public getWallManager(): WallModelManager {
    return this.wallManager
  }

  public update(): void {
    this.models.forEach((model) => model.update())
  }

  public setDarkMode(isDarkMode: boolean): void {
    this.isDarkMode = isDarkMode
    this.models.forEach((model) => model.setTheme(isDarkMode))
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
