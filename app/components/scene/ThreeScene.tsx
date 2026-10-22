'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { SceneManager } from './3d/SceneManager'
import type { GizmoState } from './3d/managers'
import ModelGizmo from './ModelGizmo'
import { useResponsiveScene } from '../../hooks/useResponsiveScene'

interface ThreeSceneProps {
  onSceneManagerReady: (sceneManager: SceneManager | null) => void
  isDarkMode: boolean
}

const HIDDEN_GIZMO: GizmoState = { visible: false, selectedModelId: null, screenPosition: null }

/** three.js 캔버스와 선택 기즈모. SceneManager의 생성/정리를 책임진다. */
export default function ThreeScene({ onSceneManagerReady, isDarkMode }: ThreeSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [sceneManager, setSceneManager] = useState<SceneManager | null>(null)
  const [gizmo, setGizmo] = useState<GizmoState>(HIDDEN_GIZMO)
  const isDarkModeRef = useRef(isDarkMode)
  isDarkModeRef.current = isDarkMode

  // 마운트 시 생성, 언마운트 시 정리 (StrictMode의 이중 마운트에서도 안전)
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let manager: SceneManager
    try {
      manager = new SceneManager(container, { onGizmoStateChange: setGizmo, isDarkMode: isDarkModeRef.current })
    } catch (error) {
      console.error('ThreeScene: Failed to initialize SceneManager:', error)
      return
    }
    setSceneManager(manager)
    onSceneManagerReady(manager)

    return () => {
      onSceneManagerReady(null)
      setSceneManager(null)
      setGizmo(HIDDEN_GIZMO)
      manager.dispose()
    }
  }, [onSceneManagerReady])

  useEffect(() => {
    sceneManager?.setDarkMode(isDarkMode)
  }, [sceneManager, isDarkMode])

  useResponsiveScene(sceneManager, containerRef)

  const handleRotate = useCallback((id: string) => sceneManager?.rotateModel(id), [sceneManager])
  const handleDelete = useCallback((id: string) => sceneManager?.deleteModel(id), [sceneManager])
  const handleClose = useCallback(() => sceneManager?.clearSelection(), [sceneManager])

  return (
    <>
      <div ref={containerRef} className="w-full h-full" />
      <ModelGizmo state={gizmo} onRotate={handleRotate} onDelete={handleDelete} onClose={handleClose} />
    </>
  )
}
