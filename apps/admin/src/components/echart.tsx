'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { CHART_PALETTE } from '@eventora/contracts';

export function AdminChart({
  title,
  option,
  height = 280,
}: {
  title: string;
  option: echarts.EChartsOption | null;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!option || !ref.current) return;
    const inst = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    inst.setOption({ color: [...CHART_PALETTE], ...option });
    const ro = new ResizeObserver(() => inst.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      inst.dispose();
    };
  }, [option]);

  return (
    <div className="ev-card p-5 space-y-3">
      <h3 className="font-bold text-sm">{title}</h3>
      {option ? (
        <div ref={ref} style={{ width: '100%', height }} />
      ) : (
        <div className="h-40 flex items-center justify-center text-xs text-[var(--ev-muted)]">
          No data yet.
        </div>
      )}
    </div>
  );
}
