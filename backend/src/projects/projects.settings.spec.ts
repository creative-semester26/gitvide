import { MemberRole, ProjectVisibility } from '@prisma/client';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { EncryptionService } from '../common/crypto/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TasksService } from '../tasks/tasks.service';
import { ProjectsService } from './projects.service';

const WEBHOOK = 'https://discord.com/api/webhooks/123456789/abcDEF_-123';

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'project-1',
  ownerId: 'owner-1',
  name: '프로젝트',
  description: null,
  visibility: ProjectVisibility.PRIVATE,
  repositoryFullName: null,
  lastSyncedAt: null,
  dueDate: null,
  discordWebhookUrl: null,
  createdAt: new Date('2026-09-28T00:00:00Z'),
  updatedAt: new Date('2026-09-28T00:00:00Z'),
  _count: { members: 1, tasks: 0 },
  ...overrides,
});

describe('ProjectsService - 마감일 · Discord 웹훅 설정 (10~11회차)', () => {
  let prisma: any;
  let encryption: { encrypt: jest.Mock };
  let service: ProjectsService;

  beforeEach(() => {
    prisma = {
      project: {
        create: jest.fn(({ data }) => Promise.resolve(row({ dueDate: data.dueDate }))),
        update: jest.fn(({ data }) => Promise.resolve(row(data))),
        findUnique: jest.fn(),
      },
    };
    encryption = { encrypt: jest.fn((value: string) => `enc(${value})`) };
    const access = {
      requireMember: jest.fn().mockResolvedValue(MemberRole.OWNER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
    };
    service = new ProjectsService(
      prisma as PrismaService,
      {} as AiService,
      {} as TasksService,
      {} as AiRateLimiterService,
      access as unknown as ProjectAccessService,
      encryption as unknown as EncryptionService,
    );
  });

  it('생성할 때 마감일을 YYYY-MM-DD로 받아 DATE로 저장하고, 응답도 같은 형식으로 준다', async () => {
    const result = await service.create({ name: '발표 준비', dueDate: '2026-12-15' }, 'owner-1');

    expect(prisma.project.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ dueDate: new Date('2026-12-15T00:00:00.000Z') }),
      }),
    );
    expect(result.dueDate).toBe('2026-12-15');
    expect(result.discordWebhookConfigured).toBe(false);
  });

  it.each(['2026/12/15', '2026-02-30', '2026-13-01', 20261215])(
    '마감일 %p은 VALIDATION_ERROR',
    async (dueDate) => {
      await expect(
        service.update('project-1', { dueDate: dueDate as string }, 'admin-1'),
      ).rejects.toMatchObject({ response: { errorCode: ErrorCode.VALIDATION_ERROR } });
      expect(prisma.project.update).not.toHaveBeenCalled();
    },
  );

  it('마감일을 null·빈 문자열로 보내면 해제한다', async () => {
    await service.update('project-1', { dueDate: '' }, 'admin-1');
    expect(prisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { dueDate: null } }),
    );
  });

  it('Discord 웹훅 URL은 암호화해 저장하고 응답에는 설정 여부만 내려준다', async () => {
    const result = await service.update('project-1', { discordWebhookUrl: ` ${WEBHOOK} ` }, 'admin-1');

    expect(encryption.encrypt).toHaveBeenCalledWith(WEBHOOK);
    expect(prisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { discordWebhookUrl: `enc(${WEBHOOK})` } }),
    );
    expect(result).not.toHaveProperty('discordWebhookUrl');
    expect(result.discordWebhookConfigured).toBe(true);
  });

  it('웹훅을 null로 보내면 연결을 해제한다', async () => {
    const result = await service.update('project-1', { discordWebhookUrl: null }, 'admin-1');

    expect(prisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { discordWebhookUrl: null } }),
    );
    expect(result.discordWebhookConfigured).toBe(false);
  });

  it.each([
    'http://discord.com/api/webhooks/1/abc',
    'https://evil.example.com/api/webhooks/1/abc',
    'https://discord.com.evil.com/api/webhooks/1/abc',
    'https://discord.com/api/webhooks/abc/def',
    'https://discord.com/api/webhooks/1/abc?wait=true',
  ])('Discord가 아닌 주소(%s)는 거절해 서버가 임의 주소로 요청하지 않게 한다', async (url) => {
    await expect(
      service.update('project-1', { discordWebhookUrl: url }, 'admin-1'),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.VALIDATION_ERROR } });
    expect(encryption.encrypt).not.toHaveBeenCalled();
  });

  it.each([
    'https://discordapp.com/api/webhooks/1/abc',
    'https://canary.discord.com/api/webhooks/1/abc',
    'https://ptb.discord.com/api/webhooks/1/abc',
  ])('Discord 공식 도메인(%s)은 받는다', async (url) => {
    await expect(service.update('project-1', { discordWebhookUrl: url }, 'admin-1')).resolves.toBeDefined();
  });
});
