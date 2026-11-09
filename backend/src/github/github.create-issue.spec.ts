import { HttpException } from '@nestjs/common';
import { GithubLinkState } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { UsersService } from '../users/users.service';
import { GithubService } from './github.service';

const context = { owner: 'team', repo: 'repo', fullName: 'team/repo', accessToken: 'gho_secret' };

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

describe('GithubService.createIssue (10회차 팀원 A)', () => {
  let fetchMock: jest.SpyInstance;
  let service: GithubService;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
    service = new GithubService(
      {} as PrismaService,
      {} as ProjectAccessService,
      {} as UsersService,
    );
  });

  afterEach(() => fetchMock.mockRestore());

  it('연동 저장소의 /issues로 제목·본문을 JSON POST하고 Issue DTO를 돌려준다', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { number: 12, title: '로그인', state: 'open', html_url: 'https://github.com/team/repo/issues/12' },
        201,
      ),
    );

    const issue = await service.createIssue(context, { title: '로그인', body: '본문' });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('https://api.github.com/repos/team/repo/issues');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ title: '로그인', body: '본문' });
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer gho_secret',
      'Content-Type': 'application/json',
    });
    expect(issue).toEqual({
      number: 12,
      title: '로그인',
      state: GithubLinkState.OPEN,
      htmlUrl: 'https://github.com/team/repo/issues/12',
      assignees: [],
    });
  });

  it.each([
    [401, {}, 403, ErrorCode.GITHUB_TOKEN_INVALID],
    [403, {}, 403, ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE],
    [404, {}, 403, ErrorCode.GITHUB_REPOSITORY_NOT_ACCESSIBLE],
    [410, {}, 400, ErrorCode.GITHUB_API_ERROR],
    [422, {}, 400, ErrorCode.VALIDATION_ERROR],
    [403, { 'x-ratelimit-remaining': '0' }, 429, ErrorCode.GITHUB_API_ERROR],
    [500, {}, 502, ErrorCode.GITHUB_API_ERROR],
  ])('GitHub %i %j → %i %s', async (status, headers, expectedStatus, errorCode) => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'x' }, status, headers));

    const error = (await service
      .createIssue(context, { title: 't', body: '' })
      .catch((e: unknown) => e)) as HttpException;

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(expectedStatus);
    expect(error.getResponse()).toMatchObject({ errorCode });
  });

  it('조회 요청은 여전히 GET이고 본문을 보내지 않는다', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));
    await service.requestRepository(context, '/pulls');

    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.headers).not.toHaveProperty('Content-Type');
  });
});
