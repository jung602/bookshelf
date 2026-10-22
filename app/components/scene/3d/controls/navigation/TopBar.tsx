import { TRANSITIONS, CONTROL_TOKENS } from '../utils/cssUtils'
import { ControlButton, BoundingBoxIcon, BackIcon, CollapseIcon } from '../components'

interface TopBarProps {
  isMobile: boolean
  isCollapsed: boolean
  onToggleCollapse: () => void
  onGoBack?: () => void
  showBoundingBoxes: boolean
  onToggleBoundingBoxes: () => void
}

const TopBar = ({ isMobile, isCollapsed, onToggleCollapse, onGoBack, showBoundingBoxes, onToggleBoundingBoxes }: TopBarProps) => (
  <div
    className={`flex items-center ${isMobile ? 'justify-between' : 'justify-end'} ${TRANSITIONS.fast}`}
    style={{ padding: CONTROL_TOKENS.spacing.md }}
  >
    {/* 뒤로가기 (모바일에서 패널이 열렸을 때) */}
    {isMobile && onGoBack && (
      <ControlButton onClick={onGoBack} ariaLabel="뒤로가기">
        <BackIcon />
      </ControlButton>
    )}

    {/* 접기/펼치기 (모바일) */}
    {isMobile && (
      <ControlButton onClick={onToggleCollapse} ariaLabel={isCollapsed ? '펼치기' : '접기'}>
        <CollapseIcon isCollapsed={isCollapsed} />
      </ControlButton>
    )}

    <ControlButton
      onClick={onToggleBoundingBoxes}
      isActive={showBoundingBoxes}
      ariaLabel="바운딩박스 표시"
      title="바운딩박스 토글 (B)"
      size={isMobile ? 'md' : 'lg'}
    >
      <BoundingBoxIcon isActive={showBoundingBoxes} />
    </ControlButton>
  </div>
)

export default TopBar
