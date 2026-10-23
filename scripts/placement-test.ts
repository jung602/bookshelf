/*
 * 배치 엔진 테스트 (Node, 렌더러 없음):  npm run test:placement
 * 상자/원기둥 가짜 가구로 바닥 채우기, L자 바닥, 쌓기(함께 이동·회전·낙하), 러그, 벽 가구,
 * 바닥·벽 변경 후 재배치를 확인한다. 기대값과 다르면 종료 코드 1.
 */
import * as THREE from 'three'
import { BaseModel } from '../app/components/scene/3d/objects/BaseModel'
import { Room, createDefaultGrid, type FloorGrid } from '../app/components/scene/3d/scenes/Room'
import { ModelManager } from '../app/components/scene/3d/managers/models/ModelManager'
import { calculateBoundingBox } from '../app/components/scene/3d/managers/visualization/BoundingBoxUtils'

class TestBox extends BaseModel {
  constructor(private type: string, private size: [number, number, number], private round = false) { super('') }
  getType() { return this.type }
  update() {}
  protected async createObject() {
    const g = new THREE.Group()
    const geo = this.round ? new THREE.CylinderGeometry(this.size[0] / 2, this.size[0] / 2, this.size[1], 24) : new THREE.BoxGeometry(...this.size)
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial())
    m.position.y = this.size[1] / 2 // 원점 = 바닥면 중앙 (실제 GLB와 비슷하게)
    g.add(m)
    return g
  }
  protected setupModel() { if (this.round) this.setupCylinderBoundingBox() }
}

function grid(cells: [number, number][]): FloorGrid {
  const g = createDefaultGrid().map((r) => r.map(() => false))
  for (const [r, c] of cells) g[r][c] = true
  return g
}
const SQUARE3: [number, number][] = [[1,1],[1,2],[1,3],[2,1],[2,2],[2,3],[3,1],[3,2],[3,3]]
const LSHAPE: [number, number][] = [[1,1],[2,1],[3,1],[3,2],[3,3]]
const STRIP: [number, number][] = [[2,1],[2,2],[2,3]]

function setup(cells: [number, number][]) {
  const scene = new THREE.Scene()
  const room = new Room(scene)
  room.build({ grid: grid(cells), wallHeight: 3, floorColor: '#fff', wallColor: '#fff', floorRepeat: 1, wallRepeat: 1 })
  const mm = new ModelManager(scene)
  mm.rebuildIndex()
  return { scene, mm, cellSet: new Set(cells.map(([r, c]) => `${r},${c}`)) }
}

function moveTo(mm: ModelManager, model: BaseModel, x: number, z: number) {
  const fm = mm.getFloorManager()
  const session = fm.beginMove(model)
  fm.previewMove(session, x, z)
  fm.commitMove(session)
}

function onFloor(box: THREE.Box3, cellSet: Set<string>) {
  // 격자 칸 중심 = (col-2, row-2), 칸 크기 1
  const eps = 0.005
  for (let x = box.min.x + eps; x <= box.max.x - eps + 1e-9; x += Math.max(0.05, (box.max.x - box.min.x - 2 * eps) / 20)) {
    for (let z = box.min.z + eps; z <= box.max.z - eps + 1e-9; z += Math.max(0.05, (box.max.z - box.min.z - 2 * eps) / 20)) {
      if (!cellSet.has(`${Math.floor(z + 2.5)},${Math.floor(x + 2.5)}`)) return false
    }
  }
  return true
}

function overlaps(mm: ModelManager) {
  const ms = mm.getAllModels().filter((m) => m.getType() !== 'rug' && m.getType() !== 'wall')
  let n = 0
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = calculateBoundingBox(ms[i])!, b = calculateBoundingBox(ms[j])!
    const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x)
    const oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z)
    const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y)
    if (ox > 0.01 && oz > 0.01 && oy > 0.01) n++
  }
  return n
}

const results: Record<string, unknown> = {}
const log = (k: string, v: unknown) => { results[k] = v; console.log(k.padEnd(34), JSON.stringify(v)) }

