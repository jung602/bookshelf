import * as THREE from 'three'

const INTENSITY = {
  light: { hemisphere: 2, ambient: 2 },
  dark: { hemisphere: 0.3, ambient: 0.5 },
} as const

/** 씬 전역 조명. 테마가 바뀌면 다시 만들지 않고 세기만 조절한다. */
export class Lights {
  private hemisphere = new THREE.HemisphereLight(0xf3f3f3, 0xcacaca)
  private directional = new THREE.DirectionalLight(0xffffff, 1)
  private ambient = new THREE.AmbientLight(0xf0f0f0)

  constructor(private scene: THREE.Scene, isDarkMode: boolean) {
    const d = this.directional
    d.position.set(0, 3, 1)
    d.castShadow = true
    d.shadow.mapSize.set(512, 512)
    Object.assign(d.shadow.camera, { near: 0.1, far: 50, left: -10, right: 10, top: 10, bottom: -10 })
    d.shadow.radius = 5
    d.shadow.blurSamples = 10

    this.setDarkMode(isDarkMode)
    scene.add(this.hemisphere, this.directional, this.ambient)
  }

  setDarkMode(isDarkMode: boolean): void {
    const values = isDarkMode ? INTENSITY.dark : INTENSITY.light
    this.hemisphere.intensity = values.hemisphere
    this.ambient.intensity = values.ambient
  }

  dispose(): void {
    this.scene.remove(this.hemisphere, this.directional, this.ambient)
    this.directional.dispose()
  }
}
