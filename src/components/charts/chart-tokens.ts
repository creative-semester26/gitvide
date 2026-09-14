"use client";

import { useSyncExternalStore } from "react";
import type { TaskStatus } from "@/lib/mock-data";

/**
 * Chart.js는 canvas에 직접 그리기 때문에 CSS 변수를 색상 값으로 그대로 넘길 수 없다.
 * 팀원 D가 globals.css에 정의한 디자인 토큰을 런타임에 읽어 실제 색상 문자열로 변환한다.
 */
export type ChartTokens = {
  series: string;
  track: string;
  grid: string;
  text: string;
  strongText: string;
  surface: string;
  status: Record<TaskStatus, string>;
};

function token(styles: CSSStyleDeclaration, name: string, fallback: string) {
  return styles.getPropertyValue(name).trim() || fallback;
}

function readChartTokens(): ChartTokens {
  const styles = getComputedStyle(document.documentElement);

  return {
    series: token(styles, "--chart-1", "#4ade80"),
    track: token(styles, "--muted", "#141414"),
    grid: token(styles, "--border", "#1f2f23"),
    text: token(styles, "--muted-foreground", "#6b7280"),
    strongText: token(styles, "--foreground", "#ffffff"),
    surface: token(styles, "--card", "#0f0f0f"),
    status: {
      미시작: token(styles, "--muted-foreground", "#6b7280"),
      // '진행 중'에 해당하는 노란색은 아직 디자인 토큰에 없어 뱃지와 동일한 값을 직접 쓴다.
      // 토큰 추가를 팀원 D에게 요청해 둔 상태.
      "진행 중": "#facc15",
      완료: token(styles, "--chart-1", "#4ade80"),
    },
  };
}

// 현재 테마는 다크 하나뿐이라 토큰 값이 바뀌지 않으므로 한 번만 읽어 재사용한다.
let cachedTokens: ChartTokens | null = null;

function getTokensSnapshot() {
  cachedTokens ??= readChartTokens();
  return cachedTokens;
}

// 서버에는 CSS 변수를 읽을 DOM이 없다.
function getServerSnapshot(): ChartTokens | null {
  return null;
}

// 테마 전환이 생기면 이 구독에 변경 알림을 연결한다.
function subscribe() {
  return () => {};
}

/**
 * 토큰은 브라우저에서만 읽을 수 있다.
 * 서버 렌더링 시점에는 null을 돌려주고, 호출하는 쪽에서 자리만 잡아둔다.
 */
export function useChartTokens() {
  return useSyncExternalStore(subscribe, getTokensSnapshot, getServerSnapshot);
}
