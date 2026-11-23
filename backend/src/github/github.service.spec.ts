import { ForbiddenException, HttpException } from '@nestjs/common';
import { GithubLinkState, GithubLinkType, MemberRole } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import { GithubIssueResponse } from './dto/github-issue.dto';
import { GithubPullResponse } from './dto/github-pull.dto';
import { GithubRepositoryResponse } from './dto/github-repository.dto';
import {
  checkTextFilePath,
  GithubTextFileError,
  TEXT_FILE_LIST_MAX_COUNT,
  TEXT_FILE_MAX_BYTES,
  TEXT_FILE_PATH_MAX_LENGTH,
} from './dto/github-text-file.dto';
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

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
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
  let prisma: {
    project: { findUnique: jest.Mock; update: jest.Mock };
    user: { findMany: jest.Mock };
  };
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
        update: jest.fn(({ where, data }) =>
          Promise.resolve({ id: where.id, repositoryFullName: data.repositoryFullName }),
        ),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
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
              userId: null,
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
            userId: null,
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

  describe('Issue/PR state 필터', () => {
    const requestedUrl = () => (fetchMock.mock.calls[0] as [URL])[0].toString();

    it.each([
      ['OPEN', 'open'],
      ['CLOSED', 'closed'],
    ])('Issue state=%s는 GitHub에 state=%s로 요청한다', async (state, githubState) => {
      fetchMock.mockResolvedValue(jsonResponse([]));

      await service.listIssues('project-1', 'user-1', state);

      expect(requestedUrl()).toBe(
        `https://api.github.com/repos/creative-semester26/backend/issues?state=${githubState}&per_page=100`,
      );
    });

    it.each([
      ['OPEN', 'open'],
      ['CLOSED', 'closed'],
      ['MERGED', 'closed'],
    ])('PR state=%s는 GitHub에 state=%s로 요청한다', async (state, githubState) => {
      fetchMock.mockResolvedValue(jsonResponse([]));

      await service.listPulls('project-1', 'user-1', state);

      expect(requestedUrl()).toBe(
        `https://api.github.com/repos/creative-semester26/backend/pulls?state=${githubState}&per_page=100`,
      );
    });

    it.each([
      ['MERGED', [3]],
      ['CLOSED', [2]],
    ])('PR state=%s는 closed PR을 merged_at으로 나눠 반환한다', async (state, numbers) => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          pullFixture({ number: 2, state: 'closed', merged_at: null }),
          pullFixture({ number: 3, state: 'closed', merged_at: '2026-10-01T00:00:00Z' }),
        ]),
      );

      const pulls = await service.listPulls('project-1', 'user-1', state);

      expect(pulls.map((pull) => pull.number)).toEqual(numbers);
    });

    it.each([
      ['Issue에 MERGED', 'issues', 'MERGED'],
      ['소문자', 'issues', 'open'],
      ['빈 문자열', 'pulls', ''],
      ['지원하지 않는 값', 'pulls', 'DRAFT'],
      ['배열(state 중복 지정)', 'pulls', ['OPEN', 'CLOSED']],
    ])('%s는 GitHub·DB 조회 없이 400 VALIDATION_ERROR로 처리한다', async (_, target, state) => {
      const promise =
        target === 'issues'
          ? service.listIssues('project-1', 'user-1', state)
          : service.listPulls('project-1', 'user-1', state);

      await expect(httpErrorOf(promise)).resolves.toEqual({
        status: 400,
        errorCode: ErrorCode.VALIDATION_ERROR,
      });
      expect(projectAccess.requireMember).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('assignee 담당자 매핑', () => {
    const assignee = (id: number, login: string) => ({
      id,
      login,
      avatar_url: `https://avatars.githubusercontent.com/u/${id}`,
    });

    it('User.githubId가 일치하는 프로젝트 소유자·멤버만 userId로 매핑하고 나머지는 null이다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          issueFixture({ number: 1, assignees: [assignee(101, 'member'), assignee(102, 'outsider')] }),
          issueFixture({ number: 2, assignees: [assignee(101, 'member')] }),
        ]),
      );
      // 102는 미가입이거나 프로젝트 멤버가 아니어서 쿼리 결과에 없다
      prisma.user.findMany.mockResolvedValue([{ id: 'user-101', githubId: '101' }]);

      const issues = await service.listIssues('project-1', 'user-1');

      expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          githubId: { in: ['101', '102'] },
          OR: [
            { ownedProjects: { some: { id: 'project-1' } } },
            { memberships: { some: { projectId: 'project-1' } } },
          ],
        },
        select: { id: true, githubId: true },
      });
      expect(issues[0].assignees.map(({ githubId, userId }) => ({ githubId, userId }))).toEqual([
        { githubId: '101', userId: 'user-101' },
        { githubId: '102', userId: null },
      ]);
      expect(issues[1].assignees[0].userId).toBe('user-101');
    });

    it('PR assignee도 같은 기준으로 매핑한다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([pullFixture({ assignees: [assignee(101, 'member')] })]),
      );
      prisma.user.findMany.mockResolvedValue([{ id: 'user-101', githubId: '101' }]);

      const pulls = await service.listPulls('project-1', 'user-1');

      expect(pulls[0].assignees).toEqual([
        {
          githubId: '101',
          githubLogin: 'member',
          profileUrl: 'https://avatars.githubusercontent.com/u/101',
          userId: 'user-101',
        },
      ]);
    });

    it('assignee가 하나도 없으면 사용자 DB를 조회하지 않는다', async () => {
      fetchMock.mockResolvedValue(jsonResponse([issueFixture(), issueFixture({ number: 2 })]));

      await service.listIssues('project-1', 'user-1');

      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    it('저장소 owner 응답에는 userId를 추가하지 않는다', async () => {
      fetchMock.mockResolvedValue(jsonResponse([repositoryFixture()]));

      const [repository] = await service.listRepositories('project-1', 'user-1');

      expect(repository.owner).not.toHaveProperty('userId');
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });
  });

  describe('listUserRepositories (GET /github/repos)', () => {
    it('프로젝트 권한 확인 없이 사용자 토큰으로 /user/repos를 같은 조건으로 호출한다', async () => {
      fetchMock.mockResolvedValue(jsonResponse([repositoryFixture()]));

      const repos = await service.listUserRepositories('user-1');

      expect(projectAccess.requireAdmin).not.toHaveBeenCalled();
      expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-1');
      const [url] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.origin + url.pathname).toBe('https://api.github.com/user/repos');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        affiliation: 'owner,collaborator,organization_member',
        sort: 'updated',
        per_page: '100',
      });
      expect(repos.map((repo) => repo.fullName)).toEqual(['dahye-iris/my-notes']);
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

  describe('connectRepository', () => {
    const VALID_NAME = 'dahye-iris/my-notes';
    const connect = (repositoryFullName: unknown, userId = 'user-1') =>
      service.connectRepository(
        'project-1',
        { repositoryFullName } as { repositoryFullName: string },
        userId,
      );

    it('요청자 토큰으로 GET /repos/{owner}/{repo}를 검증하고 GitHub 정식 full_name을 저장한다', async () => {
      // 입력은 소문자, GitHub 정식 이름은 대소문자가 다르다
      fetchMock.mockResolvedValue(
        jsonResponse(repositoryFixture({ name: 'My-Notes', full_name: 'Dahye-Iris/My-Notes' })),
      );

      const result = await connect('  dahye-iris/my-notes  ');

      expect(projectAccess.requireAdmin).toHaveBeenCalledWith('project-1', 'user-1');
      expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-1');
      const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.toString()).toBe('https://api.github.com/repos/dahye-iris/my-notes');
      expect(init.headers).toMatchObject({
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer gho_secret',
        'X-GitHub-Api-Version': '2022-11-28',
      });

      expect(prisma.project.update).toHaveBeenCalledWith({
        where: { id: 'project-1' },
        data: { repositoryFullName: 'Dahye-Iris/My-Notes' },
        select: { id: true, repositoryFullName: true },
      });
      expect(result).toEqual({
        projectId: 'project-1',
        repositoryFullName: 'Dahye-Iris/My-Notes',
        repository: expect.objectContaining({
          fullName: 'Dahye-Iris/My-Notes',
          permissions: { admin: true, push: true, pull: true },
        }),
      });
    });

    it('저장소가 아직 연결되지 않은 프로젝트에도 연결할 수 있다', async () => {
      prisma.project.findUnique.mockResolvedValue({ repositoryFullName: null });
      fetchMock.mockResolvedValue(jsonResponse(repositoryFixture()));

      await expect(connect(VALID_NAME)).resolves.toMatchObject({ repositoryFullName: 'dahye-iris/my-notes' });
      // 기존 연동 저장소 조회(getRepositoryContext)를 거치지 않는다
      expect(prisma.project.findUnique).not.toHaveBeenCalled();
    });

    it('다른 사용자가 요청하면 그 사용자의 GitHub 토큰을 사용한다', async () => {
      users.getGithubAccessToken.mockImplementation((id: string) => Promise.resolve(`token-of-${id}`));
      fetchMock.mockResolvedValue(jsonResponse(repositoryFixture()));

      await connect('dahye-iris/my-notes', 'user-2');

      expect(projectAccess.requireAdmin).toHaveBeenCalledWith('project-1', 'user-2');
      expect(users.getGithubAccessToken).toHaveBeenCalledWith('user-2');
      const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(init.headers).toMatchObject({ Authorization: 'Bearer token-of-user-2' });
    });

    it.each([undefined, null, '', 'invalid', 'owner/repo/extra', 'owner/re po', 123])(
      '형식이 잘못된 입력(%p)은 400 VALIDATION_ERROR이며 GitHub를 호출하지 않는다',
      async (value) => {
        await expect(httpErrorOf(connect(value))).resolves.toEqual({
          status: 400,
          errorCode: ErrorCode.VALIDATION_ERROR,
        });
        expect(users.getGithubAccessToken).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(prisma.project.update).not.toHaveBeenCalled();
      },
    );

    it('요청 본문이 없어도 400 VALIDATION_ERROR로 처리한다', async () => {
      await expect(
        httpErrorOf(service.connectRepository('project-1', undefined, 'user-1')),
      ).resolves.toEqual({ status: 400, errorCode: ErrorCode.VALIDATION_ERROR });
    });

    it('프로젝트 ADMIN이 아니면 토큰 조회·GitHub 호출·저장 없이 차단한다', async () => {
      projectAccess.requireAdmin.mockRejectedValue(
        new ForbiddenException({
          errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
          message: '프로젝트 관리자 권한이 필요합니다.',
        }),
      );

      await expect(httpErrorOf(connect(VALID_NAME))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
      });
      expect(users.getGithubAccessToken).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(prisma.project.update).not.toHaveBeenCalled();
    });

    it('프로젝트 ADMIN이어도 GitHub 읽기 권한(pull)이 없으면 연결하지 않는다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(repositoryFixture({ permissions: { admin: false, push: false, pull: false } })),
      );

      await expect(httpErrorOf(connect(VALID_NAME))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE,
      });
      expect(prisma.project.update).not.toHaveBeenCalled();
    });

    it.each([
      {
        name: '무효화된 토큰(401)',
        response: () => jsonResponse({ message: 'Bad credentials' }, 401),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_TOKEN_INVALID },
      },
      {
        name: 'Organization OAuth App 제한(403)',
        response: () =>
          jsonResponse(
            {
              message:
                'Although you appear to have the correct authorization credentials, the `some-org` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited.',
            },
            403,
          ),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_OAUTH_APP_RESTRICTED },
      },
      {
        name: 'SAML SSO 필요(403 + X-GitHub-SSO)',
        response: () =>
          jsonResponse({ message: 'Resource protected by organization SAML enforcement.' }, 403, {
            'X-GitHub-SSO': 'required; url=https://github.com/orgs/some-org/sso',
          }),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_SSO_REQUIRED },
      },
      {
        name: '그 밖의 접근 거부(403)',
        response: () => jsonResponse({ message: 'Forbidden' }, 403),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE },
      },
      {
        name: '없거나 접근 권한 없는 private 저장소(404)',
        response: () => jsonResponse({ message: 'Not Found' }, 404),
        expected: { status: 404, errorCode: ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE },
      },
      {
        name: 'rate limit(403 + remaining 0)',
        response: () =>
          jsonResponse({ message: 'API rate limit exceeded' }, 403, { 'X-RateLimit-Remaining': '0' }),
        expected: { status: 429, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'GitHub 서버 오류(500)',
        response: () => jsonResponse({ message: 'Server Error' }, 500),
        expected: { status: 502, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
    ])('$name → $expected.status $expected.errorCode, DB는 수정하지 않는다', async ({ response, expected }) => {
      fetchMock.mockResolvedValue(response());

      await expect(httpErrorOf(connect(VALID_NAME))).resolves.toEqual(expected);
      expect(prisma.project.update).not.toHaveBeenCalled();
    });

    it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR이며 DB는 수정하지 않는다', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      await expect(httpErrorOf(connect(VALID_NAME))).resolves.toEqual({
        status: 502,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
      expect(prisma.project.update).not.toHaveBeenCalled();
    });

    it('저장소 연결용 오류 세분화는 기존 issues 조회 응답을 바꾸지 않는다', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ message: 'Bad credentials' }, 401));

      await expect(httpErrorOf(service.listIssues('project-1', 'user-1'))).resolves.toEqual({
        status: 403,
        errorCode: ErrorCode.GITHUB_API_ERROR,
      });
    });
  });

  describe('getRepositoryItemState (매핑 등록 전 Issue/PR 존재 확인)', () => {
    const context = {
      owner: 'creative-semester26',
      repo: 'backend',
      fullName: 'creative-semester26/backend',
      accessToken: 'gho_secret',
    };
    const REPO_API_URL = 'https://api.github.com/repos/creative-semester26/backend';
    const singleIssue = (overrides: Partial<GithubIssueResponse> = {}) =>
      issueFixture({ number: 12, repository_url: REPO_API_URL, ...overrides });
    const singlePull = (overrides: Partial<GithubPullResponse> = {}) =>
      pullFixture({
        number: 34,
        base: { repo: { full_name: 'creative-semester26/backend' } },
        ...overrides,
      });
    const calledUrls = () =>
      fetchMock.mock.calls.map(([url]) => (url as URL).toString());

    it('Issue는 GET /repos/{owner}/{repo}/issues/{number}를 요청자 토큰으로 조회해 상태를 돌려준다', async () => {
      fetchMock.mockResolvedValue(jsonResponse(singleIssue()));

      await expect(
        service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12),
      ).resolves.toBe(GithubLinkState.OPEN);

      expect(calledUrls()).toEqual([`${REPO_API_URL}/issues/12`]);
      const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_secret' });
    });

    it('닫힌 Issue는 CLOSED다', async () => {
      fetchMock.mockResolvedValue(jsonResponse(singleIssue({ state: 'closed' })));

      await expect(
        service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12),
      ).resolves.toBe(GithubLinkState.CLOSED);
    });

    it.each([
      { pull: { state: 'open' as const, merged_at: null }, expected: GithubLinkState.OPEN },
      { pull: { state: 'closed' as const, merged_at: null }, expected: GithubLinkState.CLOSED },
      {
        pull: { state: 'closed' as const, merged_at: '2026-10-20T00:00:00Z' },
        expected: GithubLinkState.MERGED,
      },
    ])('PR은 GET .../pulls/{number}로 조회하고 $expected로 변환한다', async ({ pull, expected }) => {
      fetchMock.mockResolvedValue(jsonResponse(singlePull(pull)));

      await expect(service.getRepositoryItemState(context, GithubLinkType.PR, 34)).resolves.toBe(
        expected,
      );
      expect(calledUrls()).toEqual([`${REPO_API_URL}/pulls/34`]);
    });

    describe('getRepositoryItemStatus (동기화용: 상태 + GitHub updated_at, 11회차 B)', () => {
      it('Issue 단건 응답의 updated_at을 Date로 돌려주고 요청은 한 번뿐이다', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse(singleIssue({ state: 'closed', updated_at: '2026-11-03T04:05:06Z' })),
        );

        await expect(
          service.getRepositoryItemStatus(context, GithubLinkType.ISSUE, 12),
        ).resolves.toEqual({
          state: GithubLinkState.CLOSED,
          githubUpdatedAt: new Date('2026-11-03T04:05:06Z'),
        });
        expect(calledUrls()).toEqual([`${REPO_API_URL}/issues/12`]);
      });

      it('PR 단건 응답의 updated_at을 돌려준다', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse(
            singlePull({ state: 'closed', merged_at: '2026-11-02T00:00:00Z', updated_at: '2026-11-02T00:00:01Z' }),
          ),
        );

        await expect(service.getRepositoryItemStatus(context, GithubLinkType.PR, 34)).resolves.toEqual({
          state: GithubLinkState.MERGED,
          githubUpdatedAt: new Date('2026-11-02T00:00:01Z'),
        });
        expect(calledUrls()).toEqual([`${REPO_API_URL}/pulls/34`]);
      });

      it.each([
        ['없음', undefined],
        ['null', null],
        ['형식 오류', 'not-a-date'],
      ])('updated_at이 %s이면 githubUpdatedAt은 null이고 상태는 그대로 돌려준다', async (_label, value) => {
        fetchMock.mockResolvedValue(jsonResponse(singleIssue({ updated_at: value as string | null })));

        await expect(
          service.getRepositoryItemStatus(context, GithubLinkType.ISSUE, 12),
        ).resolves.toEqual({ state: GithubLinkState.OPEN, githubUpdatedAt: null });
      });

      it('getRepositoryItemState는 기존처럼 상태 값만 돌려준다(매핑 등록·레포 초안 저장 호출부 호환)', async () => {
        fetchMock.mockResolvedValue(jsonResponse(singleIssue({ updated_at: '2026-11-03T00:00:00Z' })));

        await expect(
          service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12),
        ).resolves.toBe(GithubLinkState.OPEN);
      });

      it('존재 확인 오류 규칙은 getRepositoryItemState와 같다', async () => {
        fetchMock.mockResolvedValue(jsonResponse(singleIssue({ pull_request: {} })));

        await expect(
          httpErrorOf(service.getRepositoryItemStatus(context, GithubLinkType.ISSUE, 12)),
        ).resolves.toEqual({ status: 404, errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND });
      });
    });

    it('Issue로 요청한 번호가 PR이면 404 GITHUB_ITEM_NOT_FOUND다', async () => {
      fetchMock.mockResolvedValue(jsonResponse(singleIssue({ pull_request: {} })));

      await expect(
        httpErrorOf(service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12)),
      ).resolves.toEqual({ status: 404, errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND });
    });

    it.each([404, 410])(
      '항목이 %p이고 저장소는 조회되면 404 GITHUB_ITEM_NOT_FOUND다',
      async (status) => {
        fetchMock
          .mockResolvedValueOnce(jsonResponse({ message: 'Not Found' }, status))
          .mockResolvedValueOnce(jsonResponse(repositoryFixture()));

        await expect(
          httpErrorOf(service.getRepositoryItemState(context, GithubLinkType.PR, 999)),
        ).resolves.toEqual({ status: 404, errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND });
        expect(calledUrls()).toEqual([`${REPO_API_URL}/pulls/999`, REPO_API_URL]);
      },
    );

    it('항목과 저장소가 모두 404이면 저장소 접근 문제이므로 기존 규칙대로 404 GITHUB_API_ERROR다', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ message: 'Not Found' }, 404));

      await expect(
        httpErrorOf(service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12)),
      ).resolves.toEqual({ status: 404, errorCode: ErrorCode.GITHUB_API_ERROR });
    });

    it.each([
      {
        name: 'GitHub 토큰 만료(401)',
        response: () => jsonResponse({ message: 'Bad credentials' }, 401),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'rate limit(403 + remaining 0)',
        response: () =>
          jsonResponse({ message: 'API rate limit exceeded' }, 403, { 'X-RateLimit-Remaining': '0' }),
        expected: { status: 429, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'GitHub 서버 오류(500)',
        response: () => jsonResponse({ message: 'Server Error' }, 500),
        expected: { status: 502, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
    ])('$name → $expected.status $expected.errorCode', async ({ response, expected }) => {
      fetchMock.mockResolvedValue(response());

      await expect(
        httpErrorOf(service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12)),
      ).resolves.toEqual(expected);
    });

    it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR다', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      await expect(
        httpErrorOf(service.getRepositoryItemState(context, GithubLinkType.PR, 34)),
      ).resolves.toEqual({ status: 502, errorCode: ErrorCode.GITHUB_API_ERROR });
    });

    it('저장소 이름 대소문자만 다르면 같은 저장소로 보고 추가 조회하지 않는다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(singlePull({ base: { repo: { full_name: 'Creative-Semester26/Backend' } } })),
      );

      await expect(service.getRepositoryItemState(context, GithubLinkType.PR, 34)).resolves.toBe(
        GithubLinkState.OPEN,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('다른 저장소로 이동(transfer)된 Issue는 404 GITHUB_ITEM_NOT_FOUND다', async () => {
      fetchMock
        .mockResolvedValueOnce(
          jsonResponse(
            singleIssue({ repository_url: 'https://api.github.com/repos/someone/elsewhere' }),
          ),
        )
        .mockResolvedValueOnce(
          jsonResponse(repositoryFixture({ full_name: 'creative-semester26/backend' })),
        );

      await expect(
        httpErrorOf(service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12)),
      ).resolves.toEqual({ status: 404, errorCode: ErrorCode.GITHUB_ITEM_NOT_FOUND });
    });

    it('연동 저장소 이름이 바뀐 경우(GitHub 리다이렉트)에는 현재 정식 이름과 같으므로 통과한다', async () => {
      fetchMock
        .mockResolvedValueOnce(
          jsonResponse(
            singleIssue({ repository_url: 'https://api.github.com/repos/creative-semester26/api' }),
          ),
        )
        .mockResolvedValueOnce(
          jsonResponse(repositoryFixture({ full_name: 'creative-semester26/api' })),
        );

      await expect(
        service.getRepositoryItemState(context, GithubLinkType.ISSUE, 12),
      ).resolves.toBe(GithubLinkState.OPEN);
    });
  });

  describe('저장소 분석용 조회 (README · 열린 Issue 본문)', () => {
    const context = {
      owner: 'creative-semester26',
      repo: 'backend',
      fullName: 'creative-semester26/backend',
      accessToken: 'gho_secret',
    };
    const REPO_API_URL = 'https://api.github.com/repos/creative-semester26/backend';
    const calledUrls = () => fetchMock.mock.calls.map(([url]) => (url as URL).toString());

    /** GitHub처럼 base64 문자열을 60자마다 줄바꿈해 돌려준다 */
    const githubBase64 = (text: string) =>
      Buffer.from(text, 'utf8')
        .toString('base64')
        .replace(/(.{60})/g, '$1\n');

    const githubErrorCases = [
      {
        name: 'GitHub 토큰 만료(401)',
        response: () => jsonResponse({ message: 'Bad credentials' }, 401),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: '저장소 접근 거부(403)',
        response: () => jsonResponse({ message: 'Forbidden' }, 403),
        expected: { status: 403, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'rate limit(403 + remaining 0)',
        response: () =>
          jsonResponse({ message: 'API rate limit exceeded' }, 403, { 'X-RateLimit-Remaining': '0' }),
        expected: { status: 429, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
      {
        name: 'GitHub 서버 오류(500)',
        response: () => jsonResponse({ message: 'Server Error' }, 500),
        expected: { status: 502, errorCode: ErrorCode.GITHUB_API_ERROR },
      },
    ];

    describe('getReadme', () => {
      it('GET /repos/{owner}/{repo}/readme를 요청자 토큰으로 조회해 base64 본문을 UTF-8로 디코딩한다', async () => {
        const markdown = '# GitVide\n\nGitHub 기반 진행도 자동화 Dashboard입니다.\n\n## 기능\n- AI Task 분해\n';
        fetchMock.mockResolvedValue(
          jsonResponse({
            path: 'README.md',
            html_url: 'https://github.com/creative-semester26/backend/blob/main/README.md',
            encoding: 'base64',
            content: githubBase64(markdown),
          }),
        );

        await expect(service.getReadme(context)).resolves.toEqual({
          path: 'README.md',
          htmlUrl: 'https://github.com/creative-semester26/backend/blob/main/README.md',
          content: markdown,
        });

        expect(calledUrls()).toEqual([`${REPO_API_URL}/readme`]);
        const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
        expect(init.headers).toMatchObject({
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer gho_secret',
          'X-GitHub-Api-Version': '2022-11-28',
        });
        // 저장소 분석은 DB를 조회하지 않는다(권한 확인은 getRepositoryContext 몫)
        expect(prisma.project.findUnique).not.toHaveBeenCalled();
        expect(prisma.user.findMany).not.toHaveBeenCalled();
      });

      it('README가 없고(404) 저장소는 조회되면 null이다', async () => {
        fetchMock
          .mockResolvedValueOnce(jsonResponse({ message: 'Not Found' }, 404))
          .mockResolvedValueOnce(jsonResponse(repositoryFixture()));

        await expect(service.getReadme(context)).resolves.toBeNull();
        expect(calledUrls()).toEqual([`${REPO_API_URL}/readme`, REPO_API_URL]);
      });

      it('README와 저장소가 모두 404이면 저장소 접근 문제이므로 404 GITHUB_API_ERROR다', async () => {
        fetchMock.mockResolvedValue(jsonResponse({ message: 'Not Found' }, 404));

        await expect(httpErrorOf(service.getReadme(context))).resolves.toEqual({
          status: 404,
          errorCode: ErrorCode.GITHUB_API_ERROR,
        });
      });

      it('README 404 뒤 저장소 확인에서 토큰이 만료되면 403 GITHUB_API_ERROR다', async () => {
        fetchMock
          .mockResolvedValueOnce(jsonResponse({ message: 'Not Found' }, 404))
          .mockResolvedValueOnce(jsonResponse({ message: 'Bad credentials' }, 401));

        await expect(httpErrorOf(service.getReadme(context))).resolves.toEqual({
          status: 403,
          errorCode: ErrorCode.GITHUB_API_ERROR,
        });
      });

      it.each([
        { name: '너무 커서 encoding이 none', body: { path: 'README.md', encoding: 'none', content: '' } },
        { name: 'content 없음', body: { path: 'README.md', encoding: 'base64' } },
      ])('$name이면 내용을 읽을 수 없으므로 null이다', async ({ body }) => {
        fetchMock.mockResolvedValue(jsonResponse(body));

        await expect(service.getReadme(context)).resolves.toBeNull();
      });

      it('빈 README는 빈 문자열 본문으로 돌려준다', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse({ path: 'README.md', html_url: null, encoding: 'base64', content: '' }),
        );

        await expect(service.getReadme(context)).resolves.toEqual({
          path: 'README.md',
          htmlUrl: null,
          content: '',
        });
      });

      it.each(githubErrorCases)('$name → $expected.status $expected.errorCode', async ({ response, expected }) => {
        fetchMock.mockResolvedValue(response());

        await expect(httpErrorOf(service.getReadme(context))).resolves.toEqual(expected);
        // 404가 아니면 저장소 재확인을 하지 않는다
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR다', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));

        await expect(httpErrorOf(service.getReadme(context))).resolves.toEqual({
          status: 502,
          errorCode: ErrorCode.GITHUB_API_ERROR,
        });
      });
    });

    describe('listOpenIssuesForAnalysis', () => {
      it('열린 Issue만 state=open, per_page=100으로 조회해 번호·제목·본문·링크·라벨을 돌려준다', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse([
            issueFixture({
              body: '  OAuth 콜백에서 state 검증이 빠져 있습니다.\n\n- 재현 방법 ...  ',
              labels: [{ name: 'bug' }, { name: 'auth' }],
              assignees: [
                { id: 101, login: 'gayeong', avatar_url: 'https://avatars.githubusercontent.com/u/101' },
              ],
            }),
          ]),
        );

        const issues = await service.listOpenIssuesForAnalysis(context);

        expect(calledUrls()).toEqual([`${REPO_API_URL}/issues?state=open&per_page=100`]);
        const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
        expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_secret' });

        expect(issues).toEqual([
          {
            number: 1,
            title: '로그인 버그 수정',
            body: 'OAuth 콜백에서 state 검증이 빠져 있습니다.\n\n- 재현 방법 ...',
            htmlUrl: 'https://github.com/creative-semester26/backend/issues/1',
            labels: ['bug', 'auth'],
          },
        ]);
        // 분석에는 담당자 매핑이 필요 없으므로 사용자 DB를 조회하지 않는다
        expect(prisma.user.findMany).not.toHaveBeenCalled();
      });

      it.each([
        ['null', null],
        ['필드 없음', undefined],
        ['빈 문자열', ''],
        ['공백·줄바꿈뿐', '  \r\n\t  '],
      ])('본문이 %s이면 빈 문자열로 돌려준다', async (_, body) => {
        fetchMock.mockResolvedValue(jsonResponse([issueFixture({ body })]));

        const [issue] = await service.listOpenIssuesForAnalysis(context);

        expect(issue.body).toBe('');
      });

      it('Issues API 응답에 섞인 PR(pull_request 필드 보유)은 제외한다', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse([
            issueFixture({ number: 1 }),
            issueFixture({
              number: 2,
              title: 'feat: add GitHub API client',
              body: 'PR 본문',
              pull_request: { url: `${REPO_API_URL}/pulls/2` },
            }),
            issueFixture({ number: 3 }),
          ]),
        );

        const issues = await service.listOpenIssuesForAnalysis(context);

        expect(issues.map((issue) => issue.number)).toEqual([1, 3]);
      });

      it('라벨은 문자열·객체 형식을 모두 받고 이름이 비어 있으면 뺀다', async () => {
        fetchMock.mockResolvedValue(
          jsonResponse([
            issueFixture({ labels: ['docs', { name: ' enhancement ' }, { name: '' }, { name: null }, '  '] }),
            issueFixture({ number: 2, labels: null }),
          ]),
        );

        const issues = await service.listOpenIssuesForAnalysis(context);

        expect(issues.map((issue) => issue.labels)).toEqual([['docs', 'enhancement'], []]);
      });

      it('열린 Issue가 없으면 빈 배열이다', async () => {
        fetchMock.mockResolvedValue(jsonResponse([]));

        await expect(service.listOpenIssuesForAnalysis(context)).resolves.toEqual([]);
      });

      it.each([
        ...githubErrorCases,
        {
          name: '저장소 없음 또는 접근 불가(404)',
          response: () => jsonResponse({ message: 'Not Found' }, 404),
          expected: { status: 404, errorCode: ErrorCode.GITHUB_API_ERROR },
        },
      ])('$name → $expected.status $expected.errorCode', async ({ response, expected }) => {
        fetchMock.mockResolvedValue(response());

        await expect(httpErrorOf(service.listOpenIssuesForAnalysis(context))).resolves.toEqual(expected);
      });

      it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR다', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));

        await expect(httpErrorOf(service.listOpenIssuesForAnalysis(context))).resolves.toEqual({
          status: 502,
          errorCode: ErrorCode.GITHUB_API_ERROR,
        });
      });
    });

    describe('저장소 문서(.md/.txt) 목록·읽기 (11회차 B, 선택 문서)', () => {
      const blob = (path: string, size = 100) => ({ path, type: 'blob', size, sha: 'x', mode: '100644' });
      const treeResponse = (tree: unknown[], truncated = false) => jsonResponse({ sha: 'h', tree, truncated });
      const textFileErrorOf = async (promise: Promise<unknown>) => {
        const error = await promise.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(GithubTextFileError);
        return { reason: (error as GithubTextFileError).reason, path: (error as GithubTextFileError).path };
      };
      const fileResponse = (text: string, overrides: Record<string, unknown> = {}) =>
        jsonResponse({
          type: 'file',
          path: 'docs/plan.md',
          size: Buffer.byteLength(text),
          html_url: 'https://github.com/creative-semester26/backend/blob/main/docs/plan.md',
          encoding: 'base64',
          content: githubBase64(text),
          ...overrides,
        });

      describe('listRepositoryTextFiles', () => {
        it('HEAD 트리를 recursive=1로 한 번 조회하고 위치와 상관없이 .md/.txt 파일만 돌려준다', async () => {
          fetchMock.mockResolvedValue(
            treeResponse([
              blob('README.md', 1200),
              { path: 'docs', type: 'tree' },
              blob('docs/plan.md', 300),
              blob('notes/MEETING.TXT', 50),
              blob('src/main.ts'),
              blob('docs/diagram.png'),
              blob('docs/readme.markdown'),
              { path: 'lib/sub', type: 'commit' },
              { path: 'docs/folder.md', type: 'tree' },
            ]),
          );

          await expect(service.listRepositoryTextFiles(context)).resolves.toEqual({
            files: [
              { path: 'README.md', size: 1200 },
              { path: 'docs/plan.md', size: 300 },
              { path: 'notes/MEETING.TXT', size: 50 },
            ],
            truncated: false,
            omittedFileCount: 0,
          });
          expect(calledUrls()).toEqual([`${REPO_API_URL}/git/trees/HEAD?recursive=1`]);
          const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
          expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_secret' });
          expect(prisma.project.findUnique).not.toHaveBeenCalled();
        });

        it('생성물·의존성 폴더(어느 단계든, 대소문자 무시)와 민감한 이름은 뺀다', async () => {
          fetchMock.mockResolvedValue(
            treeResponse([
              blob('node_modules/pkg/README.md'),
              blob('packages/a/node_modules/b/CHANGELOG.md'),
              blob('vendor/lib/notes.md'),
              blob('Dist/notes.md'),
              blob('frontend/build/out.txt'),
              blob('.git/description.txt'),
              blob('docs/secret-plan.md'),
              blob('docs/Credentials.md'),
              blob('ops/password-reset.txt'),
              blob('docs/api-token.md'),
              blob('private/notes.md'),
              blob('config/.env.example.md'),
              blob('docs/building.md'),
              blob('docs/distribution.md'),
            ]),
          );

          const { files } = await service.listRepositoryTextFiles(context);

          // build·dist는 폴더 이름이 정확히 같을 때만 뺀다(building.md, distribution.md는 남는다)
          expect(files.map((file) => file.path)).toEqual(['docs/building.md', 'docs/distribution.md']);
        });

        it(`${TEXT_FILE_MAX_BYTES}바이트를 넘거나 크기가 없는 파일은 뺀다(정확히 한도면 남긴다)`, async () => {
          fetchMock.mockResolvedValue(
            treeResponse([
              blob('docs/exact.md', TEXT_FILE_MAX_BYTES),
              blob('docs/large.md', TEXT_FILE_MAX_BYTES + 1),
              { path: 'docs/nosize.md', type: 'blob' },
            ]),
          );

          const { files } = await service.listRepositoryTextFiles(context);

          expect(files).toEqual([{ path: 'docs/exact.md', size: TEXT_FILE_MAX_BYTES }]);
        });

        it('심볼릭 링크(mode 120000)는 .md/.txt 이름이어도 빼고, 일반·실행 파일 모드는 남긴다', async () => {
          fetchMock.mockResolvedValue(
            treeResponse([
              { ...blob('docs/notes.md'), mode: '120000' },
              { ...blob('LINK.TXT'), mode: '120000' },
              blob('docs/plan.md'),
              { ...blob('scripts/run.txt'), mode: '100755' },
              { path: 'docs/nomode.md', type: 'blob', size: 10 },
            ]),
          );

          const { files } = await service.listRepositoryTextFiles(context);

          expect(files.map((file) => file.path)).toEqual(['docs/nomode.md', 'docs/plan.md', 'scripts/run.txt']);
        });

        it('얕은 경로부터, 같은 깊이는 경로 문자열 순으로 정렬한다', async () => {
          fetchMock.mockResolvedValue(
            treeResponse([blob('b/z.md'), blob('a/b/c.md'), blob('z.md'), blob('B.md'), blob('a/y.txt'), blob('a.md')]),
          );

          const { files } = await service.listRepositoryTextFiles(context);

          expect(files.map((file) => file.path)).toEqual(['B.md', 'a.md', 'z.md', 'a/y.txt', 'b/z.md', 'a/b/c.md']);
        });

        it(`${TEXT_FILE_LIST_MAX_COUNT}개까지만 돌려주고 나머지 수를 남긴다`, async () => {
          const tree = Array.from({ length: TEXT_FILE_LIST_MAX_COUNT + 5 }, (_, i) =>
            blob(`docs/${String(i).padStart(3, '0')}.md`),
          );
          fetchMock.mockResolvedValue(treeResponse([...tree, blob('docs/deep/last.md')]));

          const result = await service.listRepositoryTextFiles(context);

          expect(result.files).toHaveLength(TEXT_FILE_LIST_MAX_COUNT);
          expect(result.files[0].path).toBe('docs/000.md');
          expect(result.files.map((file) => file.path)).not.toContain('docs/deep/last.md');
          expect(result.omittedFileCount).toBe(6);
        });

        it('GitHub가 트리를 잘라 보내면 truncated: true로 알린다', async () => {
          fetchMock.mockResolvedValue(treeResponse([blob('README.md')], true));

          await expect(service.listRepositoryTextFiles(context)).resolves.toMatchObject({
            files: [{ path: 'README.md', size: 100 }],
            truncated: true,
          });
        });

        it('커밋이 없는 빈 저장소(409)는 빈 목록이다', async () => {
          fetchMock.mockResolvedValue(jsonResponse({ message: 'Git Repository is empty.' }, 409));

          await expect(service.listRepositoryTextFiles(context)).resolves.toEqual({
            files: [],
            truncated: false,
            omittedFileCount: 0,
          });
        });

        it('tree가 없거나 항목이 이상해도 빈 목록으로 견딘다', async () => {
          fetchMock.mockResolvedValue(jsonResponse({ sha: 'h', tree: [null, { type: 'blob', size: 1 }, 'x'] }));

          await expect(service.listRepositoryTextFiles(context)).resolves.toEqual({
            files: [],
            truncated: false,
            omittedFileCount: 0,
          });
        });

        it.each([
          ...githubErrorCases,
          {
            name: '저장소를 찾을 수 없음(404)',
            response: () => jsonResponse({ message: 'Not Found' }, 404),
            expected: { status: 404, errorCode: ErrorCode.GITHUB_API_ERROR },
          },
        ])('$name → 기존 규칙대로 $expected.status $expected.errorCode', async ({ response, expected }) => {
          fetchMock.mockResolvedValue(response());

          await expect(httpErrorOf(service.listRepositoryTextFiles(context))).resolves.toEqual(expected);
        });

        it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR다', async () => {
          fetchMock.mockRejectedValue(new TypeError('fetch failed'));

          await expect(httpErrorOf(service.listRepositoryTextFiles(context))).resolves.toEqual({
            status: 502,
            errorCode: ErrorCode.GITHUB_API_ERROR,
          });
        });
      });

      describe('getRepositoryTextFile', () => {
        it('Contents API로 읽어 base64를 UTF-8로 디코딩한다(BOM 제거)', async () => {
          const markdown = '﻿# 기획\n\n- 로그인\n- 대시보드 😀\n';
          fetchMock.mockResolvedValue(fileResponse(markdown));

          await expect(service.getRepositoryTextFile(context, 'docs/plan.md')).resolves.toEqual({
            path: 'docs/plan.md',
            htmlUrl: 'https://github.com/creative-semester26/backend/blob/main/docs/plan.md',
            size: Buffer.byteLength(markdown),
            content: '# 기획\n\n- 로그인\n- 대시보드 😀\n',
          });
          expect(calledUrls()).toEqual([`${REPO_API_URL}/contents/docs/plan.md`]);
          const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
          expect(init.headers).toMatchObject({ Authorization: 'Bearer gho_secret' });
        });

        it('경로를 / 단위로 나눠 각 단계를 인코딩한다(공백·한글·#·?·%)', async () => {
          // 응답 path는 요청 경로와 같아야 한다(경로가 다르면 NOT_FILE)
          fetchMock
            .mockResolvedValueOnce(fileResponse('내용', { path: '회의 기록/1주차 #1?.md' }))
            .mockResolvedValueOnce(fileResponse('내용', { path: 'docs/100%.txt' }));

          await service.getRepositoryTextFile(context, '회의 기록/1주차 #1?.md');
          await service.getRepositoryTextFile(context, 'docs/100%.txt');

          expect(calledUrls()).toEqual([
            `${REPO_API_URL}/contents/${encodeURIComponent('회의 기록')}/${encodeURIComponent('1주차 #1?.md')}`,
            `${REPO_API_URL}/contents/docs/100%25.txt`,
          ]);
        });

        it.each([
          ['빈 경로', '', 'INVALID_PATH'],
          ['절대 경로', '/docs/plan.md', 'INVALID_PATH'],
          ['상위 폴더(..)', 'docs/../secret.md', 'INVALID_PATH'],
          ['맨 앞 ..', '../other/README.md', 'INVALID_PATH'],
          ['현재 폴더(.)', './docs/plan.md', 'INVALID_PATH'],
          ['백슬래시', 'docs\\plan.md', 'INVALID_PATH'],
          ['빈 단계(//)', 'docs//plan.md', 'INVALID_PATH'],
          ['끝이 /', 'docs/plan.md/', 'INVALID_PATH'],
          ['제어문자(줄바꿈)', 'docs/pl\nan.md', 'INVALID_PATH'],
          ['NUL', 'docs/plan\u0000.md', 'INVALID_PATH'],
          ['너무 긴 경로', `${'a'.repeat(TEXT_FILE_PATH_MAX_LENGTH)}.md`, 'INVALID_PATH'],
          ['다른 확장자', 'src/main.ts', 'UNSUPPORTED_EXTENSION'],
          ['확장자 없음', 'LICENSE', 'UNSUPPORTED_EXTENSION'],
          ['의존성 폴더', 'node_modules/pkg/README.md', 'EXCLUDED'],
          ['민감한 이름', 'docs/github-token.txt', 'EXCLUDED'],
          ['.env 포함', 'config/.env.local.md', 'EXCLUDED'],
        ])('%s이면 GitHub를 호출하지 않고 %s', async (_label, path, reason) => {
          await expect(textFileErrorOf(service.getRepositoryTextFile(context, path))).resolves.toEqual({
            reason,
            path,
          });
          expect(fetchMock).not.toHaveBeenCalled();
        });

        it('문자열이 아닌 경로도 INVALID_PATH다', async () => {
          await expect(
            textFileErrorOf(service.getRepositoryTextFile(context, 123 as unknown as string)),
          ).resolves.toEqual({ reason: 'INVALID_PATH', path: '' });
          expect(checkTextFilePath(undefined)).toBe('INVALID_PATH');
          expect(fetchMock).not.toHaveBeenCalled();
        });

        it('경로 길이가 정확히 한도면 허용한다', () => {
          expect(checkTextFilePath(`${'a'.repeat(TEXT_FILE_PATH_MAX_LENGTH - 3)}.md`)).toBeNull();
        });

        it.each([
          ['GitHub에 없음(404)', () => jsonResponse({ message: 'Not Found' }, 404), 'NOT_FOUND'],
          ['폴더(배열 응답)', () => jsonResponse([{ type: 'file', path: 'docs/plan.md/a.md' }]), 'NOT_FILE'],
          ['심볼릭 링크', () => fileResponse('x', { type: 'symlink' }), 'NOT_FILE'],
          ['서브모듈', () => fileResponse('x', { type: 'submodule' }), 'NOT_FILE'],
          ['size가 한도 초과', () => fileResponse('x', { size: TEXT_FILE_MAX_BYTES + 1 }), 'TOO_LARGE'],
          [
            '디코딩한 내용이 한도 초과',
            () => fileResponse('a'.repeat(TEXT_FILE_MAX_BYTES + 1), { size: 10 }),
            'TOO_LARGE',
          ],
          ['1MB 초과로 encoding none', () => fileResponse('', { encoding: 'none', content: '' }), 'NOT_TEXT'],
          ['content 없음', () => fileResponse('x', { content: undefined }), 'NOT_TEXT'],
          [
            'UTF-8이 아님(CP949 바이트)',
            () => fileResponse('', { content: Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]).toString('base64') }),
            'NOT_TEXT',
          ],
          ['NUL 포함(바이너리)', () => fileResponse('abc\u0000def'), 'NOT_TEXT'],
        ])('%s → GithubTextFileError %s (그 파일만 건너뛸 수 있다)', async (_label, response, reason) => {
          fetchMock.mockResolvedValue(response());

          await expect(textFileErrorOf(service.getRepositoryTextFile(context, 'docs/plan.md'))).resolves.toEqual({
            reason,
            path: 'docs/plan.md',
          });
        });

        it.each([
          [
            '심볼릭 링크를 따라가 대상 파일(민감한 이름)을 돌려줌',
            () => fileResponse('SECRET=1', { path: 'config/.env.production' }),
          ],
          ['다른 파일 경로', () => fileResponse('x', { path: 'docs/other.md' })],
          ['대소문자만 다름', () => fileResponse('x', { path: 'docs/Plan.md' })],
          ['path 없음', () => fileResponse('x', { path: undefined })],
        ])('응답 path가 요청 경로와 다르면(%s) 내용을 돌려주지 않고 NOT_FILE', async (_label, response) => {
          fetchMock.mockResolvedValue(response());

          const error = await service.getRepositoryTextFile(context, 'docs/plan.md').catch((e: unknown) => e);

          expect(error).toBeInstanceOf(GithubTextFileError);
          expect(error).toMatchObject({ reason: 'NOT_FILE', path: 'docs/plan.md' });
          expect(JSON.stringify(error)).not.toContain('SECRET');
        });

        it(`정확히 ${TEXT_FILE_MAX_BYTES}바이트인 파일과 빈 파일은 읽는다`, async () => {
          const exact = 'a'.repeat(TEXT_FILE_MAX_BYTES);
          fetchMock.mockResolvedValueOnce(fileResponse(exact)).mockResolvedValueOnce(fileResponse(''));

          await expect(service.getRepositoryTextFile(context, 'docs/plan.md')).resolves.toMatchObject({
            size: TEXT_FILE_MAX_BYTES,
            content: exact,
          });
          await expect(service.getRepositoryTextFile(context, 'docs/plan.md')).resolves.toMatchObject({
            size: 0,
            content: '',
          });
        });

        it.each(githubErrorCases)(
          '$name → 저장소 전체 문제라 기존 규칙대로 $expected.status $expected.errorCode',
          async ({ response, expected }) => {
            fetchMock.mockResolvedValue(response());

            await expect(httpErrorOf(service.getRepositoryTextFile(context, 'docs/plan.md'))).resolves.toEqual(
              expected,
            );
          },
        );

        it('GitHub에 연결하지 못하면 502 GITHUB_API_ERROR다', async () => {
          fetchMock.mockRejectedValue(new TypeError('fetch failed'));

          await expect(httpErrorOf(service.getRepositoryTextFile(context, 'docs/plan.md'))).resolves.toEqual({
            status: 502,
            errorCode: ErrorCode.GITHUB_API_ERROR,
          });
        });
      });
    });

    describe('getRepositoryContext와 함께 쓰는 흐름', () => {
      it('프로젝트 멤버가 아니면 context를 만들지 못해 GitHub를 호출하지 않는다', async () => {
        projectAccess.requireMember.mockRejectedValue(
          new ForbiddenException({
            errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
            message: '이 프로젝트에 접근할 권한이 없습니다.',
          }),
        );

        await expect(
          httpErrorOf(service.getRepositoryContext('project-1', 'outsider')),
        ).resolves.toEqual({ status: 403, errorCode: ErrorCode.PROJECT_ACCESS_DENIED });
        expect(users.getGithubAccessToken).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('연동 저장소가 없으면 404 NOT_FOUND이고 GitHub를 호출하지 않는다', async () => {
        prisma.project.findUnique.mockResolvedValue({ repositoryFullName: null });

        await expect(httpErrorOf(service.getRepositoryContext('project-1', 'user-1'))).resolves.toEqual({
          status: 404,
          errorCode: ErrorCode.NOT_FOUND,
        });
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('요청자 토큰으로 만든 context로 README와 열린 Issue를 조회한다', async () => {
        users.getGithubAccessToken.mockResolvedValue('token-of-user-2');
        fetchMock
          .mockResolvedValueOnce(
            jsonResponse({ path: 'README.md', encoding: 'base64', content: githubBase64('# 소개') }),
          )
          .mockResolvedValueOnce(jsonResponse([issueFixture({ body: '본문' })]));

        const repoContext = await service.getRepositoryContext('project-1', 'user-2');
        const readme = await service.getReadme(repoContext);
        const issues = await service.listOpenIssuesForAnalysis(repoContext);

        expect(readme?.content).toBe('# 소개');
        expect(issues.map((issue) => issue.body)).toEqual(['본문']);
        for (const [, init] of fetchMock.mock.calls as [URL, RequestInit][]) {
          expect(init.headers).toMatchObject({ Authorization: 'Bearer token-of-user-2' });
        }
      });
    });

    it('기존 GET .../github/issues(listIssues) 응답에는 본문·라벨이 섞이지 않는다', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([issueFixture({ body: '본문', labels: [{ name: 'bug' }] })]),
      );

      const [issue] = await service.listIssues('project-1', 'user-1');

      expect(issue).toEqual({
        number: 1,
        title: '로그인 버그 수정',
        state: 'OPEN',
        htmlUrl: 'https://github.com/creative-semester26/backend/issues/1',
        assignees: [],
      });
    });
  });
});
