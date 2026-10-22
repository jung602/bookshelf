'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

type Notify = (message: string) => void

const NoticeContext = createContext<Notify>(() => {})

/** 화면 위쪽에 잠깐 뜨는 안내 메시지. window.alert 대신 쓴다 (임베드된 화면에서도 보이도록). */
export function useNotice(): Notify {
  return useContext(NoticeContext)
}

const DURATION_MS = 3500

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const notify = useCallback<Notify>((text) => {
    clearTimeout(timer.current)
    setMessage(text)
    timer.current = setTimeout(() => setMessage(null), DURATION_MS)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <NoticeContext.Provider value={notify}>
      {children}
      {message && (
        <div
          role="status"
          aria-live="polite"
          onClick={() => setMessage(null)}
          style={{
            position: 'fixed',
            top: 'calc(16px + env(safe-area-inset-top, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 60,
            maxWidth: 'min(420px, calc(100vw - 32px))',
            padding: '10px 14px',
            background: '#111111',
            color: '#ffffff',
            border: '2px solid #111111',
            boxShadow: '4px 4px 0 #ffffff, 4px 4px 0 2px #111111',
            fontSize: 13,
            lineHeight: 1.45,
            cursor: 'pointer',
          }}
        >
          {message}
        </div>
      )}
    </NoticeContext.Provider>
  )
}
