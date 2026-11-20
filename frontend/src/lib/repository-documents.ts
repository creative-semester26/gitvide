import type { RepositoryDocument } from "@/lib/domains/github";

/**
 * 레포 분해 초안에 함께 넘길 문서 고르기(설계: frontend/docs/specs/2026-11-20-member-d-finish-design.md).
 * 서버 계약은 docs/api/api-github.md "선택 문서 추가"·"저장소 문서 목록"(팀원 B 11회차).
 */

/** 서버가 받는 최대 문서 수 */
export const MAX_DRAFT_DOCUMENTS = 3;

export function filterDocuments(files: RepositoryDocument[], query: string): RepositoryDocument[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return files;
  return files.filter((file) => file.path.toLowerCase().includes(needle));
}

export function formatDocumentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  return `${Number((bytes / 1024).toFixed(1))}KB`;
}

const SKIP_REASONS: Record<string, string> = {
  NOT_FOUND: "파일을 찾지 못했어요",
  NOT_FILE: "파일이 아니에요",
  TOO_LARGE: "200KB가 넘어요",
  NOT_TEXT: "글 파일로 읽지 못했어요",
  EMPTY: "내용이 비어 있어요",
  DUPLICATE_README: "README로 이미 읽은 파일이에요",
};

/** skippedDocuments[].reason을 화면 문구로. 서버 타입에 있지만 지금은 안 나오는 값도 기본 문구로 받는다 */
export function skipReasonLabel(reason: string): string {
  return SKIP_REASONS[reason] ?? "읽지 못했어요";
}

/** 고른 순서를 지킨다(서버가 요청 순서대로 한도를 적용한다) */
export function toggleDocument(selected: string[], path: string): string[] {
  if (selected.includes(path)) return selected.filter((p) => p !== path);
  if (selected.length >= MAX_DRAFT_DOCUMENTS) return selected;
  return [...selected, path];
}
