"use client";

import { useSyncExternalStore } from "react";
import type { TaskStatus } from "@/lib/domains/task";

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
      NOT_STARTED: token(styles, "--muted-foreground", "#6b7280"),
      IN_PROGRESS: token(styles, "--warning", "#facc15"),
      DONE: token(styles, "--chart-1", "#4ade80"),
    },
  };
}

// 테마가 바뀔 때만 다시 읽는다. 같은 객체를 돌려줘야 useSyncExternalStore가 불필요하게 다시 그리지 않는다.
let cachedTokens: ChartTokens | null = null;

function getTokensSnapshot() {
  cachedTokens ??= readChartTokens();
  return cachedTokens;
}

// 서버에는 CSS 변수를 읽을 DOM이 없다.
function getServerSnapshot(): ChartTokens | null {
  return null;
}

// 테마 전환은 next-themes가 <html>의 class(dark)를 바꾸는 것으로 일어난다.
// 그 변화를 지켜보다가 캐시를 비우고 차트에 다시 그리라고 알린다.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(() => {
    cachedTokens = null;
    onChange();
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
  return () => observer.disconnect();
}

/**
 * 토큰은 브라우저에서만 읽을 수 있다.
 * 서버 렌더링 시점에는 null을 돌려주고, 호출하는 쪽에서 자리만 잡아둔다.
 */
export function useChartTokens() {
  return useSyncExternalStore(subscribe, getTokensSnapshot, getServerSnapshot);
}
