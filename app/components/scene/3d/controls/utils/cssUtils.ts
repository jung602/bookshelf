// CSS 유틸리티 함수들과 상수들

// ============================================================================
// DESIGN TOKENS (CSS Variable 기반)
// ============================================================================

export const CONTROL_TOKENS = {
  // 크기
  size: {
    container: 'var(--size-control-container)',
    button: 'var(--size-control-button)',
    buttonLg: 'var(--size-control-button-lg)',
  },
  // 색상
  color: {
    container: 'var(--color-control-container)',
    panel: 'var(--color-control-panel)',
    panelActive: 'var(--color-control-panel-active)',
    button: 'var(--color-control-button)',
    buttonHover: 'var(--color-control-button-hover)',
    buttonActive: 'var(--color-control-button-active)',
    icon: 'var(--color-control-icon)',
    iconActive: 'var(--color-control-icon-active)',
    iconAccent: 'var(--color-control-icon-accent)',
  },
  // Border Radius
  radius: {
    container: 'var(--radius-control-container)',
    panel: 'var(--radius-control-panel)',
    button: 'var(--radius-control-button)',
  },
  // Spacing
  spacing: {
    xs: 'var(--space-control-xs)',
    sm: 'var(--space-control-sm)',
    md: 'var(--space-control-md)',
    lg: 'var(--space-control-lg)',
  },
  // Shadow
  shadow: {
    sm: 'var(--control-shadow-sm)',
    md: 'var(--control-shadow-md)',
    inner: 'var(--control-shadow-inner)',
  },
  // Outline (면보다 한 단계 다음 톤)
  outline: {
    width: 'var(--outline-width)',
    offset: 'var(--outline-offset)',
    ui: 'var(--outline-ui)',
    container: 'var(--outline-container)',
    panel: 'var(--outline-panel)',
    button: 'var(--outline-button)'
  }
} as const;

// ============================================================================
// DESIGN TOKEN 기반 스타일 생성 함수
// ============================================================================

// 컨트롤 컨테이너 스타일
export const getControlContainerStyle = (isMobile: boolean): React.CSSProperties => ({
  backgroundColor: CONTROL_TOKENS.color.container,
  border: '1px solid var(--outline-container)',
  borderRadius: CONTROL_TOKENS.radius.container,
  width: isMobile ? '100%' : CONTROL_TOKENS.size.container,
  height: isMobile ? '100%' : CONTROL_TOKENS.size.container,
});

// 아이콘 색상 반환
export const getIconColor = (isActive: boolean): string =>
  isActive ? CONTROL_TOKENS.color.iconActive : CONTROL_TOKENS.color.icon;

// ============================================================================
// 테마 색상 (CSS 변수로 아직 옮기지 않은 값)
// ============================================================================

export interface ThemeColors {
  outerContainer: string;
  gridContainer: string;
  centerBlock: string;
  inactiveBlock: string;
  activeBackdrop: string;
  inactiveShadow: string;
  activeShadow: string;
  inactiveInnerShadow: string;
}

const THEME_COLORS: Record<'light' | 'dark', ThemeColors> = {
  dark: {
    outerContainer: "#1a1a1a",
    gridContainer: "#ffffff08",
    centerBlock: "#0F0F0F00",
    inactiveBlock: "#ffffff10",
    activeBackdrop: "rgba(30,30,30,0.2)",
    inactiveShadow: "rgba(0,0,0,0.3)",
    activeShadow: "rgba(255,255,255,0.1)",
    inactiveInnerShadow: "rgba(255,255,255,0.1)",
  },
  light: {
    outerContainer: "#D2D5DB",
    gridContainer: "#D2D5DB",
    centerBlock: "#D2D5DB",
    inactiveBlock: "#F3F4F680",
    activeBackdrop: "rgba(212,212,216,0.1)",
    inactiveShadow: "rgba(0,0,0,0.1)",
    activeShadow: "rgba(0,0,0,0.05)",
    inactiveInnerShadow: "rgba(255,255,255,0.75)",
  },
};

export const getThemeColors = (isDarkMode: boolean): ThemeColors =>
  THEME_COLORS[isDarkMode ? "dark" : "light"];

// ============================================================================
// 5x5 바닥 그리드 모양
// ============================================================================

const BLOCK_RADIUS = "8px";
const CORNER_RADIUS = "16px"; // 그리드 바깥 모서리 블록

export const getGridArea = (row: number, col: number): string =>
  `[grid-area:${row}_/_${col}]`;

