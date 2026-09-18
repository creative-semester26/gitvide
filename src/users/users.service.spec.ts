import { User } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

const userFixture = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-1',
    githubId: '12345',
    name: '구가영',
    profileUrl: 'https://avatars.githubusercontent.com/u/1',
    accessToken: 'gho_secret',
    createdAt: new Date('2026-09-17T00:00:00Z'),
    refreshTokenHash: 'hashed-refresh-token',
    refreshTokenExpiresAt: new Date('2026-10-01T00:00:00Z'),
    ...overrides,
  }) as User;

describe('UsersService', () => {
  let prisma: { user: { findUnique: jest.Mock; upsert: jest.Mock; update: jest.Mock } };
  let service: UsersService;

  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn() } };
    service = new UsersService(prisma as unknown as PrismaService);
  });

  describe('getProfile', () => {
    it('토큰 값은 응답에 담지 않는다', async () => {
      prisma.user.findUnique.mockResolvedValue(userFixture());

      const profile = await service.getProfile('user-1');

      expect(profile).not.toHaveProperty('accessToken');
      expect(profile).not.toHaveProperty('refreshTokenHash');
      expect(profile).not.toHaveProperty('refreshTokenExpiresAt');
      expect(JSON.stringify(profile)).not.toContain('gho_secret');
    });

    it('GitHub 연동 상태는 토큰 보유 여부로 내려준다', async () => {
      prisma.user.findUnique.mockResolvedValue(userFixture());
      await expect(service.getProfile('user-1')).resolves.toMatchObject({
        id: 'user-1',
        githubId: '12345',
        name: '구가영',
        githubConnected: true,
      });

      prisma.user.findUnique.mockResolvedValue(userFixture({ accessToken: null }));
      await expect(service.getProfile('user-1')).resolves.toMatchObject({
        githubConnected: false,
      });
    });

    it('사용자가 없으면 USER_NOT_FOUND로 알린다', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getProfile('missing')).rejects.toMatchObject({
        response: { errorCode: ErrorCode.USER_NOT_FOUND, message: expect.any(String) },
      });
    });
  });

  describe('upsertFromGithub', () => {
    it('변경 가능한 login이 아니라 githubId를 기준으로 저장한다', async () => {
      prisma.user.upsert.mockResolvedValue(userFixture());

      await service.upsertFromGithub({
        githubId: '12345',
        name: '구가영',
        profileUrl: 'https://avatars.githubusercontent.com/u/1',
        accessToken: 'gho_new',
      });

      expect(prisma.user.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { githubId: '12345' } }),
      );
    });

    it('재로그인 시 GitHub 토큰을 최신 값으로 갱신한다', async () => {
      prisma.user.upsert.mockResolvedValue(userFixture());

      await service.upsertFromGithub({
        githubId: '12345',
        name: '구가영',
        profileUrl: null,
        accessToken: 'gho_new',
      });

      expect(prisma.user.upsert.mock.calls[0][0].update).toMatchObject({
        accessToken: 'gho_new',
      });
    });
  });
});
