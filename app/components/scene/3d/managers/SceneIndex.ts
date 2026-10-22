import * as THREE from 'three'

/** 바닥/벽 메시 목록 캐시 (방이 다시 만들어질 때마다 rebuild) */
export class SceneIndex {
  private floorMeshes: THREE.Mesh[] = []
  private wallMeshes: THREE.Mesh[] = []
  private floorBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null

  constructor(private scene: THREE.Scene) {
    this.rebuild()
  }

  public rebuild(): void {
    this.floorMeshes = []
    this.wallMeshes = []
    this.scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return
      if (child.userData.isFloor) this.floorMeshes.push(child)
      if (child.userData.isWall) this.wallMeshes.push(child)
    })
    this.floorBounds = this.computeFloorBounds()
  }

  public getFloorMeshes(): THREE.Mesh[] {
    return this.floorMeshes
  }

  public getWallMeshes(): THREE.Mesh[] {
    return this.wallMeshes
  }

  public getFloorBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
    return this.floorBounds
  }

  private computeFloorBounds() {
    if (this.floorMeshes.length === 0) return null
    const box = new THREE.Box3()
    this.floorMeshes.forEach((mesh) => box.expandByObject(mesh))
    return { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z }
  }
}
