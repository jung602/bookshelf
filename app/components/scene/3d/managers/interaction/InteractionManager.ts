import * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { ModelManager } from '../models/ModelManager'
import type { BaseModel, ModelPosition, ModelRotation } from '../../objects/BaseModel'
import { isWallModel } from '../../objects/modelTypes'

const WALL_DRAG_Y_SCALE = 2.0 // 벽 가구 Y축 드래그 민감도
const DRAG_THRESHOLD_PX = 5
const CLICK_DURATION_MS = 300

export interface GizmoState {
  visible: boolean
  selectedModelId: string | null
  screenPosition: { x: number; y: number } | null
}

interface DragSession {
  model: BaseModel
  plane: THREE.Plane
  startPointer: { x: number; y: number } // client 좌표
  startTime: number
  startMouseY: number // NDC
  startModelY: number
  previousPosition: ModelPosition
  previousRotation: ModelRotation
  moved: boolean // 임계값 이상 움직였는지
}

interface RenderSnapshot {
  renderOrder: number
  onBeforeRender: THREE.Object3D['onBeforeRender']
  depthTest: boolean
  depthWrite: boolean
}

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
  private renderSnapshots = new Map<THREE.Mesh, RenderSnapshot>()
  private readonly dragThreshold = DRAG_THRESHOLD_PX * (window.devicePixelRatio || 1)

  constructor(
    private camera: THREE.Camera,
    private renderer: THREE.WebGLRenderer,
    private modelManager: ModelManager,
    private controls: OrbitControls,
    private onGizmoStateChange?: (state: GizmoState) => void,
  ) {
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
    const position = model.getPosition()
    const cameraDirection = new THREE.Vector3()
    this.camera.getWorldDirection(cameraDirection)

    this.drag = {
      model,
      // 화면과 평행하고 모델을 지나는 평면 위에서 2D처럼 끌어 옮긴다
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(cameraDirection, new THREE.Vector3(position.x, position.y, position.z)),
      startPointer: { x: event.clientX, y: event.clientY },
      startTime: performance.now(),
      startMouseY: this.pointer.y,
      startModelY: position.y,
      previousPosition: position,
      previousRotation: model.getRotation(),
      moved: false,
    }

    this.setModelAlwaysOnTop(model, true)
    this.renderer.domElement.style.cursor = 'grabbing'
    this.renderer.domElement.setPointerCapture?.(event.pointerId)
    this.controls.enabled = false
  }

  private updateDrag(): void {
    const drag = this.drag
    if (!drag) return

    this.raycaster.setFromCamera(this.pointer, this.camera)
    const point = new THREE.Vector3()
    if (!this.raycaster.ray.intersectPlane(drag.plane, point)) return

    drag.model.setPosition({
      x: point.x,
      y: isWallModel(drag.model) ? drag.startModelY + (this.pointer.y - drag.startMouseY) * WALL_DRAG_Y_SCALE : point.y,
      z: point.z,
    })
  }

  private endDrag(): void {
    const drag = this.drag
    this.drag = null
    this.pressStart = null
    this.activePointerId = null
    this.controls.enabled = true
    this.renderer.domElement.style.cursor = 'default'
    if (!drag) return

    this.setModelAlwaysOnTop(drag.model, false)

    if (!drag.moved) {
      // 클릭만 한 경우 원래 상태 유지
      drag.model.setPosition(drag.previousPosition)
      drag.model.setRotation(drag.previousRotation)
      return
    }

    if (isWallModel(drag.model)) {
      this.dropWallModel(drag)
    } else {
      this.dropFloorModel(drag)
    }
    this.modelManager.updateModelBoundingBox(drag.model.getId())
  }

  private restore(drag: DragSession): void {
    drag.model.setPosition(drag.previousPosition)
    drag.model.setRotation(drag.previousRotation)
  }

  /** 벽 가구: 포인터가 가리키는 벽 → 가장 가까운 벽 → 원위치 순으로 시도 */
  private dropWallModel(drag: DragSession): void {
    const wallManager = this.modelManager.getWallManager()
    this.raycaster.setFromCamera(this.pointer, this.camera)
    if (wallManager.attachToVisibleWall(drag.model, this.raycaster, this.camera)) return

    const pos = drag.model.getPosition()
    if (!wallManager.attachToNearestWall(drag.model, pos.x, pos.z, pos.y)) this.restore(drag)
  }

  /** 바닥 가구: 포인터가 가리키는 바닥/가구 위 → 현재 위치 보정 → 근처 빈자리 → 원위치 */
  private dropFloorModel(drag: DragSession): void {
    const floorManager = this.modelManager.getFloorManager()
    const model = drag.model

    if (!this.attachFloorModelToVisibleSurface(model)) {
      const pos = model.getPosition()
      if (floorManager.canPlaceOnFloor(model, pos.x, pos.z)) {
        model.setPosition(floorManager.calculateAdjustedPosition(model, pos.x, pos.y, pos.z))
      } else {
        const near = floorManager.findNearestValidPositionNear(model, pos.x, pos.z)
        if (near) model.setPosition({ x: near.x, y: floorManager.restingY(model, near.x, near.z), z: near.z })
        else this.restore(drag) // 비정형 바닥의 빈 공간에 놓이는 것 방지
      }
    }

    // 옮긴 가구 위/아래에 있던 가구들의 지지 관계 재계산
    floorManager.recalculateOtherModelPositions(model.getId(), drag.previousPosition)
  }

  /** 화면 위치에서 보이는 표면(바닥 또는 지지 가능한 가구)에 바닥 가구를 내려놓는다. */
  private attachFloorModelToVisibleSurface(model: BaseModel): boolean {
    const floorManager = this.modelManager.getFloorManager()
    const meshes = [
      ...floorManager.getFloorMeshes(),
      ...this.modelManager.collectModelMeshes((other) => other !== model && !isWallModel(other)),
    ]
    if (meshes.length === 0) return false

    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects(meshes, false)[0]
    if (!hit) return false

    if (!hit.object.userData.isFloor) {
      const surface = this.modelManager.getModel(hit.object.userData.modelId)
      if (!surface || !floorManager.canModelSupportAnother(surface, model, hit.point.x, hit.point.z)) return false
    }
    model.setPosition(floorManager.calculateAdjustedPosition(model, hit.point.x, hit.point.y, hit.point.z))
    return true
  }

  /** 드래그 중인 가구를 다른 물체에 가려지지 않게 맨 위에 그린다. */
  private setModelAlwaysOnTop(model: BaseModel, enabled: boolean): void {
    const object = model.getModel()
    if (!object) return

    object.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      const material = mesh.material as THREE.Material

      if (enabled) {
        this.renderSnapshots.set(mesh, {
          renderOrder: mesh.renderOrder,
          onBeforeRender: mesh.onBeforeRender,
          depthTest: material.depthTest,
          depthWrite: material.depthWrite,
        })
        mesh.renderOrder = 999999
        mesh.onBeforeRender = (renderer) => renderer.clearDepth()
        material.depthTest = true
        material.depthWrite = true
      } else {
        const snapshot = this.renderSnapshots.get(mesh)
        if (!snapshot) return
        mesh.renderOrder = snapshot.renderOrder
        mesh.onBeforeRender = snapshot.onBeforeRender
        material.depthTest = snapshot.depthTest
        material.depthWrite = snapshot.depthWrite
        this.renderSnapshots.delete(mesh)
      }
    })
  }

  // ---------------------------------------------------------------------------
  // 회전
  // ---------------------------------------------------------------------------

  public rotateModel(modelId: string, direction: 'left' | 'right'): void {
    const model = this.modelManager.getModel(modelId)
    if (!model) return

    const previousPosition = model.getPosition()
    model.rotateY90(direction === 'left' ? -1 : 1)

    const floorManager = this.modelManager.getFloorManager()
    if (isWallModel(model)) {
      const pos = model.getPosition()
      this.modelManager.getWallManager().attachToNearestWall(model, pos.x, pos.z, pos.y)
    } else if (!this.resettleAfterRotation(model)) {
      // 회전한 모양으로는 놓을 공간이 없음
      this.modelManager.removeModel(modelId)
      this.hideGizmo()
      return
    }

    floorManager.recalculateOtherModelPositions(modelId, previousPosition)
    this.showGizmoAtModelTop(model)
    this.modelManager.updateModelBoundingBox(modelId)
  }

  /** 회전 후 현재 자리 → 근처 빈자리 → 바닥 전체 순으로 다시 앉힌다. */
  private resettleAfterRotation(model: BaseModel): boolean {
    const floorManager = this.modelManager.getFloorManager()
    const pos = model.getPosition()

    if (floorManager.canPlaceOnFloor(model, pos.x, pos.z)) {
      floorManager.placeOnFloor(model, pos.x, pos.z)
      return true
    }
    const near = floorManager.findNearestValidPositionNear(model, pos.x, pos.z)
    if (near) {
      model.setPosition({ x: near.x, y: floorManager.restingY(model, near.x, near.z), z: near.z })
      return true
    }
    const optimal = floorManager.findOptimalPlacement(model)
    if (optimal) {
      model.setPosition(optimal)
      return true
    }
    return false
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
