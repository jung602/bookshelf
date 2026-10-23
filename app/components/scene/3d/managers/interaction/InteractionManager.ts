import * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { ModelManager } from '../models/ModelManager'
import type { BaseModel } from '../../objects/BaseModel'
import type { MoveSession } from '../models/FloorModelManager'
import type { WallMoveSession } from '../models/WallModelManager'
import { getBottomOffset } from '../visualization/BoundingBoxUtils'
import { isWallModel } from '../../objects/modelTypes'
import { OVERLAY_LAYER, SCENE_LAYER } from '../../layers'

const DRAG_THRESHOLD_PX = 5
const UP = new THREE.Vector3(0, 1, 0)
const FLOOR_PLANE = new THREE.Plane(UP, 0)
const CLICK_DURATION_MS = 300

export interface GizmoState {
  visible: boolean
  selectedModelId: string | null
  screenPosition: { x: number; y: number } | null
}

type DragSession =
  | {
      kind: 'floor'
      model: BaseModel
      move: MoveSession
      /** 잡은 지점과 가구 중심의 수평 차이 */
      grab: THREE.Vector2
      moved: boolean
    }
  | { kind: 'wall'; model: BaseModel; move: WallMoveSession; moved: boolean }

/**
 * 캔버스 포인터 입력(마우스/터치 공통)을 받아 가구 선택, 드래그 이동, 회전을 처리한다.
 */
export class InteractionManager {
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2() // NDC
  private drag: DragSession | null = null
  private pressStart: { x: number; y: number; time: number } | null = null
  private activePointerId: number | null = null
  private hoverScheduled = false
  private gizmoState: GizmoState = { visible: false, selectedModelId: null, screenPosition: null }
  private readonly dragThreshold = DRAG_THRESHOLD_PX * (window.devicePixelRatio || 1)