/** 그리드의 네 모서리 블록만 바깥쪽 모서리를 더 둥글게 */
export const getCornerRadiusStyle = (row: number, col: number, size = 5): React.CSSProperties => {
  const corner = (r: number, c: number) => row === r && col === c;
  if (corner(1, 1)) return { borderRadius: `${CORNER_RADIUS} ${BLOCK_RADIUS} ${BLOCK_RADIUS} ${BLOCK_RADIUS}` };
  if (corner(1, size)) return { borderRadius: `${BLOCK_RADIUS} ${CORNER_RADIUS} ${BLOCK_RADIUS} ${BLOCK_RADIUS}` };
  if (corner(size, size)) return { borderRadius: `${BLOCK_RADIUS} ${BLOCK_RADIUS} ${CORNER_RADIUS} ${BLOCK_RADIUS}` };
  if (corner(size, 1)) return { borderRadius: `${BLOCK_RADIUS} ${BLOCK_RADIUS} ${BLOCK_RADIUS} ${CORNER_RADIUS}` };
  return { borderRadius: BLOCK_RADIUS };
};

export const CENTER_BLOCK_ROUNDING = "rounded-[8px]";
export const CONTAINER_ROUNDING = "rounded-[24px]";
export const getGridRounding = (isMobile: boolean): string =>
  isMobile ? "rounded-[16px]" : "rounded-[24px]";

/** 패널 그리드 공통 여백 */
export const GRID_PADDING = "p-[8px]";
export const GRID_GAP = "gap-[4px]";

// SVG 그래디언트 상수들
export const GRADIENTS = {
  // 블루 방사형 그래디언트 (활성화 상태용)
  radialBlue: "url('data:image/svg+xml;utf8,<svg viewBox=\\'0 0 86 93\\' xmlns=\\'http://www.w3.org/2000/svg\\' preserveAspectRatio=\\'none\\'><rect x=\\'0\\' y=\\'0\\' height=\\'100%\\' width=\\'100%\\' fill=\\'url(%23grad)\\' opacity=\\'1\\'/><defs><radialGradient id=\\'grad\\' gradientUnits=\\'userSpaceOnUse\\' cx=\\'0\\' cy=\\'0\\' r=\\'10\\' gradientTransform=\\'matrix(-2.6606e-15 3.5982 -4.2735 1.0159e-14 43 46.5)\\'><stop stop-color=\\'rgba(0,102,255,1)\\' offset=\\'0.52\\'/><stop stop-color=\\'rgba(0,102,255,0.5)\\' offset=\\'1\\'/></radialGradient></defs></svg>')",
  
  // 컬러풀 그래디언트 (활성화 상태 배경용)
  colorfulRadial: "url('data:image/svg+xml;utf8,<svg viewBox=\\'0 0 84 84\\' xmlns=\\'http://www.w3.org/2000/svg\\' preserveAspectRatio=\\'none\\'><rect x=\\'0\\' y=\\'0\\' height=\\'100%\\' width=\\'100%\\' fill=\\'url(%23grad)\\' opacity=\\'.5\\'/><defs><radialGradient id=\\'grad\\' gradientUnits=\\'userSpaceOnUse\\' cx=\\'0\\' cy=\\'0\\' r=\\'10\\' gradientTransform=\\'matrix(1.0273e-15 4.1377 -4.1377 -2.2975e-15 42 61.131)\\'><stop stop-color=\\'rgba(255,255,255,0)\\' offset=\\'0\\'/><stop stop-color=\\'rgba(255,255,255,1)\\' offset=\\'1\\'/></radialGradient></defs></svg>'), url('data:image/svg+xml;utf8,<svg viewBox=\\'0 0 84 84\\' xmlns=\\'http://www.w3.org/2000/svg\\' preserveAspectRatio=\\'none\\'><rect x=\\'0\\' y=\\'0\\' height=\\'100%\\' width=\\'100%\\' fill=\\'url(%23grad)\\' opacity=\\'1\\'/><defs><radialGradient id=\\'grad\\' gradientUnits=\\'userSpaceOnUse\\' cx=\\'0\\' cy=\\'0\\' r=\\'10\\' gradientTransform=\\'matrix(2.5718e-16 4.2 -4.2 2.5718e-16 42 42)\\'><stop stop-color=\\'rgba(220,160,255,1)\\' offset=\\'0.5\\'/><stop stop-color=\\'rgba(159,160,255,1)\\' offset=\\'0.67788\\'/><stop stop-color=\\'rgba(97,160,255,1)\\' offset=\\'0.85577\\'/></radialGradient></defs></svg>')"
} as const;

// 공통 트랜지션 클래스
export const TRANSITIONS = {
  default: "transition-all duration-200",
  colors: "transition-colors duration-300",
  fast: "transition-all duration-100",
  slow: "transition-all duration-500",
} as const;
