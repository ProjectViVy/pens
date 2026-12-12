import { ReactNode, memo } from 'react';

import StageChrome from '@/layout/StageChrome';

/**
 * 舞台路由的布局
 *
 * 应用只剩两个入口：舞台（/）、设置（/settings/*）。
 * 普通模式套心形菜单；显示模式（PENS 舞台，hash 带 display=1）只留画布。
 */
const StageLayout = memo<{ children: ReactNode }>(({ children }) => (
  <StageChrome>{children}</StageChrome>
));

StageLayout.displayName = 'StageLayout';

export default StageLayout;
