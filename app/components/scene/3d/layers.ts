/**
 * three.js 레이어 번호.
 * 드래그 중인 가구는 OVERLAY 레이어로 옮겨 따로 렌더링한 뒤 맨 위에 합성한다
 * (깊이·노멀을 레이어별로 따로 가지므로 겹친 곳의 외곽선이 사라지지 않는다).
 */
export const SCENE_LAYER = 0
export const OVERLAY_LAYER = 1
