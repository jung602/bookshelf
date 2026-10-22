import type { BaseModel } from './BaseModel'

/** 벽에 붙는 가구 */
export const isWallModel = (model: BaseModel): boolean => model.getType() === 'wall'

/** 바닥에만 깔리고 다른 가구와 겹칠 수 있는 깔개 */
export const isRugModel = (model: BaseModel): boolean => model.getType() === 'rug'

/** 러그가 바닥 메시와 z-fighting 나지 않도록 띄우는 높이 */
export const RUG_LIFT = 0.013
