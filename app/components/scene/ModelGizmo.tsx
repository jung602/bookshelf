'use client'

import { useEffect, useRef, useState } from 'react'
import type { GizmoState } from './3d/managers'

interface ModelGizmoProps {
  state: GizmoState
  onRotate: (modelId: string) => void
  onDelete: (modelId: string) => void
  onClose: () => void
}

/** 선택한 가구 위에 뜨는 회전/삭제 버튼 */
export default function ModelGizmo({ state, onRotate, onDelete, onClose }: ModelGizmoProps) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = state.visible && !!state.selectedModelId && !!state.screenPosition

  // 바깥을 누르거나, 끌거나(카메라 회전 포함), 휠을 돌리면 닫는다
  useEffect(() => {
    if (!visible) return
    const isOutside = (target: EventTarget | null) => !(target instanceof Node && ref.current?.contains(target))
    const onPointerDown = (e: PointerEvent) => isOutside(e.target) && onClose()
    const onPointerMove = (e: PointerEvent) => e.buttons > 0 && isOutside(e.target) && onClose()

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('wheel', onClose, { passive: true })
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('wheel', onClose)
    }
  }, [visible, onClose])

  if (!visible) return null
  const modelId = state.selectedModelId!
  const { x, y } = state.screenPosition!

  return (
    <div
      ref={ref}
      data-gizmo="true"
      style={{ position: 'fixed', left: x, top: y, transform: 'translate(-50%, -100%)', zIndex: 50 }}
    >
      <div
        style={{
          backgroundColor: 'rgba(255, 255, 255, 0.95)',
          backdropFilter: 'blur(8px)',
          borderRadius: 8,
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
          border: '1px solid #e5e7eb',
          padding: 8,
          display: 'flex',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <GizmoButton label="90도 회전" icon="🔄" onClick={() => onRotate(modelId)} />
        <GizmoButton label="삭제" icon="🗑️" danger onClick={() => onDelete(modelId)} />
      </div>
    </div>
  )
}

function GizmoButton({ label, icon, danger = false, onClick }: { label: string; icon: string; danger?: boolean; onClick: () => void }) {
  const [hover, setHover] = useState(false)
  const colors = danger
    ? { bg: hover ? '#fee2e2' : '#fef2f2', border: hover ? '#f87171' : '#fca5a5' }
    : { bg: hover ? '#f3f4f6' : '#ffffff', border: hover ? '#9ca3af' : '#d1d5db' }

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        width: 36,
        height: 36,
        borderRadius: 6,
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        fontSize: 16,
      }}
    >
      {icon}
    </button>
  )
}
