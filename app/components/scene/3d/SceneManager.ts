import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { Lights } from './scenes/Lights'
import { Room, cloneGrid, createDefaultGrid, type FloorGrid } from './scenes/Room'
import { RenderWBMPPass, type WBMPParams } from './passes/RenderWBMPPass'
import { ModelManager, InteractionManager, type GizmoState } from './managers'
import type { BaseModel } from './objects/BaseModel'
import { DEFAULT_FLOOR_TEXTURE } from '../../../lib/paths'

export interface RoomParams {
  wallHeight: number
  customGrid: FloorGrid // 5x5 격자 패턴
}

export interface TileState {
  floorTexture: string
  floorRepeat: number
  wallTexture?: string
  wallRepeat: number
}

export interface SceneManagerOptions {
  onGizmoStateChange?: (state: GizmoState) => void
  /** 사용자에게 알릴 메시지 (기본: window.alert) */
  onNotice?: (message: string) => void
  isDarkMode?: boolean
}

const COLORS = { wall: '#F3F4F6', floor: '#E5E6EA' }
const CAMERA_TARGET = new THREE.Vector3(0, 1.5, 0) // 벽 높이(3)의 중간
const MOBILE_BREAKPOINT = 450
const DARK_MODE_EXPOSURE = 2.4

/**
 * three.js 씬 전체(렌더러, 카메라, 조명, 방, 가구, 상호작용, 후처리)를 소유한다.
 * React 쪽에서는 이 클래스의 public 메서드만 사용한다.
 */
export class SceneManager {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.OrthographicCamera
  private readonly controls: OrbitControls
  private readonly composer: EffectComposer
  private readonly wbmpPass: RenderWBMPPass
  private readonly lights: Lights
  private readonly room: Room
  private readonly modelManager: ModelManager
  private readonly interactionManager: InteractionManager
  private readonly notify: (message: string) => void

  private animationId: number | null = null
  private disposed = false

  private roomParams: RoomParams = { wallHeight: 3, customGrid: createDefaultGrid() }
  private tileState: TileState = { floorTexture: DEFAULT_FLOOR_TEXTURE, floorRepeat: 1, wallRepeat: 1 }

  // 크기/줌 애니메이션 (frustumSize만 보간하고 렌더러 크기는 즉시 맞춘다)
  private size = { width: 0, height: 0 }
  private currentFrustumSize: number
  private targetFrustumSize: number
  private resizeAnimationSpeed = 0.15

  constructor(container: HTMLElement, options: SceneManagerOptions = {}) {
    this.container = container
    this.notify = options.onNotice ?? ((message) => window.alert(message))

    // 렌더러
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.appendChild(this.renderer.domElement)
    this.scene.background = null // 투명 배경

    const { width, height } = this.measureContainer()
    this.size = { width, height }
    this.renderer.setSize(width, height)

    // 카메라 (모바일은 줌인 상태로 시작)
    this.currentFrustumSize = this.targetFrustumSize = window.innerWidth < MOBILE_BREAKPOINT ? 6 : 10
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
    this.camera.position.set(10, 10, 10)
    this.applyProjection()

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.05
    this.controls.rotateSpeed = 0.5
    this.controls.target.copy(CAMERA_TARGET)
    this.controls.update()

    // 씬 구성
    const isDarkMode = options.isDarkMode ?? false
    this.lights = new Lights(this.scene, isDarkMode)
    this.room = new Room(this.scene)
    this.modelManager = new ModelManager(this.scene)
    this.modelManager.setDarkMode(isDarkMode)
    this.buildRoom()

    // 후처리
    this.composer = new EffectComposer(this.renderer)
    this.wbmpPass = new RenderWBMPPass(new THREE.Vector2(width, height), this.scene, this.camera, {
      exposure: isDarkMode ? DARK_MODE_EXPOSURE : 1,
    })
    this.wbmpPass.renderToScreen = true
    this.composer.addPass(this.wbmpPass)

    // 상호작용
    this.interactionManager = new InteractionManager(
      this.camera,
      this.renderer,
      this.modelManager,
      this.controls,
      options.onGizmoStateChange,
    )

    this.animate()
  }

  // ---------------------------------------------------------------------------
  // 방(바닥/벽)
  // ---------------------------------------------------------------------------

  /** 바닥 격자를 바꾸고, 바닥/벽이 사라진 자리의 가구를 재배치하거나 삭제한다. */
  public updateFloor(grid: FloorGrid): void {
    this.roomParams.customGrid = cloneGrid(grid)
    this.buildRoom()
    this.reconcileModels({ floor: true, walls: true })
  }

  public updateFloorTexture(textureUrl: string, repeat = 1): void {
    this.tileState.floorTexture = textureUrl
    this.tileState.floorRepeat = repeat
    this.buildRoom({ floor: true })
    this.modelManager.updateAllBoundingBoxes()
  }

  public updateWallTexture(textureUrl: string | null, repeat = 1): void {
    this.tileState.wallTexture = textureUrl ?? undefined
    this.tileState.wallRepeat = repeat
    this.buildRoom({ walls: true })
    this.reconcileModels({ walls: true })
  }

  public getCurrentTileState(): TileState {
    return { ...this.tileState }
  }

  /** 현재 렌더된 방 상태 (UI 동기화용) */
  public getCurrentRoomParams(): RoomParams {
    return { wallHeight: this.roomParams.wallHeight, customGrid: cloneGrid(this.roomParams.customGrid) }
  }

