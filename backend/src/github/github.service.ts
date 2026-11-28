import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GithubLinkState, GithubLinkType } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import {
  GithubIssueAnalysisDto,
  GithubIssueAssigneeDto,
  GithubIssueDto,
  GithubIssueResponse,
  toGithubIssueAnalysisDto,
  toGithubIssueDto,
  toGithubUpdatedAt,
} from './dto/github-issue.dto';
import { GithubPullDto, GithubPullResponse, toGithubPullDto } from './dto/github-pull.dto';
import { GithubReadmeDto, GithubReadmeResponse, toGithubReadmeDto } from './dto/github-readme.dto';
import {
  ConnectedGithubRepositoryDto,
  ConnectGithubRepositoryDto,
  GithubRepositoryDto,
  GithubRepositoryResponse,
  toGithubRepositoryDto,
} from './dto/github-repository.dto';
import {
  checkTextFilePath,
  GithubTextFileDto,
  GithubTextFileError,
  GithubTextFileListDto,
  GithubTreeResponse,
  toContentsPath,
  toGithubTextFileDto,
  toGithubTextFileListDto,
} from './dto/github-text-file.dto';

const GITHUB_API_BASE_URL = 'https://api.github.com';
// GitHub REST API의 페이지당 최대값. Issue/PR/Repository 목록은 현재 이 크기의 첫 페이지까지만 조회한다.
const GITHUB_LIST_PER_PAGE = 100;
const GITHUB_API_VERSION = '2022-11-28';
// GitHub REST API는 User-Agent가 없는 요청을 거부하므로 auth 모듈과 같은 값을 보낸다
const GITHUB_USER_AGENT = 'creative-semester26-dashboard';
// ProjectsService.validateRepositoryFullName과 같은 규칙
const REPOSITORY_FULL_NAME_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
// 목록 조회 state 필터 허용값. 응답의 state와 같은 GithubLinkState 값을 쓴다.
const ISSUE_STATES = [GithubLinkState.OPEN, GithubLinkState.CLOSED] as const;
const PULL_STATES = [GithubLinkState.OPEN, GithubLinkState.CLOSED, GithubLinkState.MERGED] as const;

/** GitHub API의 state 파라미터로 변환한다. merged는 GitHub에서 closed에 포함된다. */
const toGithubStateQuery = (state: GithubLinkState | undefined): 'all' | 'open' | 'closed' => {
  if (!state) return 'all';
  return state === GithubLinkState.OPEN ? 'open' : 'closed';
};

/** GitHub 저장소 이름은 대소문자를 구분하지 않는다. */
const isSameFullName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export type GithubQuery =Record<string, string | number | boolean | undefined>;

/** 프로젝트에 연동된 저장소로 GitHub API를 호출하는 데 필요한 정보 */
export interface GithubRepositoryContext {
  owner: string;
  repo: string;
  fullName: string;
  accessToken: string;
}

/** 매핑된 Issue/PR 한 건의 현재 상태와 GitHub 쪽 마지막 활동 시각(updated_at) */
export interface GithubItemStatus {
  state: GithubLinkState;
  /** GitHub의 updated_at. 응답에 없거나 형식이 잘못되면 null */
  githubUpdatedAt: Date | null;
}

