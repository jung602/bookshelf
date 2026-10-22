/** next.config.ts에서 주입되는 배포 경로 접두사 (로컬 개발: '', GitHub Pages: '/bookshelf') */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

/**
 * public/ 폴더 기준 경로를 실제 배포 URL로 바꾼다.
 * data:, blob:, http(s): URL은 그대로 둔다.
 */
export function assetPath(path: string): string {
  if (/^(data:|blob:|https?:)/.test(path)) return path
  return `${BASE_PATH}${path.startsWith('/') ? path : `/${path}`}`
}

/** 기본 바닥 타일 텍스처 */
export const DEFAULT_FLOOR_TEXTURE = assetPath('/ui/BasicTile.png')
