'use client';

import { memo, ReactNode, useEffect, useState } from 'react';
import { Flexbox } from 'react-layout-kit';

import AppLayout from '@/layout/AppLayout';

import { parseDisplayConfig } from '@/features/Stage/displayLink';

/**
 * 舞台外壳：普通模式套心形菜单；显示模式（PENS 舞台）只留画布。
 *
 * 用 effect 读 hash、而不是 useSearchParams：显示模式参数放在 hash 里，
 * 不进服务端请求日志；也不给静态路由加 Suspense 依赖。
 */
const StageChrome = memo<{ children: ReactNode }>(({ children }) => {
  const [display, setDisplay] = useState(false);

  useEffect(() => {
    setDisplay(parseDisplayConfig(window.location.hash).display);
  }, []);

  if (display) {
    return (
      <Flexbox height={'100%'} width={'100%'}>
        {children}
      </Flexbox>
    );
  }

  return <AppLayout>{children}</AppLayout>;
});

StageChrome.displayName = 'StageChrome';

export default StageChrome;
