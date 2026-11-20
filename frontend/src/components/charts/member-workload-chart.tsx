"use client";

import { BarElement, CategoryScale, Chart, Legend, LinearScale, Tooltip } from "chart.js";
import { Bar } from "react-chartjs-2";
import { TriangleAlert, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { useChartTokens } from "@/components/charts/chart-tokens";
import { TASK_STATUS_LABEL, type TaskStatus } from "@/lib/domains/task";
import { WORKLOAD_OVERLOAD_RATIO, type MemberWorkload } from "@/lib/member-stats";

Chart.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend);

// 완료를 기준선 쪽에 둬서 막대 왼쪽부터 얼마나 끝냈는지 읽히게 한다.
const STATUS_ORDER: TaskStatus[] = ["DONE", "IN_PROGRESS", "NOT_STARTED"];

/**
 * 팀원별 업무량 차트(Plus 기능, 로드맵 10회차). 담당 리프 Task를 상태별로 한 막대에 쌓는다.
 * 평균보다 눈에 띄게 많이 맡은 팀원은 색이 아니라 이름 옆 표시와 아래 문장으로 알린다.
 */
export function MemberWorkloadChart({
  rows,
  emptyAction,
}: {
  rows: MemberWorkload[];
  emptyAction?: React.ReactNode;
}) {
  const tokens = useChartTokens();
  const height = `${Math.max(rows.length, 2) * 44 + 48}px`;

  if (rows.every((row) => row.total === 0)) {
    return (
      <EmptyState
        icon={Users}
        size="compact"
        title="담당자가 정해진 Task가 없어요"
        description="Task에 담당자를 지정하면 팀원별 업무량이 표시돼요"
        action={emptyAction}
      />
    );
  }

  const overloaded = rows.filter((row) => row.overloaded);

  return (
    <div className="space-y-3">
      {tokens ? (
        <div style={{ height }}>
          <Bar
            aria-label="팀원별 업무량 막대 차트"
            data={{
              labels: rows.map((row) => (row.overloaded ? `${row.name} ⚠ 많음` : row.name)),
              datasets: STATUS_ORDER.map((status) => ({
                label: TASK_STATUS_LABEL[status],
                data: rows.map((row) => row.counts[status]),
                backgroundColor: tokens.status[status],
                maxBarThickness: 24,
              })),
            }}
            options={{
              indexAxis: "y",
              maintainAspectRatio: false,
              scales: {
                x: {
                  stacked: true,
                  grid: { color: tokens.grid },
                  border: { display: false },
                  ticks: { color: tokens.text, precision: 0 },
                },
                y: {
                  stacked: true,
                  grid: { display: false },
                  border: { display: false },
                  ticks: { color: tokens.strongText },
                },
              },
              plugins: {
                legend: {
                  position: "bottom",
                  labels: { color: tokens.text, boxWidth: 12, boxHeight: 12 },
                },
                tooltip: {
                  backgroundColor: tokens.surface,
                  borderColor: tokens.grid,
                  borderWidth: 1,
                  titleColor: tokens.strongText,
                  bodyColor: tokens.text,
                  callbacks: {
                    label: (context) => `${context.dataset.label} ${context.parsed.x}개`,
                  },
                },
              },
            }}
          />
        </div>
      ) : (
        <div style={{ height }} aria-hidden />
      )}

      {overloaded.length > 0 ? (
        <ul className="space-y-1">
          {overloaded.map((row) => (
            <li key={row.memberId} className="flex items-center gap-2 text-sm text-foreground">
              <TriangleAlert className="h-4 w-4 shrink-0 text-warning" aria-hidden />
              <span>
                <strong>{row.name}</strong>님이 팀 평균의 {row.ratio}배({row.total}개)를 맡고 있어요.
                남은 {row.counts.NOT_STARTED + row.counts.IN_PROGRESS}개 중 일부를 나눌 수 있는지 확인해 보세요.
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          평균의 {WORKLOAD_OVERLOAD_RATIO}배 이상 맡은 팀원이 없어요.
        </p>
      )}
    </div>
  );
}
