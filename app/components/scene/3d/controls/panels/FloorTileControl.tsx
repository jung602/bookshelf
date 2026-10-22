'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { SceneManager } from '../../SceneManager'
import { GRID_SIZE, cloneGrid, createDefaultGrid, type FloorGrid } from '../../scenes/Room'
import {
  getThemeColors,
  getGridArea,
  getCornerRadiusStyle,
  GRADIENTS,
  TRANSITIONS,
  CONTAINER_ROUNDING,
  getGridRounding,
  CENTER_BLOCK_ROUNDING,
  GRID_PADDING,
  GRID_GAP,
  CONTROL_TOKENS,
} from '../utils/cssUtils'
import { useResponsiveDevice } from '../../../../../hooks/useResponsiveDevice'

interface FloorTileControlProps {
  isDarkMode: boolean
  sceneManager: SceneManager | null
}

const CENTER = Math.floor(GRID_SIZE / 2) // 중앙 칸은 항상 바닥
const APPLY_DEBOUNCE_MS = 100

/** 클릭/터치로 칠해서 5x5 바닥 모양을 정하는 패널 */
export default function FloorTileControl({ isDarkMode, sceneManager }: FloorTileControlProps) {
  const { isMobile } = useResponsiveDevice()
  const themeColors = getThemeColors(isDarkMode)

  const [grid, setGrid] = useState<FloorGrid>(() => sceneManager?.getCurrentRoomParams().customGrid ?? createDefaultGrid())
  const paintModeRef = useRef<boolean | null>(null) // 드래그 중 칠하는 값 (true: 켜기, false: 끄기)
  const dirtyRef = useRef(false) // 사용자가 바꾼 뒤에만 씬에 반영
  const playClick = useClickSound()

  // 씬이 (다시) 준비되면 현재 바닥 모양으로 동기화
  useEffect(() => {
    if (sceneManager) setGrid(sceneManager.getCurrentRoomParams().customGrid)
  }, [sceneManager])

  // 변경 사항을 짧게 모아서 씬에 반영
  useEffect(() => {
    if (!dirtyRef.current || !sceneManager) return
    const timer = setTimeout(() => {
      dirtyRef.current = false
      sceneManager.updateFloor(grid)
    }, APPLY_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [grid, sceneManager])

  const gridRef = useRef(grid)
  gridRef.current = grid

  const paint = useCallback(
    (row: number, col: number, active: boolean) => {
      const prev = gridRef.current
      if ((row === CENTER && col === CENTER) || prev[row][col] === active) return
      if (active) playClick()
      const next = cloneGrid(prev)
      next[row][col] = active
      gridRef.current = next
      dirtyRef.current = true
      setGrid(next)
    },
    [playClick],
  )

  /** 포인터 아래 블록 (row, col). data-block-position은 1부터 시작 */
  const blockAt = (x: number, y: number): [number, number] | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-block-position]')
    const [row, col] = (el?.getAttribute('data-block-position') ?? '').split('-').map(Number)
    return Number.isFinite(row) && Number.isFinite(col) ? [row - 1, col - 1] : null
  }

  const handlePointerDown = (row: number, col: number, e: React.PointerEvent) => {
    e.preventDefault()
    const mode = !grid[row][col]
    paintModeRef.current = mode
    paint(row, col, mode)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (paintModeRef.current === null) return
    const cell = blockAt(e.clientX, e.clientY)
    if (cell) paint(cell[0], cell[1], paintModeRef.current)
  }

  // 그리드 밖에서 손을 떼도 드래그 종료
  useEffect(() => {
    const stop = () => (paintModeRef.current = null)
    document.addEventListener('pointerup', stop)
    document.addEventListener('pointercancel', stop)
    return () => {
      document.removeEventListener('pointerup', stop)
      document.removeEventListener('pointercancel', stop)
    }
  }, [])

  const renderBlock = (row: number, col: number) => {
    const isActive = grid[row][col]
    // 표시용 좌표는 1부터 (grid-area, data 속성)
    const r = row + 1
    const c = col + 1
    const radius = getCornerRadiusStyle(r, c, GRID_SIZE)

    return (
      <div
        key={`${r}-${c}`}
        className={`${getGridArea(r, c)} relative shrink-0 cursor-pointer ${TRANSITIONS.default} select-none`}
        onPointerDown={(e) => handlePointerDown(row, col, e)}
        data-block-position={`${r}-${c}`}
      >
        {isActive ? (
          <div className="absolute contents left-[-0.2px] top-[0.4px]">
            <div className="absolute inset-0 w-full h-full" style={{ backgroundImage: GRADIENTS.colorfulRadial, ...radius }} />
            <div className="absolute inset-0 w-full h-full opacity-60" style={{ backgroundImage: GRADIENTS.radialBlue, ...radius }} />
            <div
              className="absolute backdrop-blur-[20px] backdrop-filter size-full translate-x-[-50%] translate-y-[-50%]"
              style={{ top: 'calc(50% + 0.4px)', left: 'calc(50% - 0.2px)', ...radius }}
            >
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ boxShadow: `0px 1px 2px 1px inset ${themeColors.activeShadow}`, ...radius }}
              />
            </div>
          </div>
        ) : (
          <div className="absolute contents left-[-0.2px] top-[0.4px]">
            <div
              className="absolute backdrop-blur-[20px] backdrop-filter size-full translate-x-[-50%] translate-y-[-50%]"
              style={{
                backgroundColor: CONTROL_TOKENS.color.panel,
                boxShadow: `0px 1px 2px 0px ${themeColors.inactiveShadow}`,
                top: 'calc(50% + 0.4px)',
                left: 'calc(50% - 0.2px)',
                ...radius,
              }}
            >
              <div
                className="absolute inset-0 w-full h-full pointer-events-none"
                style={{ boxShadow: `0px 1px 2px 0px inset ${themeColors.inactiveInnerShadow}`, ...radius }}
              />
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={`relative ${CONTAINER_ROUNDING} ${TRANSITIONS.fast}`}
      style={{
        backgroundColor: themeColors.outerContainer,
        width: isMobile ? '100%' : '400px',
        height: isMobile ? '100%' : '400px',
        touchAction: 'none', // 칠하는 동안 스크롤 방지
      }}
      onPointerMove={handlePointerMove}
    >
      <div className="relative size-full">
        <div
          className={`box-border ${GRID_GAP} grid grid-cols-[repeat(5,_minmax(0px,_1fr))] grid-rows-[repeat(5,_minmax(0px,_1fr))] overflow-clip ${GRID_PADDING} relative size-full ${getGridRounding(isMobile)} ${TRANSITIONS.fast}`}
        >
          {grid.map((cells, row) =>
            cells.map((_, col) =>
              row === CENTER && col === CENTER ? (
                <div
                  key="center"
                  className={`[grid-area:3_/_3] ${CENTER_BLOCK_ROUNDING} shrink-0 ${TRANSITIONS.fast}`}
                  style={{ backgroundColor: themeColors.centerBlock }}
                />
              ) : (
                renderBlock(row, col)
              ),
            ),
          )}
        </div>
      </div>
    </div>
  )
}

/** Web Audio로 짧은 클릭음. AudioContext는 첫 사용 시 생성한다 (자동재생 정책 대응). */
function useClickSound(): () => void {
  const contextRef = useRef<AudioContext | null>(null)

  useEffect(() => () => void contextRef.current?.close(), [])

  return useCallback(() => {
    try {
      const ctx = (contextRef.current ??= new AudioContext())
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      oscillator.connect(gain)
      gain.connect(ctx.destination)

      const t = ctx.currentTime
      oscillator.frequency.setValueAtTime(800, t)
      oscillator.frequency.exponentialRampToValueAtTime(200, t + 0.1)
      gain.gain.setValueAtTime(0.1, t)
      gain.gain.exponentialRampToValueAtTime(0.01, t + 0.1)
      oscillator.start(t)
      oscillator.stop(t + 0.1)
    } catch {
      // 오디오를 쓸 수 없는 환경
    }
  }, [])
}
