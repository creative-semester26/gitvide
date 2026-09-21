import { describe, expect, it } from "vitest";
import { describePartialFailure, splitSettled } from "@/lib/bulk-result";

describe("splitSettled", () => {
  it("성공과 실패를 나눈다", () => {
    const { created, errors } = splitSettled<number>([
      { status: "fulfilled", value: 1 },
      { status: "rejected", reason: new Error("boom") },
      { status: "fulfilled", value: 3 },
    ]);

    expect(created).toEqual([1, 3]);
    expect(errors).toHaveLength(1);
  });

  it("빈 결과도 처리한다", () => {
    expect(splitSettled([])).toEqual({ created: [], errors: [] });
  });
});

describe("describePartialFailure", () => {
  it("전부 성공하면 안내가 없다", () => {
    expect(describePartialFailure(3, 0)).toBeNull();
  });

  it("일부만 실패하면 성공 건수를 함께 알린다", () => {
    expect(describePartialFailure(2, 1)).toBe(
      "3개 중 2개만 추가했어요. 실패한 1개는 다시 시도해주세요"
    );
  });

  it("전부 실패하면 실패만 알린다", () => {
    expect(describePartialFailure(0, 2)).toBe("Task 2개를 추가하지 못했어요");
  });
});
