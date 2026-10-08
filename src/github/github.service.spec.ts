import { ForbiddenException, HttpException } from '@nestjs/common';
import { MemberRole } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import { GithubIssueResponse } from './dto/github-issue.dto';
import { GithubPullResponse } from './dto/github-pull.dto';
import { GithubRepositoryResponse } from './dto/github-repository.dto';
import { GithubService } from './github.service';

const issueFixture = (overrides: Partial<GithubIssueResponse> = {}): GithubIssueResponse => ({
  number: 1,
  title: '로그인 버그 수정',
  state: 'open',
  html_url: 'https://github.com/creative-semester26/backend/issues/1',
  assignees: [],
  ...overrides,
});

const pullFixture = (overrides: Partial<GithubPullResponse> = {}): GithubPullResponse => ({
  number: 10,
  title: 'feat: add GitHub issue list API',
  state: 'open',
  html_url: 'https://github.com/creative-semester26/backend/pull/10',
  assignees: [],
  merged_at: null,
  ...overrides,
});

const repositoryFixture = (
  overrides: Partial<GithubRepositoryResponse> = {},
): GithubRepositoryResponse => ({
  id: 1001,
  name: 'my-notes',
  full_name: 'dahye-iris/my-notes',
  private: false,
  html_url: 'https://github.com/dahye-iris/my-notes',
  owner: { id: 201, login: 'dahye-iris', avatar_url: 'https://avatars.githubusercontent.com/u/201' },
  permissions: { admin: true, push: true, pull: true },
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** 발생한 HttpException의 상태 코드와 errorCode만 뽑아 비교한다 */
const httpErrorOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpException);
  const exception = error as HttpException;
  return {
    status: exception.getStatus(),
    errorCode: (exception.getResponse() as { errorCode?: string }).errorCode,
  };
};

