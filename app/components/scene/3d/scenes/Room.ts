import * as THREE from 'three'

/** 5x5 바닥 격자. true인 칸에 바닥 타일이 깔린다. */
export type FloorGrid = boolean[][]

export const GRID_SIZE = 5
export const TILE_SIZE = 1
const GRID_OFFSET = ((GRID_SIZE - 1) * TILE_SIZE) / 2

/** 월드 좌표 (x, z)가 속한 격자 칸 */
export function cellAt(x: number, z: number): { row: number; col: number } {
  return {
    row: Math.floor((z + GRID_OFFSET) / TILE_SIZE + 0.5),
    col: Math.floor((x + GRID_OFFSET) / TILE_SIZE + 0.5),
  }
}

export interface RoomSurfaceOptions {
  grid: FloorGrid
  wallHeight: number
  floorColor: string
  wallColor: string
  floorTexture?: string
  floorRepeat: number
  wallTexture?: string
  wallRepeat: number
}

/** 중앙 칸만 활성화된 기본 격자 */
export function createDefaultGrid(): FloorGrid {
  const grid = Array.from({ length: GRID_SIZE }, () => Array<boolean>(GRID_SIZE).fill(false))
  const center = Math.floor(GRID_SIZE / 2)
  grid[center][center] = true
  return grid
}

export function cloneGrid(grid: FloorGrid): FloorGrid {
  return grid.map((row) => [...row])
}

/**
 * 텍스처 캐시.
 * 같은 이미지는 한 번만 내려받고, 반복(repeat) 값이 다르면 이미지를 공유하는 clone을 만든다.
 */
class TextureCache {
  private loader = new THREE.TextureLoader()
  private sources = new Map<string, Promise<THREE.Texture>>()
  private variants = new Map<string, { url: string; texture: Promise<THREE.Texture> }>()

  static key(url: string, repeatX: number, repeatY: number): string {
    return `${url}|${repeatX}|${repeatY}`
  }

  get(url: string, repeatX: number, repeatY: number): Promise<THREE.Texture> {
    const key = TextureCache.key(url, repeatX, repeatY)
    let variant = this.variants.get(key)
    if (!variant) {
      const texture = this.loadSource(url).then((source) => {
        const texture = source.clone()
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping
        texture.minFilter = THREE.NearestFilter
        texture.magFilter = THREE.NearestFilter
        texture.generateMipmaps = false
        texture.repeat.set(repeatX, repeatY)
        texture.needsUpdate = true
        return texture
      })
      texture.catch(() => this.variants.delete(key))
      variant = { url, texture }
      this.variants.set(key, variant)
    }
    return variant.texture
  }

  /** 현재 쓰이는 키를 제외한 텍스처를 GPU에서 해제한다. */
  prune(keep: Set<string>): void {
    for (const [key, { texture }] of this.variants) {
      if (keep.has(key)) continue
      this.variants.delete(key)
      texture.then((t) => t.dispose()).catch(() => {})
    }
    const usedUrls = new Set([...this.variants.values()].map((v) => v.url))
    for (const [url, promise] of this.sources) {
      if (usedUrls.has(url)) continue
      this.sources.delete(url)
      promise.then((t) => t.dispose()).catch(() => {})
    }
  }

  dispose(): void {
    this.prune(new Set())
  }

  private loadSource(url: string): Promise<THREE.Texture> {
    let source = this.sources.get(url)
    if (!source) {
      source = this.loader.loadAsync(url)
      // 실패한 로드는 캐시에 남기지 않는다 (다음 재생성 때 다시 시도)
      source.catch(() => this.sources.delete(url))
      this.sources.set(url, source)
    }
    return source
  }
}

/**
 * 격자 기반 바닥 타일과 외곽 벽을 만들고 교체하는 클래스.
 * 모든 타일/벽이 하나의 지오메트리와 표면별 머티리얼 하나를 공유한다.
 */
export class Room {
  readonly floorGroup = new THREE.Group()
  readonly wallGroup = new THREE.Group()

