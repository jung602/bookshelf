import { BaseModel, type ModelPosition, type ModelScale, type ModelRotation } from './BaseModel'

/** GLB 파일 하나로 이뤄진 가구의 설정 */
export interface SimpleModelConfig {
  modelPath: string
  typeName: string
  defaultScale?: ModelScale
  defaultRotation?: ModelRotation
  /** box: 메시 AABB 사용 / cylinder-dynamic: AABB에서 반지름 계산 / cylinder-fixed: cylinderRadius 사용 */
  boundingBoxType: 'box' | 'cylinder-dynamic' | 'cylinder-fixed'
  cylinderRadius?: number
  /** 매 프레임 호출되는 애니메이션 */
  updateFn?: (model: BaseModel, time: number) => void
}

/** 설정 기반 GLB 가구. 대부분의 가구가 이 클래스를 쓴다. */
export class SimpleGLBModel extends BaseModel {
  private time = 0

  constructor(private config: SimpleModelConfig, position?: ModelPosition, scale?: ModelScale, rotation?: ModelRotation) {
    super(config.modelPath, position, scale ?? config.defaultScale, rotation ?? config.defaultRotation)
  }

  protected setupModel(): void {
    if (this.config.boundingBoxType === 'cylinder-dynamic') {
      this.setupCylinderBoundingBox()
    } else if (this.config.boundingBoxType === 'cylinder-fixed' && this.config.cylinderRadius) {
      this.setupCylinderBoundingBox(this.config.cylinderRadius)
    }
  }

  public update(): void {
    if (!this.config.updateFn) return
    this.config.updateFn(this, this.time)
    this.time += 0.01
  }

  public getType(): string {
    return this.config.typeName
  }
}

const uniform = (s: number): ModelScale => ({ x: s, y: s, z: s })
const FACE_FORWARD: ModelRotation = { x: 0, y: -Math.PI / 2, z: 0 }
const path = (file: string) => `/3d/main/models/${file}.glb`

/** 가구 설정 레지스트리 (id → 설정) */
export const MODEL_CONFIGS = {
  chair: { modelPath: path('chair'), typeName: 'chair', defaultScale: uniform(1.5), defaultRotation: FACE_FORWARD, boundingBoxType: 'box' },
  desk: { modelPath: path('desk'), typeName: 'desk', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  roundtable: { modelPath: path('roundtable'), typeName: 'roundtable', defaultScale: uniform(1.7), boundingBoxType: 'cylinder-dynamic' },
  stool: {
    modelPath: path('stool'),
    typeName: 'stool',
    defaultScale: uniform(1.5),
    boundingBoxType: 'cylinder-fixed',
    cylinderRadius: 0.482,
    // 좌우로 천천히 회전
    updateFn: (model, time) => {
      const object = model.getModel()
      if (!object) return
      object.rotation.y = (Math.sin(time) * Math.PI) / 2
      object.updateMatrixWorld(true)
    },
  },
  blackstool: { modelPath: path('blackstool'), typeName: 'blackstool', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  woodchair: { modelPath: path('woodchair'), typeName: 'woodchair', defaultScale: uniform(1.8), defaultRotation: FACE_FORWARD, boundingBoxType: 'box' },
  sofa: { modelPath: path('sofa'), typeName: 'sofa', defaultScale: uniform(1.5), defaultRotation: FACE_FORWARD, boundingBoxType: 'box' },
  sofastool: { modelPath: path('sofastool'), typeName: 'sofastool', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  guitar: { modelPath: path('guitar'), typeName: 'guitar', defaultScale: uniform(1.7), boundingBoxType: 'box' },
  synthesizer: { modelPath: path('Synthesizer'), typeName: 'synthesizer', defaultScale: uniform(1.7), boundingBoxType: 'box' },
  camera: { modelPath: path('camera'), typeName: 'camera', defaultScale: uniform(1.7), boundingBoxType: 'box' },
  tv: { modelPath: path('tv'), typeName: 'tv', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  cardboard: { modelPath: path('cardboard'), typeName: 'wall', defaultScale: uniform(2.3), boundingBoxType: 'box' }, // 벽 가구
  kittyrug: { modelPath: path('kittyrug'), typeName: 'rug', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  bluedotmat: { modelPath: path('bluedotmat'), typeName: 'rug', defaultScale: uniform(2), boundingBoxType: 'box' },
  cloudcarfet: { modelPath: path('cloudcarfet'), typeName: 'rug', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  disccarfet: { modelPath: path('disccarfet'), typeName: 'rug', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  kitchenmat: { modelPath: path('kitchenmat'), typeName: 'rug', defaultScale: uniform(1.5), boundingBoxType: 'box' },
  squarecarfet: { modelPath: path('squarecarfet'), typeName: 'rug', defaultScale: uniform(1.5), boundingBoxType: 'box' },
} satisfies Record<string, SimpleModelConfig>

export type SimpleModelId = keyof typeof MODEL_CONFIGS