describe('GithubService', () => {
  let prisma: { project: { findUnique: jest.Mock } };
  let projectAccess: { requireMember: jest.Mock; requireAdmin: jest.Mock };
  let users: { getGithubAccessToken: jest.Mock };
  let fetchMock: jest.SpyInstance;
  let service: GithubService;

  beforeEach(() => {
    prisma = {
      project: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ repositoryFullName: 'creative-semester26/backend' }),
      },
    };
    projectAccess = {
      requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
    };
    users = { getGithubAccessToken: jest.fn().mockResolvedValue('gho_secret') };
    fetchMock = jest.spyOn(global, 'fetch');
    service = new GithubService(
      prisma as unknown as PrismaService,
      projectAccess as unknown as ProjectAccessService,
      users as unknown as UsersService,
    );
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  describe('listIssues', () => {
    it('연동 저장소의 Issue를 OPEN/CLOSED 모두 조회해 응답 형태로 변환한다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          issueFixture({
            assignees: [
              { id: 101, login: 'gayeong', avatar_url: 'https://avatars.githubusercontent.com/u/101' },
            ],
          }),
          issueFixture({
            number: 2,
            title: '배포 스크립트 정리',
            state: 'closed',
            html_url: 'https://github.com/creative-semester26/backend/issues/2',
            assignees: null,
          }),
        ]),
      );

      const issues = await service.listIssues('project-1', 'user-1');

      expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-1');

      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.toString()).toBe(
        'https://api.github.com/repos/creative-semester26/backend/issues?state=all&per_page=100',
      );
      expect(init.headers).toMatchObject({
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer gho_secret',
        'X-GitHub-Api-Version': '2022-11-28',
      });

      expect(issues).toEqual([
        {
          number: 1,
          title: '로그인 버그 수정',
          state: 'OPEN',
          htmlUrl: 'https://github.com/creative-semester26/backend/issues/1',
          assignees: [
            {
              githubId: '101',
              githubLogin: 'gayeong',
              profileUrl: 'https://avatars.githubusercontent.com/u/101',
            },
          ],
        },
        {
          number: 2,
          title: '배포 스크립트 정리',
          state: 'CLOSED',
          htmlUrl: 'https://github.com/creative-semester26/backend/issues/2',
          assignees: [],
        },
      ]);
    });

    it('Issues API 응답에 섞인 PR(pull_request 필드 보유)은 제외한다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          issueFixture({ number: 1 }),
          issueFixture({
            number: 2,
            title: 'feat: add GitHub API client',
            html_url: 'https://github.com/creative-semester26/backend/pull/2',
            pull_request: { url: 'https://api.github.com/repos/creative-semester26/backend/pulls/2' },
          }),
          issueFixture({ number: 3 }),
        ]),
      );

      const issues = await service.listIssues('project-1', 'user-1');

      expect(issues.map((issue) => issue.number)).toEqual([1, 3]);
    });

    it('권한 확인에 실패하면 GitHub API를 호출하지 않는다', async () => {
      projectAccess.requireMember.mockRejectedValue(new Error('denied'));

      await expect(service.listIssues('project-1', 'user-1')).rejects.toThrow('denied');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('listPulls', () => {
    it('연동 저장소의 Pulls API를 state=all, per_page=100으로 호출한다', async () => {
      fetchMock.mockResolvedValue(jsonResponse([]));

      await service.listPulls('project-1', 'user-1');

      expect(projectAccess.requireMember).toHaveBeenCalledWith('project-1', 'user-1');
      expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-1');

      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.toString()).toBe(
        'https://api.github.com/repos/creative-semester26/backend/pulls?state=all&per_page=100',
      );
      expect(init.headers).toMatchObject({
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer gho_secret',
        'X-GitHub-Api-Version': '2022-11-28',
      });
    });

    it('open은 OPEN, merge 안 된 closed는 CLOSED, merge된 PR은 MERGED로 변환한다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          pullFixture({ number: 1, state: 'open' }),
          pullFixture({ number: 2, state: 'closed', merged_at: null }),
          pullFixture({ number: 3, state: 'closed', merged_at: '2026-10-01T00:00:00Z' }),
        ]),
      );

      const pulls = await service.listPulls('project-1', 'user-1');

      expect(pulls.map(({ number, state }) => ({ number, state }))).toEqual([
        { number: 1, state: 'OPEN' },
        { number: 2, state: 'CLOSED' },
        { number: 3, state: 'MERGED' },
      ]);
    });

    it('PR 정보와 assignee를 Issue와 같은 형태로 변환한다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          pullFixture({
            assignees: [
              { id: 101, login: 'gayeong', avatar_url: 'https://avatars.githubusercontent.com/u/101' },
            ],
          }),
          pullFixture({ number: 2, assignees: null }),
        ]),
      );

      const pulls = await service.listPulls('project-1', 'user-1');

      expect(pulls[0]).toEqual({
        number: 10,
        title: 'feat: add GitHub issue list API',
        state: 'OPEN',
        htmlUrl: 'https://github.com/creative-semester26/backend/pull/10',
        assignees: [
          {
            githubId: '101',
            githubLogin: 'gayeong',
            profileUrl: 'https://avatars.githubusercontent.com/u/101',
          },
        ],
      });
      expect(pulls[1].assignees).toEqual([]);
    });

    it('권한 확인에 실패하면 GitHub API를 호출하지 않는다', async () => {
      projectAccess.requireMember.mockRejectedValue(new Error('denied'));

      await expect(service.listPulls('project-1', 'user-1')).rejects.toThrow('denied');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('listRepositories', () => {
    it('GitHub /user/repos를 affiliation, sort=updated, per_page=100으로 호출한다', async () => {
      fetchMock.mockResolvedValue(jsonResponse([]));

      await service.listRepositories('project-1', 'user-1');

      expect(projectAccess.requireAdmin).toHaveBeenCalledWith('project-1', 'user-1');
      expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-1');

      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.origin + url.pathname).toBe('https://api.github.com/user/repos');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        affiliation: 'owner,collaborator,organization_member',
        sort: 'updated',
        per_page: '100',
      });
      expect(init.headers).toMatchObject({
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer gho_secret',
        'X-GitHub-Api-Version': '2022-11-28',
      });
    });

    it('개인/private/Organization 저장소를 응답 형태로 변환한다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          repositoryFixture(),
          repositoryFixture({
            id: 1002,
            name: 'secret-diary',
            full_name: 'dahye-iris/secret-diary',
            private: true,
            html_url: 'https://github.com/dahye-iris/secret-diary',
          }),
          repositoryFixture({
            id: 1003,
            name: 'backend',
            full_name: 'creative-semester26/backend',
            private: true,
            html_url: 'https://github.com/creative-semester26/backend',
            owner: {
              id: 301,
              login: 'creative-semester26',
              avatar_url: 'https://avatars.githubusercontent.com/u/301',
            },
            permissions: { admin: false, push: true, pull: true },
          }),
        ]),
      );

      const repos = await service.listRepositories('project-1', 'user-1');

      expect(repos).toEqual([
        {
          githubId: '1001',
          name: 'my-notes',
          fullName: 'dahye-iris/my-notes',
          private: false,
          htmlUrl: 'https://github.com/dahye-iris/my-notes',
          owner: {
            githubId: '201',
            githubLogin: 'dahye-iris',
            profileUrl: 'https://avatars.githubusercontent.com/u/201',
          },
          permissions: { admin: true, push: true, pull: true },
        },
        {
          githubId: '1002',
          name: 'secret-diary',
          fullName: 'dahye-iris/secret-diary',
          private: true,
          htmlUrl: 'https://github.com/dahye-iris/secret-diary',
          owner: {
            githubId: '201',
            githubLogin: 'dahye-iris',
            profileUrl: 'https://avatars.githubusercontent.com/u/201',
          },
          permissions: { admin: true, push: true, pull: true },
        },
        {
          githubId: '1003',
          name: 'backend',
          fullName: 'creative-semester26/backend',
          private: true,
          htmlUrl: 'https://github.com/creative-semester26/backend',
          owner: {
            githubId: '301',
            githubLogin: 'creative-semester26',
            profileUrl: 'https://avatars.githubusercontent.com/u/301',
          },
          permissions: { admin: false, push: true, pull: true },
        },
      ]);
    });

    it('permissions가 없는 응답은 모두 false로 채운다', async () => {
      fetchMock.mockResolvedValue(jsonResponse([repositoryFixture({ permissions: undefined })]));

      const [repo] = await service.listRepositories('project-1', 'user-1');

      expect(repo.permissions).toEqual({ admin: false, push: false, pull: false });
    });

    it('ADMIN 권한이 없으면 토큰 조회와 GitHub API 호출 없이 차단한다', async () => {
      projectAccess.requireAdmin.mockRejectedValue(
        new ForbiddenException({
          errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
          message: '프로젝트 관리자 권한이 필요합니다.',
        }),
      );

      await expect(httpErrorOf(service.listRepositories('project-1', 'user-1'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(users.getGithubAccessToken).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('저장소가 아직 연결되지 않은 프로젝트에서도 목록을 조회할 수 있다', async () => {
      prisma.project.findUnique.mockResolvedValue({ repositoryFullName: null });
      fetchMock.mockResolvedValue(jsonResponse([repositoryFixture()]));

      const repos = await service.listRepositories('project-1', 'user-1');

      expect(repos.map((repo) => repo.fullName)).toEqual(['dahye-iris/my-notes']);
      // 연동 저장소 조회(getRepositoryContext)를 거치지 않는다
      expect(prisma.project.findUnique).not.toHaveBeenCalled();
    });

    it('GitHub 토큰이 만료되면(401) 기존 규칙대로 403 GITHUB_API_ERROR로 변환한다', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ message: 'Bad credentials' }, 401));

      await expect(httpErrorOf(service.listRepositories('project-1', 'user-1'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
    });

    it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR로 변환한다', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      await expect(httpErrorOf(service.listRepositories('project-1', 'user-1'))).resolves.toEqual({
        status: 502,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
    });
  });
});