  private buildRoom(parts: { floor?: boolean; walls?: boolean } = { floor: true, walls: true }): void {
    this.room.build(
      {
        grid: this.roomParams.customGrid,
        wallHeight: this.roomParams.wallHeight,
        floorColor: COLORS.floor,
        wallColor: COLORS.wall,
        floorTexture: this.tileState.floorTexture,
        floorRepeat: this.tileState.floorRepeat,
        wallTexture: this.tileState.wallTexture,
        wallRepeat: this.tileState.wallRepeat,
      },
      parts,
    )
    this.modelManager.rebuildIndex()
  }

  /** 바닥/벽 변경 후 가구를 다시 앉히고, 놓을 곳이 없어진 가구는 삭제 후 알린다. */
  private reconcileModels(parts: { floor?: boolean; walls?: boolean }): void {
    if (parts.floor) {
      const removed = this.modelManager.repositionModelsAfterFloorChange()
      removed.forEach((id) => this.deleteModel(id))
      if (removed.length > 0) this.notify(`${removed.length}개의 가구가 바닥이 없어 삭제되었습니다.`)
    }
    if (parts.walls) {
      const removed = this.modelManager.repositionWallModelsAfterWallChange()
      removed.forEach((id) => this.deleteModel(id))
      if (removed.length > 0) this.notify(`${removed.length}개의 벽 가구가 벽이 없어 삭제되었습니다.`)
    }
    this.modelManager.updateAllBoundingBoxes()
  }

  // ---------------------------------------------------------------------------
  // 가구
  // ---------------------------------------------------------------------------

  /** 가구를 씬에 추가한다. 실패 시 사용자에게 보여줄 메시지를 담은 Error를 던진다. */
  public async addModel(model: BaseModel): Promise<string> {
    return this.modelManager.addModel(model)
  }

  public rotateModel(modelId: string, direction: 'left' | 'right' = 'right'): void {
    this.interactionManager.rotateModel(modelId, direction)
  }

  public deleteModel(modelId: string): void {
    this.modelManager.removeModel(modelId)
    this.interactionManager.clearSelection(modelId)
  }

  /** 기즈모를 닫는다 (선택 해제) */
  public clearSelection(): void {
    this.interactionManager.clearSelection()
  }

  /** 렌더 스타일/후처리 파라미터 변경 (예: { style: 'classic' }) */
  public setRenderParams(params: Partial<WBMPParams>): void {
    this.wbmpPass.updateParams(params)
  }

  public toggleBoundingBoxVisualization(): boolean {
    return this.modelManager.toggleBoundingBoxVisualization()
  }

  // ---------------------------------------------------------------------------
  // 테마 / 크기
  // ---------------------------------------------------------------------------

  public setDarkMode(isDarkMode: boolean): void {
    this.lights.setDarkMode(isDarkMode)
    // 다크 모드 조명은 어두우므로 판화 톤 계산 전에 밝기를 올린다
    this.wbmpPass.updateParams({ exposure: isDarkMode ? DARK_MODE_EXPOSURE : 1 })
    this.modelManager.setDarkMode(isDarkMode)
  }

  public getContainerSize(): { width: number; height: number } {
    return this.measureContainer()
  }

  public setResizeAnimationSpeed(speed: number): void {
    this.resizeAnimationSpeed = THREE.MathUtils.clamp(speed, 0.01, 1)
  }

  /** 렌더러 크기는 즉시 맞추고, 카메라 줌(frustumSize)은 부드럽게 보간한다. */
  public updateSizeAndFrustum(width: number, height: number, frustumSize: number): void {
    if (width <= 0 || height <= 0) return
    if (width !== this.size.width || height !== this.size.height) {
      this.size = { width, height }
      this.renderer.setSize(width, height)
      this.composer.setSize(width, height)
      this.applyProjection()
    }
    this.targetFrustumSize = frustumSize
  }

  private measureContainer(): { width: number; height: number } {
    const rect = this.container.getBoundingClientRect()
    return { width: rect.width || window.innerWidth, height: rect.height || window.innerHeight }
  }

  private applyProjection(): void {
    const aspect = this.size.width / this.size.height
    const f = this.currentFrustumSize
    this.camera.left = (-f * aspect) / 2
    this.camera.right = (f * aspect) / 2
    this.camera.top = f / 2
    this.camera.bottom = -f / 2
    this.camera.updateProjectionMatrix()
  }

  private stepFrustumAnimation(): void {
    const delta = this.targetFrustumSize - this.currentFrustumSize
    if (delta === 0) return
    this.currentFrustumSize = Math.abs(delta) < 0.01 ? this.targetFrustumSize : this.currentFrustumSize + delta * this.resizeAnimationSpeed
    this.applyProjection()
  }

  // ---------------------------------------------------------------------------
  // 루프 / 정리
  // ---------------------------------------------------------------------------

  private animate = () => {
    if (this.disposed) return
    this.animationId = requestAnimationFrame(this.animate)
    this.controls.update()
    this.stepFrustumAnimation()
    this.modelManager.update()
    this.composer.render()
  }

  public dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.animationId !== null) cancelAnimationFrame(this.animationId)

    this.interactionManager.dispose()
    this.controls.dispose()
    this.modelManager.dispose()
    this.room.dispose()
    this.lights.dispose()
    this.wbmpPass.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
