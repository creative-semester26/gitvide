import type { RepositoryTaskDraft } from '../../ai/ai.service';
import type {
  RepositoryDocumentSkipReason,
  RepositoryDraftAdjustments,
  RepositoryDraftSource,
  RepositoryTaskNode,
} from '../../ai/repository-task-draft';
import type { GithubTextFileErrorReason } from '../../github/dto/github-text-file.dto';
import type { GithubIssueAnalysisDto } from '../../github/dto/github-issue.dto';
import type { GithubReadmeDto } from '../../github/dto/github-readme.dto';

/**
 * POST /projects/:projectId/repository-task-drafts 응답 (10주차, 프론트 팀원 C와 협의 전 초안).
 * DB에 저장하지 않은 초안이다. Task id·상태·담당자는 없다.
 */
export interface RepositoryTaskDraftResponseDto {
  /** 분석한 연결 저장소의 GitHub 정식 이름 */
  repositoryFullName: string;
  /** 분석에 쓴 README. 없거나 읽을 수 없었으면 null */
  readme: { path: string; htmlUrl: string | null } | null;
  tasks: RepositoryTaskDraftNodeDto[];
  /**
   * AI에 넘긴 열린 Issue(최대 50개, 최근 생성순). tasks의 issueNumbers는 이 목록의 번호만 쓴다.
   * mapped가 false인 Issue는 어떤 Task에도 연결되지 않았다.
   */
  issues: RepositoryTaskDraftIssueDto[];
  source: RepositoryDraftSource;
  adjustments: RepositoryDraftAdjustments;
  /**
   * 요청의 documentPaths로 고른 문서 중 AI에 넘긴 문서(요청 순서, 11회차 B).
   * documentPaths를 보내지 않았거나 빈 배열이면 이 필드와 skippedDocuments는 응답에 없다.
   */
  documents?: RepositoryTaskDraftDocumentDto[];
  /** 고른 문서 중 AI에 넘기지 못한 문서와 이유(요청 순서) */
  skippedDocuments?: RepositoryTaskDraftSkippedDocumentDto[];
}

export interface RepositoryTaskDraftDocumentDto {
  path: string;
  htmlUrl: string | null;
  /** 문서 앞부분만 넘겼으면 true(문서당 6,000자, 전체 15,000자) */
  truncated: boolean;
}

/**
 * 건너뛴 이유. 요청 검증(400)을 통과한 뒤 실제로 나올 수 있는 값은
 * GitHub 조회 단계의 NOT_FOUND(없음)·NOT_FILE(폴더·링크·서브모듈)·TOO_LARGE(200KB 초과)·NOT_TEXT(UTF-8 텍스트 아님)와
 * AI 입력 단계의 EMPTY(내용이 공백뿐)·DUPLICATE_README(README로 이미 분석)다.
 * 나머지 값(INVALID_PATH, COUNT_LIMIT, TOTAL_LIMIT 등)은 검증·현재 한도 값으로는 나오지 않지만 타입에는 남겨 둔다.
 */
export type RepositoryTaskDraftSkipReason = GithubTextFileErrorReason | RepositoryDocumentSkipReason;

export interface RepositoryTaskDraftSkippedDocumentDto {
  path: string;
  reason: RepositoryTaskDraftSkipReason;
}

/** GET /projects/:projectId/repository-task-drafts/documents 응답 (11회차 B) */
export interface RepositoryDocumentListResponseDto {
  /** 고를 수 있는 .md/.txt 문서. 얕은 경로부터 최대 200개, README로 쓰는 파일은 뺀다 */
  files: Array<{ path: string; size: number }>;
  /** GitHub가 저장소 트리를 잘라 보냈으면 true(목록에 없는 문서가 있을 수 있다) */
  truncated: boolean;
  /** 200개를 넘어 목록에서 뺀 문서 수 */
  omittedFileCount: number;
}

export type RepositoryTaskDraftNodeDto = RepositoryTaskNode;

export interface RepositoryTaskDraftIssueDto {
  number: number;
  title: string;
  htmlUrl: string;
  labels: string[];
  mapped: boolean;
}

const collectIssueNumbers = (nodes: RepositoryTaskNode[]): number[] =>
  nodes.flatMap((node) => [...node.issueNumbers, ...collectIssueNumbers(node.children)]);

export const toRepositoryTaskDraftResponseDto = (
  repositoryFullName: string,
  readme: GithubReadmeDto | null,
  fetchedIssues: GithubIssueAnalysisDto[],
  draft: RepositoryTaskDraft,
): RepositoryTaskDraftResponseDto => {
  const mapped = new Set(collectIssueNumbers(draft.tasks));
  // AI에 넘긴 Issue = 연결된 Issue + 연결되지 않은 Issue. 50개를 넘어 넘기지 않은 Issue는 응답에서 뺀다
  const analyzed = new Set([...mapped, ...draft.unmappedIssues.map((issue) => issue.number)]);

  const seen = new Set<number>();
  const issues = fetchedIssues
    .filter((issue) => {
      if (!analyzed.has(issue.number) || seen.has(issue.number)) return false;
      seen.add(issue.number);
      return true;
    })
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      htmlUrl: issue.htmlUrl,
      labels: issue.labels,
      mapped: mapped.has(issue.number),
    }));

  return {
    repositoryFullName,
    readme: draft.source.readmeIncluded && readme ? { path: readme.path, htmlUrl: readme.htmlUrl } : null,
    tasks: draft.tasks,
    issues,
    source: draft.source,
    adjustments: draft.adjustments,
  };
};