  constructor(
    private camera: THREE.Camera,
    private renderer: THREE.WebGLRenderer,
    private modelManager: ModelManager,
    private controls: OrbitControls,
    private onGizmoStateChange?: (state: GizmoState) => void,
    /** 드래그 중인 가구를 별도 레이어로 그리기 시작/끝낼 때 (후처리 패스에 알림) */
    private onOverlayChange?: (active: boolean) => void,
    /** 회전할 자리가 없을 때 등 사용자에게 알릴 메시지 */
    private onBlocked?: (message: string) => void,
  ) {
    // 드래그 중인 가구(OVERLAY_LAYER)도 레이캐스트 대상에 포함
    this.raycaster.layers.enableAll()
    const canvas = renderer.domElement
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerCancel)
    canvas.addEventListener('contextmenu', this.preventDefault)
  }

  public dispose(): void {
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointermove', this.onPointerMove)
    canvas.removeEventListener('pointerup', this.onPointerUp)
    canvas.removeEventListener('pointercancel', this.onPointerCancel)
    canvas.removeEventListener('contextmenu', this.preventDefault)
  }

  // ---------------------------------------------------------------------------
  // 포인터 이벤트
  // ---------------------------------------------------------------------------

  private preventDefault = (event: Event) => event.preventDefault()

  private onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary) return
    event.preventDefault()
    this.activePointerId = event.pointerId
    this.updatePointer(event)
    this.pressStart = { x: event.clientX, y: event.clientY, time: performance.now() }

    const model = this.pickModel()
    if (model) {
      this.beginDrag(model, event)
    } else {
      this.hideGizmo()
    }
  }

  private onPointerMove = (event: PointerEvent) => {
    if (!event.isPrimary) return
    this.updatePointer(event)

    if (this.drag && event.pointerId === this.activePointerId) {
      if (!this.drag.moved && this.distanceFromPress(event) > this.dragThreshold) {
        this.drag.moved = true
        this.hideGizmo()
      }
      this.updateDrag()
    } else if (event.pointerType === 'mouse') {
      this.scheduleHoverUpdate()
    }
  }

  private onPointerUp = (event: PointerEvent) => {
    if (!event.isPrimary || event.pointerId !== this.activePointerId) return
    event.preventDefault()
    this.updatePointer(event)

    const press = this.pressStart
    const isClick =
      press !== null &&
      performance.now() - press.time < CLICK_DURATION_MS &&
      this.distanceFromPress(event) < this.dragThreshold &&
      !this.drag?.moved

    if (isClick) {
      const model = this.drag?.model ?? this.pickModel()
      if (model) this.showGizmoAtModelTop(model)
      else this.hideGizmo()
    }

    this.endDrag()
  }

  private onPointerCancel = () => {
    this.endDrag()
  }

  private updatePointer(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  }

  private distanceFromPress(event: PointerEvent): number {
    if (!this.pressStart) return 0
    return Math.hypot(event.clientX - this.pressStart.x, event.clientY - this.pressStart.y)
  }

  /** 포인터 아래 가장 가까운 가구 */
  private pickModel(): BaseModel | null {
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects(this.modelManager.collectModelMeshes(), false)[0]
    return hit ? (this.modelManager.getModel(hit.object.userData.modelId) ?? null) : null
  }

  private scheduleHoverUpdate(): void {
    if (this.hoverScheduled) return
    this.hoverScheduled = true
    requestAnimationFrame(() => {
      this.hoverScheduled = false
      this.renderer.domElement.style.cursor = this.pickModel() ? 'pointer' : 'default'
    })
  }

  // ---------------------------------------------------------------------------
  // 드래그
  // ---------------------------------------------------------------------------

  private beginDrag(model: BaseModel, event: PointerEvent): void {
    this.raycaster.setFromCamera(this.pointer, this.camera)

    if (isWallModel(model)) {
      const hit = this.raycaster.intersectObjects(this.modelManager.getWallMeshes(), false)[0]
      this.drag = { kind: 'wall', model, move: this.modelManager.getWallManager().beginMove(model, hit), moved: false }
    } else {
      const move = this.modelManager.getFloorManager().beginMove(model)
      const p = model.getPosition()
      // 잡은 지점: 가구 표면에서 포인터가 닿은 곳 (없으면 가구 바닥 높이의 수평면)
      const onModel = this.raycaster.intersectObjects(this.modelManager.collectModelMeshes((m) => m === model), false)[0]
      const point =
        onModel?.point ??
        this.raycaster.ray.intersectPlane(new THREE.Plane(UP, -(p.y + getBottomOffset(model))), new THREE.Vector3())
      const grab = point ? new THREE.Vector2(p.x - point.x, p.z - point.z) : new THREE.Vector2()
      this.drag = { kind: 'floor', model, move, grab, moved: false }
    }

    this.setAlwaysOnTop(this.draggedModels(), true)
    this.renderer.domElement.style.cursor = 'grabbing'
    this.renderer.domElement.setPointerCapture?.(event.pointerId)
    this.controls.enabled = false
  }

  /** 끄는 중인 가구와 그 위에 실려 함께 움직이는 가구들 */
  private draggedModels(): BaseModel[] {
    if (!this.drag) return []
    return this.drag.kind === 'floor' ? [this.drag.model, ...this.drag.move.cargo.map((c) => c.model)] : [this.drag.model]
  }

  private updateDrag(): void {
    const drag = this.drag
    if (!drag?.moved) return
    this.raycaster.setFromCamera(this.pointer, this.camera)

    if (drag.kind === 'wall') {
      // 포인터가 가리키는 벽에 붙어서 따라온다
      const hit = this.raycaster.intersectObjects(this.modelManager.getWallMeshes(), false)[0]
      if (hit) this.modelManager.getWallManager().previewMove(drag.move, hit)
      return
    }

    // 바닥 가구: 포인터가 가리키는 표면(바닥 또는 다른 가구 윗면)으로 따라와 그 위에 얹힌다
    const exclude = drag.move.exclude
    const surfaces = [
      ...this.modelManager.getFloorManager().getFloorMeshes(),
      ...this.modelManager.collectModelMeshes((m) => !exclude.has(m.getId()) && !isWallModel(m)),
    ]
    const point =
      this.raycaster.intersectObjects(surfaces, false)[0]?.point ??
      this.raycaster.ray.intersectPlane(FLOOR_PLANE, new THREE.Vector3())
    if (point) this.modelManager.getFloorManager().previewMove(drag.move, point.x + drag.grab.x, point.z + drag.grab.y)
  }

  private endDrag(): void {
    const drag = this.drag
    const dragged = this.draggedModels()
    this.drag = null
    this.pressStart = null
    this.activePointerId = null
    this.controls.enabled = true
    this.renderer.domElement.style.cursor = 'default'
    if (!drag) return

    this.setAlwaysOnTop(dragged, false)

    if (drag.kind === 'wall') {
      const wall = this.modelManager.getWallManager()
      if (drag.moved) wall.commitMove(drag.move)
      else wall.cancelMove(drag.move)
    } else {
      const floor = this.modelManager.getFloorManager()
      if (drag.moved) floor.commitMove(drag.move)
      else floor.cancelMove(drag.move)
    }
    dragged.forEach((m) => this.modelManager.updateModelBoundingBox(m.getId()))
  }

  /**
   * 드래그 중인 가구(와 짐)를 다른 물체에 가려지지 않게 맨 위에 그린다.
   * OVERLAY 레이어로 옮기면 후처리 패스가 따로 렌더링해서 합성한다.
   */
  private setAlwaysOnTop(models: BaseModel[], enabled: boolean): void {
    const layer = enabled ? OVERLAY_LAYER : SCENE_LAYER
    for (const model of models) model.getModel()?.traverse((child) => child.layers.set(layer))
    this.onOverlayChange?.(enabled)
  }

  // ---------------------------------------------------------------------------
  // 회전
  // ---------------------------------------------------------------------------

  /**
   * 90도 회전. 바닥 가구는 위에 올려진 물건과 함께 돌고, 회전한 모양으로 자리가 없으면 근처로 옮기거나 그대로 둔다.
   * 벽 가구는 방을 따라 다음 벽으로 옮겨 간다.
   */
  public rotateModel(modelId: string, direction: 'left' | 'right'): void {
    const model = this.modelManager.getModel(modelId)
    if (!model) return
    const dir = direction === 'left' ? -1 : 1

    const rotated = isWallModel(model)
      ? this.modelManager.getWallManager().moveToNextWall(model, dir)
      : this.modelManager.getFloorManager().rotate(model, dir)
    if (!rotated) this.onBlocked?.('돌리거나 옮길 자리가 없습니다. 주변 가구를 치우고 다시 시도해주세요.')

    this.showGizmoAtModelTop(model)
    this.modelManager.updateAllBoundingBoxes()
  }

  // ---------------------------------------------------------------------------
  // 기즈모 (선택 표시)
  // ---------------------------------------------------------------------------

  /** 선택을 해제한다. modelId를 주면 그 가구가 선택된 경우에만 해제한다. */
  public clearSelection(modelId?: string): void {
    if (modelId && this.gizmoState.selectedModelId !== modelId) return
    this.hideGizmo()
  }

  private showGizmoAtModelTop(model: BaseModel): void {
    const object = model.getModel()
    if (!object) return

    object.updateMatrixWorld(true)
    this.camera.updateMatrixWorld(true)

    const box = new THREE.Box3().setFromObject(object)
    const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).project(this.camera)
    const rect = this.renderer.domElement.getBoundingClientRect()

    this.setGizmoState({
      visible: true,
      selectedModelId: model.getId(),
      screenPosition: {
        x: ((top.x + 1) / 2) * rect.width + rect.left,
        y: ((-top.y + 1) / 2) * rect.height + rect.top,
      },
    })
  }

  private hideGizmo(): void {
    if (!this.gizmoState.visible) return
    this.setGizmoState({ visible: false, selectedModelId: null, screenPosition: null })
  }

  private setGizmoState(state: GizmoState): void {
    this.gizmoState = state
    this.onGizmoStateChange?.({ ...state })
  }
}
