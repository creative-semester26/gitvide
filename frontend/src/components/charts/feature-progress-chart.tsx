"use client";

import {
  BarElement,
  CategoryScale,
  Chart,
  LinearScale,
  Tooltip,
} from "chart.js";
import { Bar } from "react-chartjs-2";
import { ChartNoAxesColumn } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { useChartTokens } from "@/components/charts/chart-tokens";
import type { FeatureProgress } from "@/lib/domains/task";

// Chart.js는 사용하는 요소만 등록해 번들에 포함시킨다.
// 막대/도넛 컨트롤러는 react-chartjs-2가 자체적으로 등록한다.
Chart.register(BarElement, CategoryScale, LinearScale, Tooltip);

const CHART_HEIGHT = "h-64";

export function FeatureProgressChart({
  features,
  emptyAction,
}: {
  features: FeatureProgress[];
  /** 집계할 기능이 없을 때 빈 상태 안내에 함께 보여줄 다음 행동 버튼. */
  emptyAction?: React.ReactNode;
}) {
  const tokens = useChartTokens();

  if (features.length === 0) {
    return (
      <EmptyState
        icon={ChartNoAxesColumn}
        size="compact"
        title="표시할 기능이 없어요"
        description="Task를 추가하면 기능별 진행도가 집계돼요"
        action={emptyAction}
      />
    );
  }

  // 토큰을 읽기 전에는 높이만 잡아 레이아웃이 흔들리지 않게 한다.
  if (!tokens) return <div className={CHART_HEIGHT} aria-hidden />;

  return (
    <div className={CHART_HEIGHT}>
      <Bar
        aria-label="기능별 진행도 막대 차트"
        data={{
          labels: features.map((feature) => feature.label),
          datasets: [
            {
              label: "완료",
              data: features.map((feature) => feature.percentage),
              backgroundColor: tokens.series,
              // 값이 끝나는 쪽만 둥글게 하고 기준선 쪽은 각지게 둔다.
              borderRadius: 4,
              borderSkipped: "start",
              maxBarThickness: 24,
            },
            {
              // 진행률 0%인 기능도 행이 비어 보이지 않도록 남은 구간을 트랙으로 깔아둔다.
              label: "남은 작업",
              data: features.map((feature) => 100 - feature.percentage),
              backgroundColor: tokens.track,
              borderRadius: 4,
              borderSkipped: "end",
              maxBarThickness: 24,
            },
          ],
        }}
        options={{
          indexAxis: "y",
          maintainAspectRatio: false,
          scales: {
            x: {
              stacked: true,
              min: 0,
              max: 100,
              grid: { color: tokens.grid },
              border: { display: false },
              ticks: {
                color: tokens.text,
                stepSize: 25,
                callback: (value) => `${value}%`,
              },
            },
            y: {
              stacked: true,
              grid: { display: false },
              border: { display: false },
              ticks: { color: tokens.text },
            },
          },
          plugins: {
            // 계열이 하나뿐이라 범례는 제목과 중복된다.
            legend: { display: false },
            tooltip: {
              backgroundColor: tokens.surface,
              borderColor: tokens.grid,
              borderWidth: 1,
              titleColor: tokens.strongText,
              bodyColor: tokens.text,
              displayColors: false,
              // 트랙은 데이터가 아니므로 툴팁에서 제외한다.
              filter: (item) => item.datasetIndex === 0,
              callbacks: {
                label: (context) => `${context.parsed.x}% 완료`,
              },
            },
          },
        }}
      />
    </div>
  );
}
