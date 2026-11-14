import { describe, expect, it } from "vitest";
import { daysUntil, formatDueLabel } from "@/lib/due-date";

// 2026-11-14(현지 날짜) 기준
const today = new Date(2026, 10, 14, 23, 30);

describe("daysUntil", () => {
  it("남은 날을 날짜만 비교해 센다", () => {
    expect(daysUntil("2026-12-21", today)).toBe(37);
  });

  it("오늘이 마감일이면 0이다", () => {
    expect(daysUntil("2026-11-14", today)).toBe(0);
  });

  it("지난 마감일은 음수다", () => {
    expect(daysUntil("2026-11-11", today)).toBe(-3);
  });
});

describe("formatDueLabel", () => {
  it("남은 날은 D-n으로 보여 준다", () => {
    expect(formatDueLabel("2026-12-21", today)).toBe("D-37");
  });

  it("오늘이면 D-day다", () => {
    expect(formatDueLabel("2026-11-14", today)).toBe("D-day");
  });

  it("지났으면 n일 지남이다", () => {
    expect(formatDueLabel("2026-11-11", today)).toBe("3일 지남");
  });
});
