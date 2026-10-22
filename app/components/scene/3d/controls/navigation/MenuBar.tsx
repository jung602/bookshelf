import {
  getThemeColors,
  CONTROL_TOKENS,
  GRID_PADDING,
  getControlContainerStyle,
  GRID_GAP,
  TRANSITIONS,
} from '../utils/cssUtils'
import { useResponsiveDevice } from '../../../../../hooks/useResponsiveDevice'

interface MenuItem {
  id: string
  label: string
  isActive: boolean
}

interface MenuBarProps {
  isDarkMode: boolean
  onMenuSelect: (menuId: string) => void
  menuItems: MenuItem[]
}

export default function MenuBar({ isDarkMode, onMenuSelect, menuItems }: MenuBarProps) {
  const { isMobile } = useResponsiveDevice()
  const themeColors = getThemeColors(isDarkMode)

  const textColor = (isActive: boolean) =>
    isDarkMode ? (isActive ? '#ffffff' : '#d1d5db') : isActive ? '#111827' : '#6b7280'

  return (
    <div
      className={isMobile ? 'w-full h-full' : ''}
      style={{
        ...getControlContainerStyle(isMobile),
        backgroundColor: themeColors.outerContainer,
        height: isMobile ? '100%' : 'auto',
      }}
    >
      <div
        className={`${GRID_PADDING} grid h-auto ${GRID_GAP} ${
          isMobile ? 'grid-cols-2 grid-rows-2' : 'grid-cols-4 grid-rows-1'
        }`}
      >
        {menuItems.map((item) => (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            aria-pressed={item.isActive}
            className={`cursor-pointer ${TRANSITIONS.default} flex items-center justify-center aspect-square`}
            style={{
              backgroundColor: item.isActive ? themeColors.activeBackdrop : CONTROL_TOKENS.color.panel,
              borderRadius: CONTROL_TOKENS.radius.panel,
            }}
            onClick={() => onMenuSelect(item.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onMenuSelect(item.id)
              }
            }}
          >
            <span className="text-sm font-medium" style={{ color: textColor(item.isActive) }}>
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
