import { describe, expect, it } from "vitest";
import {
  MAX_DRAFT_DOCUMENTS,
  filterDocuments,
  formatDocumentSize,
  skipReasonLabel,
  toggleDocument,
} from "@/lib/repository-documents";

const files = [
  { path: "CONTRIBUTING.md", size: 2048 },
  { path: "docs/plan.md", size: 1530 },
  { path: "notes/Meeting.txt", size: 400 },
];

describe("repository-documents", () => {
  it("최대 3개", () => {
    expect(MAX_DRAFT_DOCUMENTS).toBe(3);
  });

  it("찾기는 앞뒤 공백을 지우고 대소문자 없이 경로 일부로 찾는다", () => {
    expect(filterDocuments(files, "  meeting ").map((f) => f.path)).toEqual(["notes/Meeting.txt"]);
    expect(filterDocuments(files, "DOCS/").map((f) => f.path)).toEqual(["docs/plan.md"]);
    expect(filterDocuments(files, "   ")).toEqual(files);
  });

  it("크기는 1KB 미만이면 B, 아니면 소수 한 자리 KB(.0은 뺀다)", () => {
    expect(formatDocumentSize(400)).toBe("400B");
    expect(formatDocumentSize(1530)).toBe("1.5KB");
    expect(formatDocumentSize(2048)).toBe("2KB");
  });

  it("건너뛴 이유를 한국어로, 모르는 이유는 '읽지 못했어요'", () => {
    expect(skipReasonLabel("NOT_FOUND")).toBe("파일을 찾지 못했어요");
    expect(skipReasonLabel("NOT_FILE")).toBe("파일이 아니에요");
    expect(skipReasonLabel("TOO_LARGE")).toBe("200KB가 넘어요");
    expect(skipReasonLabel("NOT_TEXT")).toBe("글 파일로 읽지 못했어요");
    expect(skipReasonLabel("EMPTY")).toBe("내용이 비어 있어요");
    expect(skipReasonLabel("DUPLICATE_README")).toBe("README로 이미 읽은 파일이에요");
    expect(skipReasonLabel("COUNT_LIMIT")).toBe("읽지 못했어요");
  });

  it("고르기: 있으면 빼고, 없으면 끝에 더하고, 3개면 더하지 않는다", () => {
    expect(toggleDocument(["a", "b"], "a")).toEqual(["b"]);
    expect(toggleDocument(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleDocument(["a", "b", "c"], "d")).toEqual(["a", "b", "c"]);
    expect(toggleDocument(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
});
