import type { BaseModel } from './BaseModel'
import { Book, type BookConfig } from './book'
import { FloorLampModel } from './floorlamp'
import { SimpleGLBModel, MODEL_CONFIGS, type SimpleModelId } from './SimpleGLBModel'

export type ModelCategory = 'Chair' | 'Desk' | 'Lighting' | 'Others' | 'Storage' | 'Wall' | 'Rug'

export interface CategoryMetadata {
  id: ModelCategory
  name: string
  icon: string
}

/** 가구 추가 패널에 노출되는 가구 */
export interface ModelMetadata {
  id: SimpleModelId | 'floorlamp'
  name: string
  description: string
  icon: string
  category: ModelCategory
}

export const categories: CategoryMetadata[] = [
  { id: 'Chair', name: 'Chair', icon: '🪑' },
  { id: 'Desk', name: 'Desk', icon: '🗄️' },
  { id: 'Storage', name: 'Storage', icon: '📦' },
  { id: 'Lighting', name: 'Lighting', icon: '💡' },
  { id: 'Others', name: 'Others', icon: '🎨' },
  { id: 'Rug', name: 'Rug', icon: '🟫' },
  { id: 'Wall', name: 'Wall', icon: '🎨' },
]

export const availableModels: ModelMetadata[] = [
  { id: 'chair', name: '의자', description: '의자 모델', icon: '🪑', category: 'Chair' },
  { id: 'stool', name: '스툴', description: '스툴 모델', icon: '🔲', category: 'Chair' },
  { id: 'desk', name: '책상', description: '책상 모델', icon: '🗄️', category: 'Desk' },
  { id: 'roundtable', name: '원형 테이블', description: '원형 테이블 모델', icon: '🗄️', category: 'Desk' },
  { id: 'floorlamp', name: '플로어 램프', description: '바닥 조명 모델', icon: '💡', category: 'Lighting' },
  { id: 'guitar', name: '기타', description: '데코레이션용 기타 모델', icon: '🎸', category: 'Others' },
  { id: 'synthesizer', name: '신디사이저', description: '데코레이션용 신디사이저 모델', icon: '🎹', category: 'Others' },
  { id: 'camera', name: '카메라', description: '데코레이션용 카메라 모델', icon: '📷', category: 'Others' },
  { id: 'woodchair', name: '나무 의자', description: '나무 재질의 의자 모델', icon: '🪑', category: 'Chair' },
  { id: 'blackstool', name: '검정 스툴', description: '검정색 스툴 모델', icon: '🔲', category: 'Chair' },
  { id: 'sofa', name: '소파', description: '소파 모델', icon: '🛋️', category: 'Chair' },
  { id: 'tv', name: 'TV', description: '데코레이션용 TV 모델', icon: '📺', category: 'Others' },
  { id: 'sofastool', name: '소파 스툴', description: '소파 앞 발받침/스툴', icon: '🔳', category: 'Chair' },
  { id: 'cardboard', name: 'Cardboard', description: '벽에 부착되는 카드보드 박스', icon: '📦', category: 'Wall' },
  { id: 'kittyrug', name: '원형 러그', description: '원형 러그', icon: '🟫', category: 'Rug' },
  { id: 'bluedotmat', name: '블루 도트 매트', description: '블루 도트 무늬 매트', icon: '🔵', category: 'Rug' },
  { id: 'cloudcarfet', name: '구름 카펫', description: '구름 모양 카펫', icon: '☁️', category: 'Rug' },
  { id: 'disccarfet', name: '디스크 카펫', description: '원형 디스크 카펫', icon: '⚪️', category: 'Rug' },
  { id: 'kitchenmat', name: '키친 매트', description: '주방용 매트', icon: '🟫', category: 'Rug' },
  { id: 'squarecarfet', name: '스퀘어 카펫', description: '사각형 카펫', icon: '⬜️', category: 'Rug' },
]

/** 가구 id로 새 인스턴스를 만든다 (아직 로드 전). */
export function createModel(id: ModelMetadata['id']): BaseModel {
  if (id === 'floorlamp') return new FloorLampModel()
  return new SimpleGLBModel(MODEL_CONFIGS[id])
}

export function createBook(config: BookConfig): BaseModel {
  return new Book(config)
}

export type { BookConfig }
