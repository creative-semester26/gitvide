import { MemberRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import { GithubIssueResponse } from './dto/github-issue.dto';
import { GithubService } from './github.service';

const issueFixture = (overrides: Partial<GithubIssueResponse> = {}): GithubIssueResponse => ({
  number: 1,
  title: '로그인 버그 수정',
  state: 'open',
  html_url: 'https://github.com/creative-semester26/backend/issues/1',
  assignees: [],
  ...overrides,
});

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('GithubService', () => {
  let prisma: { project: { findUnique: jest.Mock } };
  let projectAccess: { requireMember: jest.Mock };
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
    projectAccess = { requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER) };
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
});
