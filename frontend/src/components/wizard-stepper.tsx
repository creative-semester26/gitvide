import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type WizardStep = { label: string; description?: string };

/**
 * 여러 단계로 나뉜 흐름의 진행선(①━②━③). 새 프로젝트 만들기 마법사가 쓴다.
 * - 지난 단계는 체크 아이콘, 현재 단계는 강조 테두리, 남은 단계는 흐린 숫자로 그린다.
 *   상태를 색만으로 구분하지 않도록 아이콘·aria-current·스크린리더용 문구("완료", "현재 단계")를 함께 둔다.
 * - 화면이 좁으면 단계 설명은 숨기고 이름만 보인다.
 */
export function WizardStepper({ steps, current }: { steps: WizardStep[]; current: number }) {
  return (
    <ol aria-label="진행 단계" className="flex w-full items-start">
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        const last = index === steps.length - 1;
        return (
          <li
            key={step.label}
            aria-current={active ? "step" : undefined}
            // 모든 단계를 같은 폭(flex-1)으로 둔다. 이어지는 선은 자기 칸 너비만큼 그려져 다음 칸의 가운데(원)에서
            // 끝나므로, 마지막 칸만 좁히면 선이 마지막 원을 지나 화면 밖까지 뻗는다(390px에서 확인).
            className="relative flex flex-1 flex-col items-center text-center"
          >
            {/* 다음 단계로 이어지는 선. 원의 가운데 높이(h-8의 절반)에 맞춘다 */}
            {!last && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-4 left-1/2 h-0.5 w-full -translate-y-1/2",
                  done ? "bg-primary" : "bg-border"
                )}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-semibold",
                done && "border-primary bg-primary text-primary-foreground",
                active && "border-primary bg-background text-primary",
                !done && !active && "border-border bg-background text-muted-foreground"
              )}
            >
              {done ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
            </span>
            <span
              className={cn(
                "mt-2 px-1 text-xs font-medium sm:text-sm",
                active ? "text-foreground" : "text-muted-foreground"
              )}
            >
              {step.label}
              <span className="sr-only">{done ? " (완료)" : active ? " (현재 단계)" : ""}</span>
            </span>
            {step.description && (
              <span className="mt-0.5 hidden px-2 text-xs text-muted-foreground sm:block">
                {step.description}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
