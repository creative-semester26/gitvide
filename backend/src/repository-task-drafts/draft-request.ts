import { BadRequestException } from '@nestjs/common';
import { DOCUMENT_MAX_COUNT } from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { checkTextFilePath, GithubTextFileErrorReason } from '../github/dto/github-text-file.dto';

/**
 * POST /projects/:projectId/repository-task-drafts 요청 본문 검증 (11회차 B, 선택 문서).
 * 본문은 원래 받지 않았다. 본문이 없거나 객체가 아니거나 documentPaths가 없으면(null 포함) 빈 배열 =
 * 문서 기능 이전과 같은 요청이다. documentPaths 외의 필드는 지금처럼 무시한다.
 *
 * documentPaths 규칙(하나라도 어기면 400 VALIDATION_ERROR, GitHub·AI 호출 전):
 * - 문자열 배열. 같은 경로는 하나로 합친 뒤 DOCUMENT_MAX_COUNT(3)개 이하
 * - 경로마다 GithubService.getRepositoryTextFile과 같은 기준(checkTextFilePath): .md/.txt, 상대 경로,
 *   .. · 백슬래시 · 빈 단계 · 제어문자 금지, 생성물 폴더·민감한 이름 금지
 * - 앞뒤 공백 금지(GitHub 경로를 그대로 보내야 하므로 고쳐 쓰지 않는다)
 */
export function parseDocumentPaths(body: unknown): string[] {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return [];
  const raw = (body as { documentPaths?: unknown }).documentPaths;
  if (raw === undefined || raw === null) return [];

  if (!Array.isArray(raw)) {
    throw invalid('documentPaths는 문서 경로 문자열 배열이어야 합니다.');
  }
  if (raw.some((path) => typeof path !== 'string')) {
    throw invalid('documentPaths에는 문서 경로 문자열만 넣을 수 있습니다.');
  }

  const paths = [...new Set(raw as string[])];
  if (paths.length > DOCUMENT_MAX_COUNT) {
    throw invalid(`분석에 추가할 문서는 최대 ${DOCUMENT_MAX_COUNT}개까지 고를 수 있습니다.`);
  }
  for (const path of paths) {
    const reason = path !== path.trim() ? 'INVALID_PATH' : checkTextFilePath(path);
    if (reason) throw invalid(PATH_MESSAGES[reason] ?? PATH_MESSAGES.INVALID_PATH!);
  }
  return paths;
}

const PATH_MESSAGES: Partial<Record<GithubTextFileErrorReason, string>> = {
  INVALID_PATH: '문서 경로 형식이 올바르지 않습니다. 저장소 문서 목록에서 다시 골라 주세요.',
  UNSUPPORTED_EXTENSION: '.md 또는 .txt 문서만 분석에 추가할 수 있습니다.',
  EXCLUDED: '이 문서는 분석에 추가할 수 없습니다. 저장소 문서 목록에서 다시 골라 주세요.',
};

const invalid = (message: string) =>
  new BadRequestException({ errorCode: ErrorCode.VALIDATION_ERROR, message });
