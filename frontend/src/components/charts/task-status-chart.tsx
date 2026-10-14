"use client";

import { ArcElement, Chart, Tooltip } from "chart.js";
import { Doughnut } from "react-chartjs-2";
import { ListTree } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { TaskStatusBadge } from "@/components/status-badge";
import { useChartTokens } from "@/components/charts/chart-tokens";
import { TASK_STATUS_LABEL, type TaskStatus } from "@/lib/domains/task";

Chart.register(ArcElement, Tooltip);

// 완료 → 진행 중 → 미시작 순으로 그려 완료 비중이 12시 방향에서 시작하게 한다.
const STATUS_ORDER: TaskStatus[] = ["DONE", "IN_PROGRESS", "NOT_STARTED"];

const CHART_HEIGHT = "h-48";

export function TaskStatusChart({
  counts,
  emptyAction,
}: {
  counts: Record<TaskStatus, number>;
  /** 집계할 Task가 없을 때 빈 상태 안내에 함께 보여줄 다음 행동 버튼. */
  emptyAction?: React.ReactNode;
}) {
  const tokens = useChartTokens();
  const total = STATUS_ORDER.reduce((sum, status) => sum + counts[status], 0);

  if (total === 0) {
    return (
      <EmptyState
        icon={ListTree}
        size="compact"
        title="집계할 Task가 없어요"
        description="Task를 추가하면 상태 분포가 표시돼요"
        action={emptyAction}
      />
    );
  }

  if (!tokens) return <div className={CHART_HEIGHT} aria-hidden />;

  return (
    <div className="space-y-4">
      <div className={`relative ${CHART_HEIGHT}`}>
        <Doughnut
          aria-label="Task 상태 분포 도넛 차트"
          data={{
            labels: STATUS_ORDER.map((status) => TASK_STATUS_LABEL[status]),
            datasets: [
              {
                data: STATUS_ORDER.map((status) => counts[status]),
                backgroundColor: STATUS_ORDER.map(
                  (status) => tokens.status[status]
                ),
                // 조각 사이를 배경색으로 벌려 경계선 없이 구분한다.
                borderColor: tokens.surface,
                borderWidth: 2,
              },
            ],
          }}
          options={{
            cutout: "65%",
            maintainAspectRatio: false,
            plugins: {
              // 색상만으로 구분되지 않도록 아이콘이 포함된 자체 범례를 아래에 둔다.
              legend: { display: false },
              tooltip: {
                backgroundColor: tokens.surface,
                borderColor: tokens.grid,
                borderWidth: 1,
                titleColor: tokens.strongText,
                bodyColor: tokens.text,
                callbacks: {
                  label: (context) =>
                    `${context.parsed}개 (${Math.round(
                      (context.parsed / total) * 100
                    )}%)`,
                },
              },
            },
          }}
        />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold text-foreground">{total}</span>
          <span className="text-xs text-muted-foreground">전체 Task</span>
        </div>
      </div>

      <ul className="space-y-2">
        {STATUS_ORDER.map((status) => (
          <li key={status} className="flex items-center justify-between gap-2">
            <TaskStatusBadge status={status} />
            <span className="text-sm text-muted-foreground">
              {counts[status]}개 · {Math.round((counts[status] / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