@Injectable()
export class GithubService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccess: ProjectAccessService,
    private readonly users: UsersService,
  ) {}

  /**
   * 프로젝트 멤버 권한 확인 → 연동 저장소 확인 → 요청자의 GitHub 토큰 조회를 한 번에 처리한다.
   * Issue/PR 조회 등 프로젝트 저장소 기반 API는 모두 이 메서드로 시작한다.
   */
  async getRepositoryContext(projectId: string, userId: string): Promise<GithubRepositoryContext> {
    await this.projectAccess.requireMember(projectId, userId);

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { repositoryFullName: true },
    });

    // requireMember 통과 직후 삭제된 경우까지 고려해 project 자체도 확인한다
    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    const fullName = project.repositoryFullName?.trim();
    const [owner, repo] = fullName ? fullName.split('/') : [];
    if (!fullName || !owner || !repo) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: '프로젝트에 연동된 GitHub 저장소가 없습니다. 프로젝트 설정에서 저장소를 연동해 주세요.',
      });
    }

    const accessToken = await this.users.getGithubAccessToken(userId);

    return { owner, repo, fullName, accessToken };
  }

  /**
   * 연동 저장소의 Issue 목록을 조회한다. state(OPEN/CLOSED)를 생략하면 모두 조회한다.
   * 현재는 최근 생성순 첫 페이지(최대 100개)만 가져오며, PR 항목은 제외한다.
   */
  async listIssues(projectId: string, userId: string, state?: unknown): Promise<GithubIssueDto[]> {
    const stateFilter = this.parseStateFilter(state, ISSUE_STATES);
    const context = await this.getRepositoryContext(projectId, userId);
    const items = await this.requestRepository<GithubIssueResponse[]>(context, '/issues', {
      state: toGithubStateQuery(stateFilter),
      per_page: GITHUB_LIST_PER_PAGE,
    });

    const issues = items.filter((item) => !item.pull_request).map(toGithubIssueDto);
    return this.mapAssigneeUserIds(projectId, issues);
  }

  /**
   * 연동 저장소의 PR 목록을 조회한다. state(OPEN/CLOSED/MERGED)를 생략하면 모두 조회한다.
   * Pulls API에는 merged 상태가 없어 CLOSED/MERGED는 closed로 조회한 뒤 merged_at으로 나눈다.
   * 이때 최근 닫힌 PR 100개 안에서 나누므로 결과가 100개보다 적을 수 있다.
   * Issue와 마찬가지로 현재는 최근 생성순 첫 페이지(최대 100개)만 가져온다.
   */
  async listPulls(projectId: string, userId: string, state?: unknown): Promise<GithubPullDto[]> {
    const stateFilter = this.parseStateFilter(state, PULL_STATES);
    const context = await this.getRepositoryContext(projectId, userId);
    const items = await this.requestRepository<GithubPullResponse[]>(context, '/pulls', {
      state: toGithubStateQuery(stateFilter),
      per_page: GITHUB_LIST_PER_PAGE,
    });

    const pulls = items
      .map(toGithubPullDto)
      .filter((pull) => !stateFilter || pull.state === stateFilter);
    return this.mapAssigneeUserIds(projectId, pulls);
  }

  /**
   * 연동 저장소에서 Issue 또는 PR 한 건을 조회해 현재 상태를 돌려준다. Task 매핑 등록 전에
   * 실제로 존재하는 항목인지 확인하는 용도다(권한·저장소 확인은 getRepositoryContext에서 끝난 상태).
   * - Issue로 요청했는데 PR이거나, PR로 요청했는데 Issue이면 GITHUB_ITEM_NOT_FOUND다.
   * - 다른 저장소로 이동(transfer)된 Issue는 GitHub이 새 저장소로 리다이렉트하므로 소속 저장소를 대조한다.
   */
  async getRepositoryItemState(
    context: GithubRepositoryContext,
    type: GithubLinkType,
    number: number,
  ): Promise<GithubLinkState> {
    return (await this.getRepositoryItemStatus(context, type, number)).state;
  }

  /**
   * getRepositoryItemState와 같은 요청·확인을 하고, 같은 응답에서 GitHub의 updated_at도 함께 돌려준다(11회차 B).
   * 동기화가 정체 판정용 GithubLink.githubUpdatedAt을 저장할 때 쓴다. GitHub 호출 횟수는 늘지 않는다.
   * updated_at이 없거나 형식이 잘못되면 githubUpdatedAt은 null이다.
   */
  async getRepositoryItemStatus(
    context: GithubRepositoryContext,
    type: GithubLinkType,
    number: number,
  ): Promise<GithubItemStatus> {
    const isIssue = type === GithubLinkType.ISSUE;
    const label = isIssue ? 'Issue' : 'PR';
    const repoPath = this.repositoryPath(context.owner, context.repo);
    const response = await this.fetchGithub(
      context.accessToken,
      `${repoPath}/${isIssue ? 'issues' : 'pulls'}/${number}`,
    );

    // GitHub은 항목이 없을 때와 저장소에 접근할 수 없을 때 모두 404로 응답한다(삭제된 Issue는 410).
    // 저장소를 조회해 접근 불가이면 기존 규칙(GITHUB_API_ERROR)으로, 접근 가능하면 항목 없음으로 구분한다.
    if (response.status === HttpStatus.NOT_FOUND || response.status === HttpStatus.GONE) {
      await this.request(context.accessToken, repoPath);
      throw this.itemNotFound(`연결된 저장소에서 ${label} #${number}을(를) 찾을 수 없습니다.`);
    }
    if (!response.ok) {
      throw this.toGithubApiException(response);
    }

    if (isIssue) {
      const issue = (await response.json()) as GithubIssueResponse;
      // Issues API는 PR 번호로 조회해도 200을 돌려준다
      if (issue.pull_request) {
        throw this.itemNotFound(`#${number}은(는) Issue가 아니라 PR입니다. PR로 매핑해 주세요.`);
      }
      const itemRepository = issue.repository_url?.split('/repos/')[1];
      await this.ensureSameRepository(context, itemRepository, label, number);
      return { state: toGithubIssueDto(issue).state, githubUpdatedAt: toGithubUpdatedAt(issue.updated_at) };
    }

    const pull = (await response.json()) as GithubPullResponse;
    await this.ensureSameRepository(context, pull.base?.repo?.full_name, label, number);
    return { state: toGithubPullDto(pull).state, githubUpdatedAt: toGithubUpdatedAt(pull.updated_at) };
  }

  /**
   * 저장소 분석용 README를 조회한다. README가 없으면 null이다.
   * 공개 API가 아니므로 권한·저장소·토큰 확인은 호출하는 쪽이 getRepositoryContext로 먼저 끝낸다.
   * - GitHub은 README가 없을 때와 저장소에 접근할 수 없을 때 모두 404로 응답한다.
   *   저장소를 조회해 접근 불가이면 기존 규칙(GITHUB_API_ERROR)으로, 접근 가능하면 README 없음(null)으로 구분한다.
   * - 너무 커서 base64 내용이 오지 않는 README도 읽을 수 없으므로 null이다.
   */
  async getReadme(context: GithubRepositoryContext): Promise<GithubReadmeDto | null> {
    const repoPath = this.repositoryPath(context.owner, context.repo);
    const response = await this.fetchGithub(context.accessToken, `${repoPath}/readme`);

    if (response.status === HttpStatus.NOT_FOUND) {
      await this.request(context.accessToken, repoPath);
      return null;
    }
    if (!response.ok) {
      throw this.toGithubApiException(response);
    }

    return toGithubReadmeDto((await response.json()) as GithubReadmeResponse);
  }

  /**
   * 저장소 분석용 열린 Issue 목록(본문 포함)을 조회한다. PR 항목은 제외한다.
   * GET /projects/:projectId/github/issues(listIssues) 응답 형식은 바꾸지 않도록 별도 메서드로 둔다.
   * listIssues와 같이 최근 생성순 첫 페이지(최대 100개)만 가져오며, PR을 거른 뒤라 100개보다 적을 수 있다.
   * 권한·저장소·토큰 확인은 호출하는 쪽이 getRepositoryContext로 먼저 끝낸다.
   */
  async listOpenIssuesForAnalysis(
    context: GithubRepositoryContext,
  ): Promise<GithubIssueAnalysisDto[]> {
    const items = await this.requestRepository<GithubIssueResponse[]>(context, '/issues', {
      state: 'open',
      per_page: GITHUB_LIST_PER_PAGE,
    });

    return items.filter((item) => !item.pull_request).map(toGithubIssueAnalysisDto);
  }

  /**
   * 저장소 분석에 고를 수 있는 .md/.txt 문서 목록(11회차 B). 기본 브랜치(HEAD)의 Git 트리 한 번으로 조회한다.
   * - 확장자로만 판단하고, 생성물·의존성 폴더와 민감한 이름, 200KB 초과 파일은 뺀다(checkTextFilePath).
   * - 얕은 경로부터 최대 200개. GitHub가 트리를 잘라 보냈으면 truncated: true.
   * - 커밋이 없는 빈 저장소(GitHub 409)는 빈 목록이다. 그 밖의 실패는 기존 규칙(GITHUB_API_ERROR)을 따른다.
   * 권한·저장소·토큰 확인은 호출하는 쪽이 getRepositoryContext로 먼저 끝낸다.
   */
  async listRepositoryTextFiles(context: GithubRepositoryContext): Promise<GithubTextFileListDto> {
    const repoPath = this.repositoryPath(context.owner, context.repo);
    const response = await this.fetchGithub(context.accessToken, `${repoPath}/git/trees/HEAD`, {
      recursive: 1,
    });

    if (response.status === HttpStatus.CONFLICT) {
      return { files: [], truncated: false, omittedFileCount: 0 };
    }
    if (!response.ok) {
      throw this.toGithubApiException(response);
    }

    return toGithubTextFileListDto((await response.json()) as GithubTreeResponse);
  }

  /**
   * 저장소 문서 하나를 UTF-8 텍스트로 읽는다(11회차 B). GET /repos/{owner}/{repo}/contents/{path}
   * - 경로가 잘못됐거나(INVALID_PATH·UNSUPPORTED_EXTENSION·EXCLUDED) GitHub에 없거나(NOT_FOUND),
   *   파일이 아니거나(NOT_FILE) 너무 크거나(TOO_LARGE) 텍스트가 아니면(NOT_TEXT) GithubTextFileError.
   *   잘못된 경로는 GitHub를 호출하지 않는다. 호출하는 쪽은 이 오류로 그 파일만 건너뛸 수 있다.
   * - 토큰 만료·권한·rate limit·5xx·연결 실패는 저장소 전체 문제라 기존 규칙(GITHUB_API_ERROR)으로 던진다.
   * 권한·저장소·토큰 확인은 호출하는 쪽이 getRepositoryContext로 먼저 끝낸다.
   */
  async getRepositoryTextFile(context: GithubRepositoryContext, path: string): Promise<GithubTextFileDto> {
    const invalid = checkTextFilePath(path);
    if (invalid) throw new GithubTextFileError(invalid, typeof path === 'string' ? path : '');

    const repoPath = this.repositoryPath(context.owner, context.repo);
    const response = await this.fetchGithub(context.accessToken, `${repoPath}/contents/${toContentsPath(path)}`);

    if (response.status === HttpStatus.NOT_FOUND) {
      throw new GithubTextFileError('NOT_FOUND', path);
    }
    if (!response.ok) {
      throw this.toGithubApiException(response);
    }

    return toGithubTextFileDto(path, await response.json());
  }

  /**
   * 로그인 사용자가 프로젝트에 연결할 수 있는 GitHub 저장소 목록을 조회한다.
   * 개인/협업/Organization 저장소(접근 가능한 private 포함)를 대상으로 하며,
   * 연결할 저장소를 고르는 용도라 프로젝트의 기존 연동 여부와 무관하게 동작한다(getRepositoryContext 미사용).
   * 실제 연결(PATCH /projects/:projectId)과 같은 권한 기준을 쓰기 위해 ADMIN 이상만 허용한다.
   * 현재는 최근 갱신순 첫 페이지(최대 100개)만 가져온다.
   */
  async listRepositories(projectId: string, userId: string): Promise<GithubRepositoryDto[]> {
    await this.projectAccess.requireAdmin(projectId, userId);
    return this.listUserRepositories(userId);
  }

  /**
   * GET /github/repos (12회차 팀원 A). 프로젝트 없이 로그인 사용자의 저장소 목록을 조회한다.
   * 새 프로젝트 만들기 1단계에서 프로젝트를 만들기 전에 레포를 고르는 데 쓴다.
   * 프로젝트 권한은 보지 않는다(본인 GitHub 토큰으로 본인이 볼 수 있는 저장소만 나온다).
   * 대상·정렬·개수는 listRepositories와 같다.
   */
  async listUserRepositories(userId: string): Promise<GithubRepositoryDto[]> {
    const accessToken = await this.users.getGithubAccessToken(userId);

    const repos = await this.request<GithubRepositoryResponse[]>(accessToken, '/user/repos', {
      affiliation: 'owner,collaborator,organization_member',
      sort: 'updated',
      per_page: GITHUB_LIST_PER_PAGE,
    });

    return repos.map(toGithubRepositoryDto);
  }

  /**
   * 요청자의 GitHub 토큰으로 저장소 접근을 검증한 뒤 프로젝트에 연결한다.
   * - 프로젝트 권한(OWNER/ADMIN)과 GitHub 저장소 권한(pull)을 각각 확인한다. 둘은 별개다.
   * - 입력값이 아니라 GitHub가 돌려준 정식 full_name을 저장한다(대소문자, 이름 변경 반영).
   * - 검증이 하나라도 실패하면 DB를 수정하지 않는다.
   * - 기존 연결 여부와 무관하게 동작한다(getRepositoryContext 미사용).
   */
  async connectRepository(
    projectId: string,
    input: ConnectGithubRepositoryDto | undefined,
    userId: string,
  ): Promise<ConnectedGithubRepositoryDto> {
    await this.projectAccess.requireAdmin(projectId, userId);
    const [owner, repo] = this.parseRepositoryFullName(input?.repositoryFullName);
    const accessToken = await this.users.getGithubAccessToken(userId);

    const response = await this.fetchGithub(accessToken, this.repositoryPath(owner, repo));
    if (!response.ok) {
      throw await this.toRepositoryConnectException(response);
    }

    const repository = toGithubRepositoryDto((await response.json()) as GithubRepositoryResponse);
    // 프로젝트 ADMIN이어도 GitHub에서 읽기 권한이 없으면 Issue/PR을 조회할 수 없다
    if (!repository.permissions.pull) {
      throw new ForbiddenException({
        errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE,
        message: 'GitHub 저장소의 읽기 권한이 없습니다.',
      });
    }

    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: { repositoryFullName: repository.fullName },
      select: { id: true, repositoryFullName: true },
    });

    return {
      projectId: project.id,
      repositoryFullName: repository.fullName,
      repository,
    };
  }

  /** 연동 저장소 하위 경로(예: '/issues')로 GET 요청한다. */
  async requestRepository<T>(
    context: GithubRepositoryContext,
    path: string,
    query?: GithubQuery,
  ): Promise<T> {
    const repoPath = this.repositoryPath(context.owner, context.repo);
    return this.request<T>(context.accessToken, `${repoPath}${path}`, query);
  }

  /** GitHub REST API 공통 GET 호출. 실패 응답은 프로젝트 예외 체계(GITHUB_API_ERROR)로 변환한다. */
  async request<T>(accessToken: string, path: string, query?: GithubQuery): Promise<T> {
    const response = await this.fetchGithub(accessToken, path, query);
    if (!response.ok) {
      throw this.toGithubApiException(response);
    }

    return (await response.json()) as T;
  }

  /**
   * 연동 저장소에 Issue를 만든다 (10회차 팀원 A, "Task에서 GitHub Issue 만들기").
   * 로그인 때 받은 `repo` 권한에 Issue 쓰기가 포함되어 있어 OAuth 권한 범위를 늘리지 않는다
   * (backend/docs/oauth-scope-review.md). 권한·저장소·토큰 확인은 호출하는 쪽이 getRepositoryContext로 먼저 끝낸다.
   * - 저장소 쓰기 권한이 없으면(GitHub 403·404) GITHUB_REPOSITORY_NOT_ACCESSIBLE
   * - 저장소에서 Issue 기능을 꺼 두었으면(410) GITHUB_API_ERROR
   */
  async createIssue(
    context: GithubRepositoryContext,
    input: { title: string; body: string },
  ): Promise<GithubIssueDto> {
    const response = await this.fetchGithub(
      context.accessToken,
      `${this.repositoryPath(context.owner, context.repo)}/issues`,
      undefined,
      { method: 'POST', body: input },
    );

    if (!response.ok) {
      const rateLimited = response.headers.get('x-ratelimit-remaining') === '0';
      if (response.status === HttpStatus.UNAUTHORIZED) {
        throw new ForbiddenException({
          errorCode: ErrorCode.GITHUB_TOKEN_INVALID,
          message: 'GitHub 인증 정보가 유효하지 않습니다(만료 또는 권한 철회). 다시 로그인해 주세요.',
        });
      }
      if (
        (response.status === HttpStatus.FORBIDDEN && !rateLimited) ||
        response.status === HttpStatus.NOT_FOUND
      ) {
        throw new ForbiddenException({
          errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE,
          message: '연결된 저장소에 Issue를 만들 권한이 없습니다. 저장소의 쓰기 권한을 확인해 주세요.',
        });
      }
      if (response.status === HttpStatus.GONE) {
        throw new BadRequestException({
          errorCode: ErrorCode.GITHUB_API_ERROR,
          message: '연결된 저장소에서 Issue 기능이 꺼져 있습니다. 저장소 설정에서 Issues를 켜 주세요.',
        });
      }
      if (response.status === HttpStatus.UNPROCESSABLE_ENTITY) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_ERROR,
          message: 'GitHub이 Issue 내용을 받아들이지 않았습니다. 제목과 본문을 확인해 주세요.',
        });
      }
      throw this.toGithubApiException(response);
    }

    return toGithubIssueDto((await response.json()) as GithubIssueResponse);
  }

  /** 생략하면 undefined(전체 조회). 허용 목록에 없는 값은 쿼리를 보내기 전에 400으로 거른다. */
  private parseStateFilter<T extends GithubLinkState>(
    value: unknown,
    allowed: readonly T[],
  ): T | undefined {
    if (value === undefined) return undefined;
    if (!allowed.includes(value as T)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: `state는 ${allowed.join(', ')} 중 하나여야 합니다.`,
      });
    }

    return value as T;
  }

  /**
   * GitHub assignee를 User.githubId 기준으로 프로젝트 소유자·멤버와 대조해 userId를 채운다.
   * 비멤버·미가입 사용자는 null로 남긴다. 목록 전체를 한 번의 쿼리로 조회한다.
   */
  private async mapAssigneeUserIds<T extends { assignees: GithubIssueAssigneeDto[] }>(
    projectId: string,
    items: T[],
  ): Promise<T[]> {
    const githubIds = [
      ...new Set(items.flatMap((item) => item.assignees.map((assignee) => assignee.githubId))),
    ];
    if (githubIds.length === 0) return items;

    // TasksService.validateAssignee와 같은 기준: ownerId이거나 Member인 사용자
    const users = await this.prisma.user.findMany({
      where: {
        githubId: { in: githubIds },
        OR: [{ ownedProjects: { some: { id: projectId } } }, { memberships: { some: { projectId } } }],
      },
      select: { id: true, githubId: true },
    });
    const userIdByGithubId = new Map(users.map((user) => [user.githubId, user.id]));

    return items.map((item) => ({
      ...item,
      assignees: item.assignees.map((assignee) => ({
        ...assignee,
        userId: userIdByGithubId.get(assignee.githubId) ?? null,
      })),
    }));
  }

  /**
   * 조회한 Issue/PR이 프로젝트 연동 저장소의 것인지 확인한다. 응답에 저장소 정보가 없으면 요청 경로를 믿는다.
   * 이름이 다르면 저장소 이름 변경(GitHub이 새 이름으로 리다이렉트)일 수 있어, 연동 저장소의
   * 현재 정식 이름과 한 번 더 비교한 뒤에도 다르면 다른 저장소로 이동된 항목으로 본다.
   */
  private async ensureSameRepository(
    context: GithubRepositoryContext,
    itemRepository: string | undefined,
    label: string,
    number: number,
  ): Promise<void> {
    if (!itemRepository || isSameFullName(itemRepository, context.fullName)) return;

    const repo = await this.request<GithubRepositoryResponse>(
      context.accessToken,
      this.repositoryPath(context.owner, context.repo),
    );
    if (isSameFullName(itemRepository, repo.full_name)) return;

    throw this.itemNotFound(
      `${label} #${number}은(는) 다른 저장소(${itemRepository})로 이동되어 매핑할 수 없습니다.`,
    );
  }

  private itemNotFound(message: string): NotFoundException {
    return new NotFoundException({ errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND, message });
  }

  private repositoryPath(owner: string, repo: string): string {
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  /** ProjectsService의 저장소 이름 규칙(owner/repository)과 같은 기준으로 검증한다 */
  private parseRepositoryFullName(value: unknown): [string, string] {
    const fullName = typeof value === 'string' ? value.trim() : '';
    if (!REPOSITORY_FULL_NAME_PATTERN.test(fullName)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '저장소 이름은 owner/repository 형식이어야 합니다.',
      });
    }

    const [owner, repo] = fullName.split('/');
    return [owner, repo];
  }

  /** 인증 헤더를 붙여 GitHub에 요청한다(기본 GET). 응답 상태 처리는 호출하는 쪽에서 한다. */
  private async fetchGithub(
    accessToken: string,
    path: string,
    query?: GithubQuery,
    init?: { method: 'POST'; body: unknown },
  ): Promise<Response> {
    const url = new URL(path, GITHUB_API_BASE_URL);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: init?.method ?? 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${accessToken}`,
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': GITHUB_USER_AGENT,
          ...(init ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(init ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch {
      // 네트워크 오류 등으로 GitHub에 닿지 못한 경우
      throw new BadGatewayException({
        errorCode: ErrorCode.GITHUB_API_ERROR,
        message: 'GitHub API에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      });
    }

    return response;
  }

  /**
   * 저장소 연결 실패를 프론트가 errorCode로 구분할 수 있게 세분화한다.
   * 기존 repos/issues/pulls 응답 계약을 바꾸지 않도록 저장소 연결에서만 사용하고,
   * 구분 대상이 아닌 실패(rate limit, 5xx 등)는 기존 toGithubApiException 규칙을 따른다.
   * 특정 Organization에 의존하지 않도록 GitHub 응답 헤더와 메시지만으로 판단한다.
   */
  private async toRepositoryConnectException(response: Response): Promise<HttpException> {
    const { status } = response;
    const rateLimited = response.headers.get('x-ratelimit-remaining') === '0';

    // 토큰 문제를 401로 내리면 프론트가 우리 서비스 토큰 재발급을 반복하므로 403으로 내린다
    if (status === HttpStatus.UNAUTHORIZED) {
      return new ForbiddenException({
        errorCode: ErrorCode.GITHUB_TOKEN_INVALID,
        message: 'GitHub 인증 정보가 유효하지 않습니다(만료 또는 권한 철회). 다시 로그인해 주세요.',
      });
    }

    if (status === HttpStatus.FORBIDDEN && !rateLimited) {
      // SAML SSO가 필요한 Organization은 X-GitHub-SSO: required; url=... 헤더를 붙인다
      if (response.headers.get('x-github-sso')?.startsWith('required')) {
        return new ForbiddenException({
          errorCode: ErrorCode.GITHUB_SSO_REQUIRED,
          message: '이 저장소의 Organization은 SSO 인증이 필요합니다. GitHub에서 SSO 인증 후 다시 시도해 주세요.',
        });
      }

      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (body?.message?.includes('OAuth App access restrictions')) {
        return new ForbiddenException({
          errorCode: ErrorCode.GITHUB_OAUTH_APP_RESTRICTED,
          message:
            '이 저장소의 Organization이 앱 접근을 제한하고 있습니다. Organization 관리자의 앱 승인이 필요합니다.',
        });
      }

      return new ForbiddenException({
        errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE,
        message: 'GitHub 저장소에 접근할 권한이 없습니다.',
      });
    }

    // GitHub은 권한 없는 비공개 저장소도 존재를 숨기기 위해 404로 응답한다
    if (status === HttpStatus.NOT_FOUND) {
      return new NotFoundException({
        errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE,
        message: 'GitHub 저장소를 찾을 수 없거나 접근 권한이 없습니다.',
      });
    }

    return this.toGithubApiException(response);
  }

  /**
   * GitHub 실패 응답을 상태별로 구분한다.
   * GitHub 토큰 문제(401)를 그대로 401로 내리면 프론트가 우리 서비스 토큰 재발급을 반복하므로
   * 403으로 내리고 메시지로 GitHub 재로그인을 안내한다.
   */
  private toGithubApiException(response: Response): HttpException {
    const { status } = response;
    const rateLimited =
      status === HttpStatus.TOO_MANY_REQUESTS ||
      (status === HttpStatus.FORBIDDEN && response.headers.get('x-ratelimit-remaining') === '0');

    if (rateLimited) {
      return new HttpException(
        {
          errorCode: ErrorCode.GITHUB_API_ERROR,
          message: 'GitHub API 호출 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (status === HttpStatus.UNAUTHORIZED) {
      return new ForbiddenException({
        errorCode: ErrorCode.GITHUB_API_ERROR,
        message: 'GitHub 인증이 만료되었습니다. 다시 로그인해 주세요.',
      });
    }

    if (status === HttpStatus.FORBIDDEN) {
      return new ForbiddenException({
        errorCode: ErrorCode.GITHUB_API_ERROR,
        message: 'GitHub 저장소에 접근할 권한이 없습니다.',
      });
    }

    // GitHub은 권한 없는 비공개 저장소도 존재를 숨기기 위해 404로 응답한다
    if (status === HttpStatus.NOT_FOUND) {
      return new NotFoundException({
        errorCode: ErrorCode.GITHUB_API_ERROR,
        message: 'GitHub 저장소를 찾을 수 없거나 접근 권한이 없습니다.',
      });
    }

    return new BadGatewayException({
      errorCode: ErrorCode.GITHUB_API_ERROR,
      message: 'GitHub API 요청에 실패했습니다.',
    });
  }
}