async function main() {
  // A. 바닥 채우기: 다른 가구를 받치지도, 올라가지도 않는 0.6m 상자 14개
  {
    const { mm, cellSet } = setup(SQUARE3)
    let placed = 0
    const t0 = performance.now()
    const times: number[] = []
    for (let i = 0; i < 14; i++) {
      const t = performance.now()
      try { await mm.addModel(new TestBox('guitar', [0.6, 0.5, 0.6])); placed++ } catch { /* full */ }
      times.push(performance.now() - t)
    }
    log('A.packing placed/14', placed)
    log('A.packing total ms', Math.round(performance.now() - t0))
    log('A.packing slowest add ms', Math.round(Math.max(...times)))
    log('A.packing overlaps', overlaps(mm))
    log('A.packing off-floor', mm.getAllModels().filter((m) => !onFloor(calculateBoundingBox(m)!, cellSet)).length)
  }
  // A2. 원형 테이블 사이 간격: 지름 1m 원형 4개를 2x2 바닥에
  {
    const { mm } = setup([[1,1],[1,2],[2,1],[2,2]])
    let placed = 0
    for (let i = 0; i < 4; i++) { try { await mm.addModel(new TestBox('roundtable', [0.95, 0.7, 0.95], true)); placed++ } catch {} }
    log('A2.round tables placed/4', placed)
  }
  // B. L자 바닥: 1.6m 소파가 빈 칸 위로 걸치지 않는지
  {
    const { mm, cellSet } = setup(LSHAPE)
    const sofa = new TestBox('sofa', [1.6, 0.8, 0.7])
    let ok = true
    try { await mm.addModel(sofa) } catch { ok = false }
    log('B.L-shape sofa placed', ok)
    log('B.L-shape sofa on floor', ok ? onFloor(calculateBoundingBox(sofa)!, cellSet) : null)
    if (ok) { moveTo(mm, sofa, 0.5, -0.5); log('B.drag into gap -> on floor', onFloor(calculateBoundingBox(sofa)!, cellSet)) }
  }
  // C. 책상 위 책: 옮기면 같이 가고, 책상을 지우면 바닥으로
  {
    const { mm } = setup(SQUARE3)
    const desk = new TestBox('desk', [1.2, 0.75, 0.6])
    await mm.addModel(desk)
    const book = new TestBox('book', [0.3, 0.05, 0.22])
    await mm.addModel(book)
    moveTo(mm, book, desk.getPosition().x + 0.3, desk.getPosition().z)
    log('C.book on desk y', +book.getPosition().y.toFixed(3))
    const offset = book.getPosition().x - desk.getPosition().x
    moveTo(mm, desk, desk.getPosition().x, desk.getPosition().z + 0.8)
    log('C.after desk move: book y', +book.getPosition().y.toFixed(3))
    log('C.after desk move: book follows', Math.abs(book.getPosition().z - desk.getPosition().z) < 0.05 && Math.abs(book.getPosition().x - desk.getPosition().x - offset) < 0.05)
    log('C.overlaps after move', overlaps(mm))
    mm.removeModel(desk.getId())
    log('C.after desk delete: book y', +book.getPosition().y.toFixed(3))
  }
  // D. 회전: 책상 끝의 책이 같이 돈다
  {
    const { mm } = setup(SQUARE3)
    const desk = new TestBox('desk', [1.2, 0.75, 0.6])
    await mm.addModel(desk)
    const book = new TestBox('book', [0.3, 0.05, 0.22])
    await mm.addModel(book)
    moveTo(mm, book, desk.getPosition().x + 0.4, desk.getPosition().z)
    mm.getFloorManager().rotate(desk, 1)
    const d = desk.getPosition(), b = book.getPosition()
    log('D.rotate: book still on desk', b.y > 0.7 && Math.abs(b.x - d.x) < 0.05 && Math.abs(Math.abs(b.z - d.z) - 0.4) < 0.05)
  }
  // E. 벽 가구: 1.4m 너비 액자를 3칸 이어진 벽에
  {
    const { mm } = setup(STRIP)
    let ok = true
    try { await mm.addModel(new TestBox('wall', [1.4, 0.6, 0.05])) } catch (e) { ok = false; log('E.error', String((e as Error).message)) }
    log('E.wide wall item placed', ok)
    let n = 0
    for (let i = 0; i < 6; i++) { try { await mm.addModel(new TestBox('wall', [0.6, 0.5, 0.05])); n++ } catch {} }
    log('E.small wall items placed/6', n)
    const ws = mm.getAllModels().filter((m) => m.getType() === 'wall')
    let wo = 0
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
      const a = calculateBoundingBox(ws[i])!, b = calculateBoundingBox(ws[j])!
      if (Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > 0.01 && Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y) > 0.01 && Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > -0.02) wo++
    }
    log('E.wall item overlaps', wo)
  }

  // A3. 꽉 찰 때까지: 0.6m 상자 30개 시도 (이론상 25개), 마지막 실패 탐색 시간
  {
    const { mm } = setup(SQUARE3)
    let placed = 0
    let failMs = 0
    for (let i = 0; i < 30; i++) {
      const t = performance.now()
      try { await mm.addModel(new TestBox('guitar', [0.6, 0.5, 0.6])); placed++ } catch { failMs = Math.max(failMs, performance.now() - t) }
    }
    log('A3.capacity placed/30 (max 25)', placed)
    log('A3.full-floor search ms', Math.round(failMs))
    log('A3.overlaps', overlaps(mm))
  }
  // I. 러그: 위 가구는 러그 위에 앉고, 러그를 지우면 바닥으로
  {
    const { mm } = setup(SQUARE3)
    const rug = new TestBox('rug', [2, 0.02, 1.5])
    await mm.addModel(rug)
    const chair = new TestBox('chair', [0.5, 0.9, 0.5])
    await mm.addModel(chair)
    const box = calculateBoundingBox(chair)!
    log('I.chair on rug bottom y', +box.min.y.toFixed(3))
    mm.removeModel(rug.getId())
    log('I.after rug delete chair bottom y', +calculateBoundingBox(chair)!.min.y.toFixed(3))
  }
  // K. 다른 가구가 있는 자리에 놓으면 근처 빈자리로
  {
    const { mm } = setup(SQUARE3)
    const a = new TestBox('guitar', [0.8, 0.5, 0.8]); await mm.addModel(a)
    const b = new TestBox('guitar', [0.8, 0.5, 0.8]); await mm.addModel(b)
    moveTo(mm, b, a.getPosition().x + 0.1, a.getPosition().z)
    const d = Math.hypot(b.getPosition().x - a.getPosition().x, b.getPosition().z - a.getPosition().z)
    log('K.dropped on another -> overlaps', overlaps(mm))
    log('K.pushed distance (>=0.8)', +d.toFixed(2))
  }
  // L. 바닥을 줄여도 책상 위 책은 책상과 함께
  {
    const { scene, mm } = setup(SQUARE3)
    const desk = new TestBox('desk', [1.2, 0.75, 0.6]); await mm.addModel(desk)
    const book = new TestBox('book', [0.3, 0.05, 0.22]); await mm.addModel(book)
    moveTo(mm, book, desk.getPosition().x, desk.getPosition().z)
    moveTo(mm, desk, 0.85, -0.9) // 오른쪽 위 구석으로
    const room = new Room(scene)
    room.build({ grid: grid([[2,1],[2,2],[3,1],[3,2],[1,1],[1,2]]), wallHeight: 3, floorColor: '#fff', wallColor: '#fff', floorRepeat: 1, wallRepeat: 1 })
    // 기존 방 메시 제거 후 새 방만 남김
    scene.children.filter((c) => c.name === 'Floor' || c.name === 'Walls').slice(0, 2).forEach((c) => scene.remove(c))
    mm.rebuildIndex()
    const removed = mm.repositionModelsAfterFloorChange()
    const fp = calculateBoundingBox(desk)!
    log('L.desk removed', removed.includes(desk.getId()))
    log('L.desk now on remaining floor', fp.max.x <= 0.5 + 0.01)
    log('L.book still on desk', book.getPosition().y > 0.7 && Math.abs(book.getPosition().x - desk.getPosition().x) < 0.65)
  }
  // M. 벽이 사라지면 벽 가구는 다른 벽으로
  {
    const { scene, mm } = setup(SQUARE3)
    const art = new TestBox('wall', [0.8, 0.6, 0.05]); await mm.addModel(art)
    const before = art.getPosition()
    const room = new Room(scene)
    room.build({ grid: grid([[2,2],[2,3],[3,2],[3,3]]), wallHeight: 3, floorColor: '#fff', wallColor: '#fff', floorRepeat: 1, wallRepeat: 1 })
    scene.children.filter((c) => c.name === 'Floor' || c.name === 'Walls').slice(0, 2).forEach((c) => scene.remove(c))
    mm.rebuildIndex()
    const removed = mm.repositionWallModelsAfterWallChange()
    const after = art.getPosition()
    log('M.wall item kept', !removed.includes(art.getId()))
    log('M.wall item moved', Math.hypot(after.x - before.x, after.z - before.z) > 0.1)
  }
  // F. 바닥 축소 후 정리 속도
  {
    const { scene, mm } = setup(SQUARE3)
    for (let i = 0; i < 8; i++) { try { await mm.addModel(new TestBox('chair', [0.5, 0.9, 0.5])) } catch {} }
    const room = new Room(scene)
    void room
    const t = performance.now()
    const removed = mm.repositionModelsAfterFloorChange()
    log('F.reposition ms', Math.round(performance.now() - t))
    log('F.reposition removed', removed.length)
  }
}
/** 기대값: 키 → 통과 조건 */
const EXPECT: Record<string, (v: unknown) => boolean> = {
  'A.packing placed/14': (v) => v === 14,
  'A.packing overlaps': (v) => v === 0,
  'A.packing off-floor': (v) => v === 0,
  'A.packing slowest add ms': (v) => (v as number) < 200,
  'A2.round tables placed/4': (v) => v === 4,
  'A3.capacity placed/30 (max 25)': (v) => v === 25,
  'A3.overlaps': (v) => v === 0,
  'B.L-shape sofa on floor': (v) => v === true,
  'B.drag into gap -> on floor': (v) => v === true,
  'C.book on desk y': (v) => Math.abs((v as number) - 0.75) < 0.01,
  'C.after desk move: book follows': (v) => v === true,
  'C.after desk delete: book y': (v) => Math.abs(v as number) < 0.01,
  'D.rotate: book still on desk': (v) => v === true,
  'E.wide wall item placed': (v) => v === true,
  'E.wall item overlaps': (v) => v === 0,
  'I.after rug delete chair bottom y': (v) => Math.abs(v as number) < 0.01,
  'K.dropped on another -> overlaps': (v) => v === 0,
  'L.book still on desk': (v) => v === true,
  'M.wall item kept': (v) => v === true,
}

main().then(() => {
  const failed = Object.entries(EXPECT).filter(([k, ok]) => !(k in results) || !ok(results[k]))
  console.log(failed.length ? `\nFAILED: ${failed.map(([k]) => k).join(', ')}` : '\nall placement checks passed')
  process.exit(failed.length ? 1 : 0)
})
