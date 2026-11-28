import { ProjectDescriptionSkipReason } from '../../ai/project-description-draft';
import { GithubTextFileErrorReason } from '../../github/dto/github-text-file.dto';

/** 모델에 넘긴 README·문서. 앞부분만 넘겼으면 truncated: true(README 8,000자, 문서당 4,000자·전체 10,000자) */
export interface ProjectDescriptionSourceDocumentDto {
  path: string;
  htmlUrl: string | null;
  truncated: boolean;
}

/**
 * 고른 문서 중 모델에 넘기지 못한 문서와 이유.
 * GitHub 조회 단계: NOT_FOUND·NOT_FILE·TOO_LARGE·NOT_TEXT, AI 입력 단계: EMPTY·DUPLICATE_README·TOTAL_LIMIT
 */
export interface ProjectDescriptionSkippedDocumentDto {
  path: string;
  reason: GithubTextFileErrorReason | ProjectDescriptionSkipReason;
}

/** POST /projects/:projectId/description-drafts 응답 data. 저장하지 않은 초안이다 */
export interface ProjectDescriptionDraftResponseDto {
  repositoryFullName: string;
  /** 추천 프로젝트 이름. PATCH /projects/:projectId 의 name 검증(100자)을 그대로 통과한다 */
  name: string;
  /** 추천 프로젝트 설명. PATCH /projects/:projectId 의 description 검증(5,000자)을 그대로 통과한다 */
  description: string;
  readme: ProjectDescriptionSourceDocumentDto | null;
  documents: ProjectDescriptionSourceDocumentDto[];
  skippedDocuments: ProjectDescriptionSkippedDocumentDto[];
}
