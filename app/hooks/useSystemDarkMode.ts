import { useEffect, useState } from 'react'

/**
 * 시스템 다크 모드를 따라가고 <html>에 `dark` 클래스를 토글한다.
 * Hydration mismatch를 피하려고 첫 렌더는 항상 라이트 모드.
 */
export function useSystemDarkMode(): boolean {
  const [isDarkMode, setIsDarkMode] = useState(false)

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setIsDarkMode(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode)
  }, [isDarkMode])

  return isDarkMode
}
