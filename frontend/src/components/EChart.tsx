"use client";

import * as echarts from "echarts/core";
import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TitleComponent,
  TooltipComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";
import { useEffect, useRef } from "react";

echarts.use([
  BarChart, LineChart, ScatterChart, GridComponent, MarkAreaComponent, MarkLineComponent,
  MarkPointComponent, TitleComponent, TooltipComponent, SVGRenderer,
]);

export function EChart({
  option,
  height,
  ariaLabel,
  onClick,
}: {
  option: EChartsCoreOption;
  height: number;
  ariaLabel: string;
  onClick?: (dataIndex: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: "svg" });
    inst.current = chart;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.dispose();
      inst.current = null;
    };
  }, []);

  useEffect(() => {
    inst.current?.setOption(option, { notMerge: true });
  }, [option]);

  useEffect(() => {
    const chart = inst.current;
    if (!chart || !onClick) return;
    const handler = (p: { dataIndex?: number }) => {
      if (typeof p.dataIndex === "number") onClick(p.dataIndex);
    };
    chart.on("click", handler);
    return () => {
      // The init effect's cleanup may already have disposed the chart.
      if (!chart.isDisposed()) chart.off("click", handler);
    };
  }, [onClick]);

  return <div ref={ref} style={{ height }} role="img" aria-label={ariaLabel} />;
}
