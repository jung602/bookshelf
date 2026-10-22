import { useEffect, useState } from 'react'

export const BREAKPOINTS = {
  mobile: 450, // 휴대폰
  tablet: 1024, // 태블릿 (세로 768px 포함)
  desktop: 1280,
} as const

export type DeviceType = 'mobile' | 'tablet' | 'desktop'
export type Orientation = 'portrait' | 'landscape'

export interface ResponsiveState {
  width: number
  height: number
  deviceType: DeviceType
  orientation: Orientation
  isMobile: boolean
  isTablet: boolean
  isDesktop: boolean
  isPortrait: boolean
  isLandscape: boolean
}

function readState(): ResponsiveState {
  const width = typeof window === 'undefined' ? 0 : window.innerWidth
  const height = typeof window === 'undefined' ? 0 : window.innerHeight
  const deviceType: DeviceType =
    typeof window === 'undefined' ? 'desktop' : width < BREAKPOINTS.mobile ? 'mobile' : width < BREAKPOINTS.tablet ? 'tablet' : 'desktop'
  const orientation: Orientation = width > height || typeof window === 'undefined' ? 'landscape' : 'portrait'

  return {
    width,
    height,
    deviceType,
    orientation,
    isMobile: deviceType === 'mobile',
    isTablet: deviceType === 'tablet',
    isDesktop: deviceType === 'desktop',
    isPortrait: orientation === 'portrait',
    isLandscape: orientation === 'landscape',
  }
}

/** 화면 너비로 모바일/태블릿/데스크톱과 방향을 판별한다 (리사이즈 100ms 디바운스). */
export function useResponsiveDevice(): ResponsiveState {
  const [state, setState] = useState<ResponsiveState>(readState)

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const handleResize = () => {
      clearTimeout(timeoutId)
      timeoutId = setTimeout(() => setState(readState()), 100)
    }
    window.addEventListener('resize', handleResize, { passive: true })
    setState(readState())
    return () => {
      window.removeEventListener('resize', handleResize)
      clearTimeout(timeoutId)
    }
  }, [])

  return state
}
