import { MemberRole, ProjectVisibility, TaskStatus } from '@prisma/client';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TasksService } from '../tasks/tasks.service';
import { ProjectsService } from './projects.service';

const projectFixture = {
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
};

/** 응답에서는 웹훅 URL 대신 설정 여부만 내려간다 */
const { discordWebhookUrl: _webhook, ...projectView } = {
  ...projectFixture,
  discordWebhookConfigured: false,
};

describe('ProjectsService - 프로젝트 및 멤버 관리', () => {
  let prisma: any;
  let access: {
    requireMember: jest.Mock;
    requireAdmin: jest.Mock;
    requireOwner: jest.Mock;
  };
  let service: ProjectsService;

  beforeEach(() => {
    prisma = {
      project: {
        create: jest.fn().mockResolvedValue(projectFixture),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest
          .fn()
          .mockResolvedValue({ ...projectFixture, _count: { members: 3, tasks: 7 } }),
        delete: jest.fn(),
      },
      member: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
      user: { findFirst: jest.fn() },
      githubLink: { deleteMany: jest.fn() },
      progressSnapshot: { deleteMany: jest.fn() },
      linkSuggestion: { deleteMany: jest.fn() },
      task: { deleteMany: jest.fn(), updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    };
    prisma.$transaction = jest.fn((callback: (tx: typeof prisma) => Promise<unknown>) =>
      callback(prisma),
    );

    access = {
      requireMember: jest.fn().mockResolvedValue(MemberRole.MEMBER),
      requireAdmin: jest.fn().mockResolvedValue(MemberRole.ADMIN),
      requireOwner: jest.fn().mockResolvedValue(undefined),
    };

    service = new ProjectsService(
      prisma as PrismaService,
      {} as AiService,
      {} as TasksService,
      {} as AiRateLimiterService,
      access as unknown as ProjectAccessService,
    );
  });

  it('프로젝트 생성 시 요청자를 OWNER 멤버로 함께 생성한다', async () => {
    const result = await service.create({ name: '  프로젝트  ' }, 'owner-1');

    expect(prisma.project.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ownerId: 'owner-1',
          name: '프로젝트',
          visibility: ProjectVisibility.PRIVATE,
          members: { create: { userId: 'owner-1', role: MemberRole.OWNER } },
        }),
      }),
    );
    expect(result).toMatchObject({ myRole: MemberRole.OWNER, memberCount: 1 });
  });

  it('저장소 이름이 owner/repository 형식이 아니면 거부한다', async () => {
    await expect(
      service.create({ name: '프로젝트', repositoryFullName: 'invalid' }, 'owner-1'),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.VALIDATION_ERROR } });
    expect(prisma.project.create).not.toHaveBeenCalled();
  });

  it('참여 프로젝트 목록에 역할과 멤버 수를 조합한다', async () => {
    prisma.project.findMany.mockResolvedValue([
      { ...projectFixture, members: [{ role: MemberRole.ADMIN }], _count: { members: 3 } },
    ]);

    await expect(service.findMine('admin-1')).resolves.toEqual([
      expect.objectContaining({ myRole: MemberRole.ADMIN, memberCount: 3 }),
    ]);
  });

  it('프로젝트 목록에 진행률(0~100 정수)을 넣고, Task는 한 번에 읽어 프로젝트별로 나눈다', async () => {
    prisma.project.findMany.mockResolvedValue([
      { ...projectFixture, id: 'project-1', members: [], _count: { members: 1 } },
      { ...projectFixture, id: 'project-2', members: [], _count: { members: 1 } },
      { ...projectFixture, id: 'project-3', members: [], _count: { members: 1 } },
    ]);
    prisma.task.findMany.mockResolvedValue([
      // project-1: 상위(DONE이어도 세지 않음) + 리프 3개 중 1개 완료 → 33
      { id: 'a', projectId: 'project-1', parentId: null, status: TaskStatus.DONE },
      { id: 'b', projectId: 'project-1', parentId: 'a', status: TaskStatus.DONE },
      { id: 'c', projectId: 'project-1', parentId: 'a', status: TaskStatus.IN_PROGRESS },
      { id: 'd', projectId: 'project-1', parentId: 'a', status: TaskStatus.NOT_STARTED },
      // project-2: 리프 2개 모두 완료 → 100
      { id: 'e', projectId: 'project-2', parentId: null, status: TaskStatus.DONE },
      { id: 'f', projectId: 'project-2', parentId: null, status: TaskStatus.DONE },
    ]);

    const result = await service.findMine('owner-1');

    expect(result.map((project) => project.progress)).toEqual([33, 100, 0]);
    expect(prisma.task.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ['project-1', 'project-2', 'project-3'] } },
      }),
    );
  });

  it('참여한 프로젝트가 없으면 Task를 조회하지 않고 빈 목록을 준다', async () => {
    prisma.project.findMany.mockResolvedValue([]);

    await expect(service.findMine('owner-1')).resolves.toEqual([]);
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });

  it('프로젝트 수정 전에 관리자 권한을 확인한다', async () => {
    await service.update(
      'project-1',
      { visibility: ProjectVisibility.PUBLIC, repositoryFullName: 'owner/repo' },
      'admin-1',
    );

    expect(access.requireAdmin).toHaveBeenCalledWith('project-1', 'admin-1');
    expect(prisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { visibility: ProjectVisibility.PUBLIC, repositoryFullName: 'owner/repo' },
      }),
    );
  });

  it('프로젝트 수정 응답은 상세 조회처럼 내 역할·멤버 수·Task 수를 포함한다', async () => {
    const result = await service.update('project-1', { name: '새 이름' }, 'admin-1');

    expect(result).toEqual({
      ...projectView,
      myRole: MemberRole.ADMIN,
      memberCount: 3,
      taskCount: 7,
    });
    expect(result).not.toHaveProperty('_count');
  });

  it('프로젝트 응답에 마지막 동기화 시각(lastSyncedAt)을 포함한다', async () => {
    prisma.project.findMany.mockResolvedValue([
      { ...projectFixture, members: [], _count: { members: 1 } },
    ]);

    const [project] = await service.findMine('owner-1');

    expect(project).toHaveProperty('lastSyncedAt', null);
    expect(prisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ lastSyncedAt: true }),
      }),
    );
  });

  it('프로젝트 삭제는 소유자를 확인하고 연관 데이터를 트랜잭션으로 정리한다', async () => {
    await expect(service.remove('project-1', 'owner-1')).resolves.toEqual({ id: 'project-1' });

    expect(access.requireOwner).toHaveBeenCalledWith('project-1', 'owner-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.githubLink.deleteMany).toHaveBeenCalledWith({ where: { projectId: 'project-1' } });
    expect(prisma.progressSnapshot.deleteMany).toHaveBeenCalledWith({ where: { projectId: 'project-1' } });
    expect(prisma.linkSuggestion.deleteMany).toHaveBeenCalledWith({ where: { projectId: 'project-1' } });
    expect(prisma.task.deleteMany).toHaveBeenCalledWith({ where: { projectId: 'project-1' } });
    expect(prisma.member.deleteMany).toHaveBeenCalledWith({ where: { projectId: 'project-1' } });
    expect(prisma.project.delete).toHaveBeenCalledWith({ where: { id: 'project-1' } });
  });

  it('GitHub 로그인 아이디로 기존 사용자를 찾아 MEMBER로 추가한다', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: 'member-user-1' });
    prisma.member.findUnique.mockResolvedValue(null);
    prisma.member.create.mockResolvedValue({ id: 'member-1', role: MemberRole.MEMBER });

    await service.addMember('project-1', { githubLogin: 'NewMember' }, 'admin-1');

    expect(access.requireAdmin).toHaveBeenCalledWith('project-1', 'admin-1');
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { githubLogin: { equals: 'NewMember', mode: 'insensitive' } },
      select: { id: true },
    });
    expect(prisma.member.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { projectId: 'project-1', userId: 'member-user-1', role: MemberRole.MEMBER },
      }),
    );
  });

  it('이미 참여 중인 사용자를 다시 추가하면 409로 거부한다', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: 'member-user-1' });
    prisma.member.findUnique.mockResolvedValue({ id: 'member-1' });

    await expect(
      service.addMember('project-1', { githubLogin: 'member' }, 'admin-1'),
    ).rejects.toMatchObject({
      status: 409,
      response: { errorCode: ErrorCode.PROJECT_MEMBER_ALREADY_EXISTS },
    });
  });

  it('OWNER 역할은 초대나 역할 변경 값으로 지정할 수 없다', async () => {
    await expect(
      service.addMember(
        'project-1',
        { githubLogin: 'member', role: MemberRole.OWNER },
        'admin-1',
      ),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.INVALID_MEMBER_ROLE } });
  });

  it('프로젝트 OWNER 멤버는 역할 변경할 수 없다', async () => {
    prisma.member.findFirst.mockResolvedValue({ id: 'owner-member', role: MemberRole.OWNER });

    await expect(
      service.updateMember(
        'project-1',
        'owner-member',
        { role: MemberRole.ADMIN },
        'owner-1',
      ),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.PROJECT_OWNER_IMMUTABLE } });
    expect(prisma.member.update).not.toHaveBeenCalled();
  });

  it('ADMIN은 다른 사람을 ADMIN으로 초대할 수 없다', async () => {
    access.requireAdmin.mockResolvedValue(MemberRole.ADMIN);

    await expect(
      service.addMember('project-1', { githubLogin: 'member', role: MemberRole.ADMIN }, 'admin-1'),
    ).rejects.toMatchObject({
      status: 403,
      response: { errorCode: ErrorCode.PROJECT_OWNER_REQUIRED },
    });
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('OWNER는 ADMIN으로 초대할 수 있다', async () => {
    access.requireAdmin.mockResolvedValue(MemberRole.OWNER);
    prisma.user.findFirst.mockResolvedValue({ id: 'member-user-1' });
    prisma.member.findUnique.mockResolvedValue(null);
    prisma.member.create.mockResolvedValue({ id: 'member-1', role: MemberRole.ADMIN });

    await service.addMember('project-1', { githubLogin: 'member', role: MemberRole.ADMIN }, 'owner-1');

    expect(prisma.member.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ role: MemberRole.ADMIN }) }),
    );
  });

  it('역할 변경은 OWNER만 할 수 있다', async () => {
    access.requireAdmin.mockResolvedValue(MemberRole.ADMIN);
    prisma.member.findFirst.mockResolvedValue({
      id: 'member-1',
      role: MemberRole.MEMBER,
      userId: 'member-user-1',
    });

    await expect(
      service.updateMember('project-1', 'member-1', { role: MemberRole.ADMIN }, 'admin-1'),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.PROJECT_OWNER_REQUIRED } });
    expect(prisma.member.update).not.toHaveBeenCalled();
  });

  it('OWNER는 멤버 역할을 변경할 수 있다', async () => {
    access.requireAdmin.mockResolvedValue(MemberRole.OWNER);
    prisma.member.findFirst.mockResolvedValue({
      id: 'member-1',
      role: MemberRole.MEMBER,
      userId: 'member-user-1',
    });

    await service.updateMember('project-1', 'member-1', { role: MemberRole.ADMIN }, 'owner-1');

    expect(prisma.member.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'member-1' }, data: { role: MemberRole.ADMIN } }),
    );
  });

  it('ADMIN이 일반 멤버를 제거하면 담당 Task의 담당자를 비우고 memberId를 반환한다', async () => {
    access.requireMember.mockResolvedValue(MemberRole.ADMIN);
    prisma.member.findFirst.mockResolvedValue({
      id: 'member-1',
      role: MemberRole.MEMBER,
      userId: 'member-user-1',
    });

    await expect(service.removeMember('project-1', 'member-1', 'admin-1')).resolves.toEqual({
      id: 'member-1',
    });
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      where: { projectId: 'project-1', assigneeId: 'member-user-1' },
      data: { assigneeId: null },
    });
    expect(prisma.member.delete).toHaveBeenCalledWith({ where: { id: 'member-1' } });
  });

  it('일반 멤버는 다른 멤버를 제거할 수 없다', async () => {
    access.requireMember.mockResolvedValue(MemberRole.MEMBER);
    prisma.member.findFirst.mockResolvedValue({
      id: 'member-2',
      role: MemberRole.MEMBER,
      userId: 'other-user',
    });

    await expect(
      service.removeMember('project-1', 'member-2', 'member-user-1'),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED } });
    expect(prisma.member.delete).not.toHaveBeenCalled();
  });

  it('일반 멤버는 스스로 프로젝트에서 나갈 수 있다', async () => {
    access.requireMember.mockResolvedValue(MemberRole.MEMBER);
    prisma.member.findFirst.mockResolvedValue({
      id: 'member-1',
      role: MemberRole.MEMBER,
      userId: 'member-user-1',
    });

    await expect(
      service.removeMember('project-1', 'member-1', 'member-user-1'),
    ).resolves.toEqual({ id: 'member-1' });
    expect(prisma.member.delete).toHaveBeenCalledWith({ where: { id: 'member-1' } });
  });

  it('ADMIN은 다른 ADMIN을 제거할 수 없다', async () => {
    access.requireMember.mockResolvedValue(MemberRole.ADMIN);
    prisma.member.findFirst.mockResolvedValue({
      id: 'admin-member-2',
      role: MemberRole.ADMIN,
      userId: 'admin-2',
    });

    await expect(
      service.removeMember('project-1', 'admin-member-2', 'admin-1'),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.PROJECT_OWNER_REQUIRED } });
    expect(prisma.member.delete).not.toHaveBeenCalled();
  });

  it('OWNER는 스스로 나갈 수 없다', async () => {
    access.requireMember.mockResolvedValue(MemberRole.OWNER);
    prisma.member.findFirst.mockResolvedValue({
      id: 'owner-member',
      role: MemberRole.OWNER,
      userId: 'owner-1',
    });

    await expect(
      service.removeMember('project-1', 'owner-member', 'owner-1'),
    ).rejects.toMatchObject({ response: { errorCode: ErrorCode.PROJECT_OWNER_IMMUTABLE } });
  });
});
