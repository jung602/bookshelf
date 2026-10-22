'use client'

import { useState } from 'react'
import type { SceneManager } from '../SceneManager'
import FloorTileControl from './panels/FloorTileControl'
import TopBar from './navigation/TopBar'
import MenuBar from './navigation/MenuBar'
import ModelAddControl from './panels/ModelAddControl'
import CollectionAddControl from './panels/CollectionAddControl'
import TileDesignControl from './panels/TileDesignControl'
import { createBook, createModel, type BookConfig, type ModelMetadata } from '../objects'

type MenuId = 'floor' | 'models' | 'layers' | 'settings'

const MENU_ITEMS: { id: MenuId; label: string }[] = [
  { id: 'floor', label: 'Floor' },
  { id: 'models', label: 'Furniture' },
  { id: 'layers', label: 'Collection' },
  { id: 'settings', label: 'Tiles' },
]

interface ControlsContainerProps {
  sceneManager: SceneManager | null
  isDarkMode: boolean
  isMobile: boolean
  isCollapsed: boolean
  onToggleCollapse: () => void
  showBoundingBoxes: boolean
  onToggleBoundingBoxes: () => void
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

export default function ControlsContainer({
  sceneManager,
  isDarkMode,
  isMobile,
  isCollapsed,
  onToggleCollapse,
  showBoundingBoxes,
  onToggleBoundingBoxes,
}: ControlsContainerProps) {
  const [selectedMenu, setSelectedMenu] = useState<MenuId | null>(null)

  // 같은 메뉴를 다시 누르면 닫는다
  const handleMenuSelect = (menuId: string) => {
    setSelectedMenu((prev) => (prev === menuId ? null : (menuId as MenuId)))
  }

  const handleModelAdd = async (modelId: ModelMetadata['id']) => {
    if (!sceneManager) return
    try {
      await sceneManager.addModel(createModel(modelId))
    } catch (error) {
      console.error('모델 추가 실패:', error)
      alert(`모델 추가에 실패했습니다: ${errorMessage(error)}`)
    }
  }

  const handleBookCreate = async (config: BookConfig) => {
    if (!sceneManager) return
    try {
      await sceneManager.addModel(createBook(config))
    } catch (error) {
      console.error('책 생성 실패:', error)
      alert(`책 생성에 실패했습니다: ${errorMessage(error)}`)
    }
  }

  const topBar = (
    <TopBar
      isMobile={isMobile}
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      onGoBack={selectedMenu ? () => setSelectedMenu(null) : undefined}
      showBoundingBoxes={showBoundingBoxes}
      onToggleBoundingBoxes={onToggleBoundingBoxes}
    />
  )

  const panel = selectedMenu && (
    <>
      {selectedMenu === 'floor' && <FloorTileControl isDarkMode={isDarkMode} sceneManager={sceneManager} />}
      {selectedMenu === 'models' && <ModelAddControl onModelAdd={handleModelAdd} isDarkMode={isDarkMode} />}
      {selectedMenu === 'layers' && <CollectionAddControl onBookCreate={handleBookCreate} />}
      {selectedMenu === 'settings' && <TileDesignControl isDarkMode={isDarkMode} sceneManager={sceneManager} />}
    </>
  )

  return (
    <div className="w-full h-full flex flex-col gap-[8px] relative">
      {/* TopBar: 모바일은 화면에 고정, 데스크톱은 메뉴 위 */}
      {isMobile ? (
        <div className={`fixed w-full z-50 ${isCollapsed ? 'bottom-[42px]' : 'top-1/2'}`}>{topBar}</div>
      ) : (
        <div className="w-full">{topBar}</div>
      )}

      {/* 데스크톱: 선택한 패널을 메뉴 위에 표시 */}
      {panel && !isMobile && <div style={{ width: '400px', height: '400px' }}>{panel}</div>}

      {/* 모바일: 패널이 열리면 메뉴 대신 패널을 전체로 표시 */}
      {!(isMobile && selectedMenu) && (
        <MenuBar
          isDarkMode={isDarkMode}
          onMenuSelect={handleMenuSelect}
          menuItems={MENU_ITEMS.map((item) => ({ ...item, isActive: selectedMenu === item.id }))}
        />
      )}
      {panel && isMobile && <div className="w-full h-full">{panel}</div>}
    </div>
  )
}
