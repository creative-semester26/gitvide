import {
  BadGatewayException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import { GithubIssueDto, GithubIssueResponse, toGithubIssueDto } from './dto/github-issue.dto';
import { GithubPullDto, GithubPullResponse, toGithubPullDto } from './dto/github-pull.dto';
import {
  GithubRepositoryDto,
  GithubRepositoryResponse,
  toGithubRepositoryDto,
} from './dto/github-repository.dto';

const GITHUB_API_BASE_URL = 'https://api.github.com';
// GitHub REST API의 페이지당 최대값. Issue/PR/Repository 목록은 현재 이 크기의 첫 페이지까지만 조회한다.
const GITHUB_LIST_PER_PAGE = 100;
const GITHUB_API_VERSION = '2022-11-28';
// GitHub REST API는 User-Agent가 없는 요청을 거부하므로 auth 모듈과 같은 값을 보낸다
const GITHUB_USER_AGENT = 'creative-semester26-dashboard';

export type GithubQuery = Record<string, string | number | boolean | undefined>;

/** 프로젝트에 연동된 저장소로 GitHub API를 호출하는 데 필요한 정보 */
export interface GithubRepositoryContext {
  owner: string;
  repo: string;
  fullName: string;
  accessToken: string;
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
   * 연동 저장소의 Issue 목록(OPEN/CLOSED 모두)을 조회한다.
   * 현재는 최근 생성순 첫 페이지(최대 100개)만 가져오며, PR 항목은 제외한다.
   */
  async listIssues(projectId: string, userId: string): Promise<GithubIssueDto[]> {
    const context = await this.getRepositoryContext(projectId, userId);
    const items = await this.requestRepository<GithubIssueResponse[]>(context, '/issues', {
      state: 'all',
      per_page: GITHUB_LIST_PER_PAGE,
    });

    return items.filter((item) => !item.pull_request).map(toGithubIssueDto);
  }

  /**
   * 연동 저장소의 PR 목록(OPEN/CLOSED/MERGED 모두)을 조회한다.
   * Issue와 마찬가지로 현재는 최근 생성순 첫 페이지(최대 100개)만 가져온다.
   */
  async listPulls(projectId: string, userId: string): Promise<GithubPullDto[]> {
    const context = await this.getRepositoryContext(projectId, userId);
    const pulls = await this.requestRepository<GithubPullResponse[]>(context, '/pulls', {
      state: 'all',
      per_page: GITHUB_LIST_PER_PAGE,
    });

    return pulls.map(toGithubPullDto);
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
    const accessToken = await this.users.getGithubAccessToken(userId);

    const repos = await this.request<GithubRepositoryResponse[]>(accessToken, '/user/repos', {
      affiliation: 'owner,collaborator,organization_member',
      sort: 'updated',
      per_page: GITHUB_LIST_PER_PAGE,
    });

    return repos.map(toGithubRepositoryDto);
  }

  /** 연동 저장소 하위 경로(예: '/issues')로 GET 요청한다. */
  async requestRepository<T>(
    context: GithubRepositoryContext,
    path: string,
    query?: GithubQuery,
  ): Promise<T> {
    const repoPath = `/repos/${encodeURIComponent(context.owner)}/${encodeURIComponent(context.repo)}`;
    return this.request<T>(context.accessToken, `${repoPath}${path}`, query);
  }

  /** GitHub REST API 공통 GET 호출. 실패 응답은 프로젝트 예외 체계(GITHUB_API_ERROR)로 변환한다. */
  async request<T>(accessToken: string, path: string, query?: GithubQuery): Promise<T> {
    const url = new URL(path, GITHUB_API_BASE_URL);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${accessToken}`,
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': GITHUB_USER_AGENT,
        },
      });
    } catch {
      // 네트워크 오류 등으로 GitHub에 닿지 못한 경우
      throw new BadGatewayException({
        errorCode: ErrorCode.GITHUB_API_ERROR,
        message: 'GitHub API에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      });
    }

    if (!response.ok) {
      throw this.toGithubApiException(response);
    }

    return (await response.json()) as T;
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