  private readonly geometry = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE)
  private floorMaterial: THREE.MeshStandardMaterial | null = null
  private wallMaterial: THREE.MeshStandardMaterial | null = null
  private textures = new TextureCache()

  constructor(private scene: THREE.Scene) {
    this.floorGroup.name = 'Floor'
    this.wallGroup.name = 'Walls'
    scene.add(this.floorGroup, this.wallGroup)
  }

  /** 바닥과 벽을 현재 옵션으로 다시 만든다. */
  build(options: RoomSurfaceOptions, parts: { floor?: boolean; walls?: boolean } = { floor: true, walls: true }): void {
    if (parts.floor) this.buildFloor(options)
    if (parts.walls) this.buildWalls(options)

    // 레이캐스트가 바로 동작하도록 행렬을 즉시 갱신 (렌더 루프를 기다리지 않음)
    this.floorGroup.updateMatrixWorld(true)
    this.wallGroup.updateMatrixWorld(true)

    const keep = new Set<string>()
    const floorKey = this.floorTextureKey(options)
    const wallKey = this.wallTextureKey(options)
    if (floorKey) keep.add(floorKey)
    if (wallKey) keep.add(wallKey)
    this.textures.prune(keep)
  }

  dispose(): void {
    this.clear(this.floorGroup)
    this.clear(this.wallGroup)
    this.floorMaterial?.dispose()
    this.wallMaterial?.dispose()
    this.geometry.dispose()
    this.textures.dispose()
    this.scene.remove(this.floorGroup, this.wallGroup)
  }

  private buildFloor(options: RoomSurfaceOptions): void {
    this.clear(this.floorGroup)
    this.floorMaterial?.dispose()
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(options.floorColor),
      roughness: 1.0,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
    this.floorMaterial = material

    forEachActiveCell(options.grid, (row, col, x, z) => {
      const tile = new THREE.Mesh(this.geometry, material)
      tile.position.set(x, 0, z)
      tile.rotation.set(-Math.PI / 2, 0, 0)
      tile.receiveShadow = true
      tile.userData.isFloor = true
      tile.userData.gridPosition = { row, col }
      this.floorGroup.add(tile)
    })

    if (options.floorTexture) {
      this.applyTexture(material, options.floorTexture, options.floorRepeat, options.floorRepeat)
    }
  }

  private buildWalls(options: RoomSurfaceOptions): void {
    this.clear(this.wallGroup)
    this.wallMaterial?.dispose()
    const { grid, wallHeight } = options
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(options.wallColor),
      roughness: 0.8,
      metalness: 0.1,
      side: THREE.FrontSide,
    })
    this.wallMaterial = material

    const addWall = (x: number, z: number, rotationY: number) => {
      const wall = new THREE.Mesh(this.geometry, material)
      wall.position.set(x, wallHeight / 2, z)
      wall.scale.set(TILE_SIZE, wallHeight, 1)
      wall.rotation.set(0, rotationY, 0)
      wall.receiveShadow = true
      wall.userData.isWall = true
      this.wallGroup.add(wall)
    }

    const isActive = (row: number, col: number) => grid[row]?.[col] === true
    const half = TILE_SIZE / 2

    // 활성 칸의 네 변 중 이웃이 비어 있는 쪽에만 벽을 세운다 (안쪽을 바라보도록 회전)
    forEachActiveCell(grid, (row, col, x, z) => {
      if (!isActive(row - 1, col)) addWall(x, z - half, 0) // 북
      if (!isActive(row + 1, col)) addWall(x, z + half, Math.PI) // 남
      if (!isActive(row, col - 1)) addWall(x - half, z, Math.PI / 2) // 서
      if (!isActive(row, col + 1)) addWall(x + half, z, -Math.PI / 2) // 동
    })

    if (options.wallTexture) {
      this.applyTexture(material, options.wallTexture, options.wallRepeat, options.wallRepeat * wallHeight)
    }
  }

  private applyTexture(material: THREE.MeshStandardMaterial, url: string, repeatX: number, repeatY: number): void {
    this.textures
      .get(url, repeatX, repeatY)
      .then((texture) => {
        // 로드되는 사이 표면이 다시 만들어졌다면 무시
        if (material !== this.floorMaterial && material !== this.wallMaterial) return
        material.map = texture
        material.needsUpdate = true
      })
      .catch((error) => console.error('Failed to load room texture:', url, error))
  }

  private floorTextureKey(o: RoomSurfaceOptions): string | null {
    return o.floorTexture ? TextureCache.key(o.floorTexture, o.floorRepeat, o.floorRepeat) : null
  }

  private wallTextureKey(o: RoomSurfaceOptions): string | null {
    return o.wallTexture ? TextureCache.key(o.wallTexture, o.wallRepeat, o.wallRepeat * o.wallHeight) : null
  }

  private clear(group: THREE.Group): void {
    // 지오메트리는 공유하므로 여기서 해제하지 않는다
    group.clear()
  }
}

function forEachActiveCell(grid: FloorGrid, fn: (row: number, col: number, x: number, z: number) => void): void {
  const size = grid.length
  const offset = ((size - 1) * TILE_SIZE) / 2
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (grid[row][col]) fn(row, col, col * TILE_SIZE - offset, row * TILE_SIZE - offset)
    }
  }
}
