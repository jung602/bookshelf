'use client'

import { useCallback, useEffect, useState } from 'react'
import ThreeScene from './ThreeScene'
import ControlsContainer from './3d/controls/ControlsContainer'
import type { SceneManager } from './3d/SceneManager'
import { useResponsiveDevice } from '../../hooks/useResponsiveDevice'
import { useSystemDarkMode } from '../../hooks/useSystemDarkMode'

const COLLAPSED_CONTROLS_HEIGHT = 36

const Scene = () => {
  const { isMobile, width, height } = useResponsiveDevice()
  const isDarkMode = useSystemDarkMode()
  const [sceneManager, setSceneManager] = useState<SceneManager | null>(null)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [showBoundingBoxes, setShowBoundingBoxes] = useState(false)

  const toggleCollapse = useCallback(() => setIsCollapsed((v) => !v), [])

  const toggleBoundingBoxes = useCallback(() => {
    if (sceneManager) setShowBoundingBoxes(sceneManager.toggleBoundingBoxVisualization())
  }, [sceneManager])

  // 씬이 다시 만들어지면 표시 상태도 초기화
  useEffect(() => setShowBoundingBoxes(false), [sceneManager])

  // B 키: 바운딩박스 표시 토글 (입력 중에는 무시)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'b' || e.key === 'B') toggleBoundingBoxes()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleBoundingBoxes])

  // 모바일: 아래 컨트롤 영역은 접으면 36px, 펼치면 화면 너비만큼(정사각형), 나머지가 3D 영역
  const controlsHeight = isCollapsed ? COLLAPSED_CONTROLS_HEIGHT : width
  const sceneHeight = height - controlsHeight

  return (
    <div className="w-full h-full relative bg-gradient-to-br from-gray-50 to-gray-100">
      <div className={isMobile ? 'flex flex-col w-full h-full' : 'w-full h-full'}>
        <div className={isMobile ? 'w-full' : 'w-full h-full'} style={isMobile ? { height: sceneHeight } : undefined}>
          <ThreeScene onSceneManagerReady={setSceneManager} isDarkMode={isDarkMode} />
        </div>

        <div
          className={
            isMobile
              ? 'w-full flex flex-col'
              : 'fixed bottom-[12px] left-1/2 transform -translate-x-1/2 z-50 min-w-[402px]'
          }
          style={isMobile ? { height: controlsHeight } : undefined}
        >
          <ControlsContainer
            sceneManager={sceneManager}
            isDarkMode={isDarkMode}
            isMobile={isMobile}
            isCollapsed={isCollapsed}
            onToggleCollapse={toggleCollapse}
            showBoundingBoxes={showBoundingBoxes}
            onToggleBoundingBoxes={toggleBoundingBoxes}
          />
        </div>
      </div>
    </div>
  )
}

export default Scene
