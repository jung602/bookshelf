import * as THREE from 'three'

/** 씬 전역 조명 */
export class Lights {
  private hemisphere = new THREE.HemisphereLight(0xf3f3f3, 0xcacaca, 2)
  private directional = new THREE.DirectionalLight(0xffffff, 1)
  private ambient = new THREE.AmbientLight(0xf0f0f0, 2)

  constructor(private scene: THREE.Scene) {
    const d = this.directional
    d.position.set(0, 3, 1)
    d.castShadow = true
    d.shadow.mapSize.set(512, 512)
    Object.assign(d.shadow.camera, { near: 0.1, far: 50, left: -10, right: 10, top: 10, bottom: -10 })
    d.shadow.radius = 5
    d.shadow.blurSamples = 10

    // 드래그 중인 가구를 따로 그리는 레이어에서도 같은 조명을 받도록
    for (const light of [this.hemisphere, this.directional, this.ambient]) light.layers.enableAll()
    scene.add(this.hemisphere, this.directional, this.ambient)
  }

  dispose(): void {
    this.scene.remove(this.hemisphere, this.directional, this.ambient)
    this.directional.dispose()
  }
}
