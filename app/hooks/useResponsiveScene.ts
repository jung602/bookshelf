import { useEffect, type RefObject } from 'react'
import type { SceneManager } from '../components/scene/3d/SceneManager'
import { BREAKPOINTS } from './useResponsiveDevice'

const ANIMATION_SPEED = 0.12 // 줌 보간 속도 (0.01-1)

/**
 * 뷰포트 크기에 맞는 카메라 frustumSize (작을수록 줌인).
 * 3D 영역을 가로 모드는 화면 왼쪽 절반, 세로 모드는 위쪽 절반으로 보고 계산한다.
 */
export function getFrustumSize(viewportWidth: number, viewportHeight: number): number {
  const isMobile = viewportWidth < BREAKPOINTS.mobile
  const base = isMobile ? 7 : 10
  const isLandscape = viewportWidth > viewportHeight
  const area = isLandscape
    ? { width: viewportWidth / 2, height: viewportHeight }
    : { width: viewportWidth, height: viewportHeight / 2 }
  const effectiveWidth = Math.min(area.width, area.height * 1.5)

  if (effectiveWidth > 720) return base * 0.8
  if (effectiveWidth > 512) return base * 0.9
  if (effectiveWidth > 384) return base
  if (effectiveWidth > 240) return base * (isMobile ? 1 : 1.3)
  return base * (isMobile ? 1.2 : 1.5)
}

/**
 * 컨테이너/브라우저 크기 변화에 맞춰 렌더러 크기와 카메라 줌을 갱신한다.
 */
export function useResponsiveScene(sceneManager: SceneManager | null, containerRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const container = containerRef.current
    if (!sceneManager || !container) return

    sceneManager.setResizeAnimationSpeed(ANIMATION_SPEED)

    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const { width, height } = sceneManager.getContainerSize()
        sceneManager.updateSizeAndFrustum(width, height, getFrustumSize(window.innerWidth, window.innerHeight))
      })
    }

    const observer = new ResizeObserver(update)
    observer.observe(container)
    window.addEventListener('resize', update, { passive: true })
    update()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [sceneManager, containerRef])
}
