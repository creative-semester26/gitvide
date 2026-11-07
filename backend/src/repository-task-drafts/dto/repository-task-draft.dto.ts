import type { RepositoryTaskDraft } from '../../ai/ai.service';
import type {
  RepositoryDraftAdjustments,
  RepositoryDraftSource,
  RepositoryTaskNode,
} from '../../ai/repository-task-draft';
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
