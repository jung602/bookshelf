import * as THREE from 'three'
import { TILE_SIZE, cellAt } from '../scenes/Room'

export interface FloorBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/**
 * 한 줄로 이어진 벽 (같은 방향을 보는 1m 벽 조각들을 합친 것).
 * 벽 가구는 이 단위로 붙기 때문에 1m보다 넓은 가구도 긴 벽에는 붙을 수 있다.
 */
export interface WallRun {
  /** 벽면이 방 안쪽을 보는 방향 */
  normal: THREE.Vector3
  rotationY: number
  /** 벽을 따라가는 축 */
  axis: 'x' | 'z'
  /** 벽면의 고정 좌표 (axis가 'x'면 z, 'z'면 x) */
  plane: number
  /** axis 방향 범위 */
  min: number
  max: number
  height: number
  meshes: THREE.Mesh[]
}

const EPS = 1e-3

/** 방이 다시 만들어질 때마다 바닥 칸·벽 정보를 정리해 두는 색인 */
export class SceneIndex {
  private floorMeshes: THREE.Mesh[] = []
  private wallMeshes: THREE.Mesh[] = []
  private floorCells = new Set<string>()
  private floorBounds: FloorBounds | null = null
  private wallRuns: WallRun[] = []
  private runByMesh = new Map<THREE.Mesh, WallRun>()

  constructor(private scene: THREE.Scene) {
    this.rebuild()
  }

  public rebuild(): void {
    this.floorMeshes = []
    this.wallMeshes = []
    this.floorCells.clear()
    this.scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return
      if (child.userData.isFloor) {
        this.floorMeshes.push(child)
        const { row, col } = child.userData.gridPosition ?? cellAt(child.position.x, child.position.z)
        this.floorCells.add(`${row},${col}`)
      }
      if (child.userData.isWall) this.wallMeshes.push(child)
    })
    this.floorBounds = this.computeFloorBounds()
    this.buildWallRuns()
  }

  public getFloorMeshes(): THREE.Mesh[] {
    return this.floorMeshes
  }

  public getWallMeshes(): THREE.Mesh[] {
    return this.wallMeshes
  }

  public getFloorBounds(): FloorBounds | null {
    return this.floorBounds
  }

  public getWallRuns(): WallRun[] {
    return this.wallRuns
  }

  public getWallRun(mesh: THREE.Object3D): WallRun | undefined {
    return this.runByMesh.get(mesh as THREE.Mesh)
  }

  public isFloorAt(x: number, z: number): boolean {
    const { row, col } = cellAt(x, z)
    return this.floorCells.has(`${row},${col}`)
  }

  /** 사각형 전체가 바닥 칸 위에 있는지 (L자·T자 바닥의 빈 칸 위로 걸치면 false) */
  public isRectOnFloor(minX: number, maxX: number, minZ: number, maxZ: number): boolean {
    const from = cellAt(minX + EPS, minZ + EPS)
    const to = cellAt(maxX - EPS, maxZ - EPS)
    for (let row = from.row; row <= to.row; row++) {
      for (let col = from.col; col <= to.col; col++) {
        if (!this.floorCells.has(`${row},${col}`)) return false
      }
    }
    return true
  }

  private computeFloorBounds(): FloorBounds | null {
    if (this.floorMeshes.length === 0) return null
    const half = TILE_SIZE / 2
    const xs = this.floorMeshes.map((m) => m.position.x)
    const zs = this.floorMeshes.map((m) => m.position.z)
    return {
      minX: Math.min(...xs) - half,
      maxX: Math.max(...xs) + half,
      minZ: Math.min(...zs) - half,
      maxZ: Math.max(...zs) + half,
    }
  }

  /** 같은 방향·같은 평면에 있고 끝이 맞닿은 벽 조각을 하나로 묶는다 */
  private buildWallRuns(): void {
    this.wallRuns = []
    this.runByMesh.clear()

    const groups = new Map<string, THREE.Mesh[]>()
    for (const mesh of this.wallMeshes) {
      const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), mesh.rotation.y)
      const axis = Math.abs(normal.z) > 0.5 ? 'x' : 'z'
      const plane = axis === 'x' ? mesh.position.z : mesh.position.x
      const key = `${Math.round(normal.x)},${Math.round(normal.z)}|${plane.toFixed(3)}`
      const list = groups.get(key) ?? []
      list.push(mesh)
      groups.set(key, list)
    }

    for (const meshes of groups.values()) {
      const first = meshes[0]
      const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), first.rotation.y).round()
      const axis: 'x' | 'z' = Math.abs(normal.z) > 0.5 ? 'x' : 'z'
      const along = (m: THREE.Mesh) => (axis === 'x' ? m.position.x : m.position.z)
      meshes.sort((a, b) => along(a) - along(b))

      let run: WallRun | null = null
      for (const mesh of meshes) {
        const half = mesh.scale.x / 2
        const start = along(mesh) - half
        const end = along(mesh) + half
        if (run && start <= run.max + EPS) {
          run.max = Math.max(run.max, end)
          run.meshes.push(mesh)
        } else {
          run = {
            normal,
            rotationY: first.rotation.y,
            axis,
            plane: axis === 'x' ? mesh.position.z : mesh.position.x,
            min: start,
            max: end,
            height: mesh.scale.y,
            meshes: [mesh],
          }
          this.wallRuns.push(run)
        }
        this.runByMesh.set(mesh, run)
      }
    }
  }
}
