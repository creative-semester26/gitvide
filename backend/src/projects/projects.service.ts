import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MemberRole, Prisma, ProjectVisibility } from '@prisma/client';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService, TaskTree } from '../ai/ai.service';
import { ErrorCode } from '../common/constants/error-code';
import { EncryptionService } from '../common/crypto/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { calculateProjectProgress, ProgressTaskInput } from '../progress/progress.calculator';
import { ProjectAccessService } from '../project-access/project-access.service';
import { TasksService } from '../tasks/tasks.service';
import {
  AddProjectMemberDto,
  CreateProjectDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
} from './dto/project.dto';

const PROJECT_FIELDS = {
  id: true,
  ownerId: true,
  name: true,
  description: true,
  visibility: true,
  repositoryFullName: true,
  lastSyncedAt: true,
  dueDate: true,
  discordWebhookUrl: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProjectSelect;

// Discord가 발급하는 웹훅 주소 형식. 다른 주소로 서버가 요청을 보내지 않도록(SSRF) 이 형식만 받는다.
const DISCORD_WEBHOOK_PATTERN =
  /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
const DUE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * DB 값을 응답 형태로 바꾼다.
 * - dueDate: 날짜만 의미가 있으므로 'YYYY-MM-DD' 문자열(없으면 null)
 * - discordWebhookUrl: 채널에 글을 쓸 수 있는 비밀 값이라 내려주지 않고, 설정 여부만 discordWebhookConfigured로 알린다
 */
const toProjectView = <T extends { dueDate: Date | null; discordWebhookUrl: string | null }>(
  project: T,
) => {
  const { discordWebhookUrl, dueDate, ...rest } = project;
  return {
    ...rest,
    dueDate: dueDate ? dueDate.toISOString().slice(0, 10) : null,
    discordWebhookConfigured: Boolean(discordWebhookUrl),
  };
};

const MEMBER_FIELDS = {
  id: true,
  role: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      githubId: true,
      githubLogin: true,
      name: true,
      profileUrl: true,
    },
  },
} satisfies Prisma.MemberSelect;

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiService,
    private readonly tasksService: TasksService,
    private readonly aiRateLimiter: AiRateLimiterService,
    private readonly projectAccess: ProjectAccessService,
    // Discord 웹훅 URL을 저장할 때만 쓴다
    private readonly encryption?: EncryptionService,
  ) {}

  async create(input: CreateProjectDto, userId: string) {
    const data = this.validateCreateInput(input);

    // Prisma nested write는 Project와 OWNER Member를 하나의 트랜잭션으로 처리한다.
    const project = await this.prisma.project.create({
      data: {
        ownerId: userId,
        ...data,
        members: { create: { userId, role: MemberRole.OWNER } },
      },
      select: PROJECT_FIELDS,
    });

    return { ...toProjectView(project), myRole: MemberRole.OWNER, memberCount: 1 };
  }

  async findMine(userId: string) {
    const projects = await this.prisma.project.findMany({
      where: {
        OR: [{ ownerId: userId }, { members: { some: { userId } } }],
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        ...PROJECT_FIELDS,
        members: { where: { userId }, select: { role: true }, take: 1 },
        _count: { select: { members: true } },
      },
    });

    // 목록 카드의 진행률 바용(11회차). 프로젝트마다 조회하지 않고 Task를 한 번에 읽어 프로젝트별로 나눈다.
    const tasksByProject = new Map<string, ProgressTaskInput[]>();
    if (projects.length > 0) {
      const tasks = await this.prisma.task.findMany({
        where: { projectId: { in: projects.map((project) => project.id) } },
        select: { id: true, projectId: true, parentId: true, status: true },
      });
      for (const { projectId, ...task } of tasks) {
        tasksByProject.set(projectId, [...(tasksByProject.get(projectId) ?? []), task]);
      }
    }

    return projects.map(({ members, _count, ...project }) => ({
      ...toProjectView(project),
      myRole: project.ownerId === userId ? MemberRole.OWNER : members[0]?.role,
      memberCount: _count.members,
      // 진행률 API(GET /projects/:id/progress)와 같은 규칙. 0~100 정수
      progress: calculateProjectProgress(tasksByProject.get(project.id) ?? []).projectProgress,
    }));
  }

  async findOne(projectId: string, userId: string) {
    const myRole = await this.projectAccess.requireMember(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        ...PROJECT_FIELDS,
        _count: { select: { members: true, tasks: true } },
      },
    });

    // 접근 검사 직후 삭제되는 극히 짧은 경쟁 상태도 404로 정리한다.
    if (!project) throw this.projectNotFound();

    const { _count, ...fields } = project;
    return {
      ...toProjectView(fields),
      myRole,
      memberCount: _count.members,
      taskCount: _count.tasks,
    };
  }

  async update(projectId: string, input: UpdateProjectDto, userId: string) {
    const myRole = await this.projectAccess.requireAdmin(projectId, userId);
    const data = this.validateUpdateInput(input);

    // 수정 응답도 상세 조회와 같은 형태로 돌려줘서 프론트가 기존 값에 덮어쓰지 않아도 되게 한다.
    const { _count, ...fields } = await this.prisma.project.update({
      where: { id: projectId },
      data,
      select: {
        ...PROJECT_FIELDS,
        _count: { select: { members: true, tasks: true } },
      },
    });
    return {
      ...toProjectView(fields),
      myRole,
      memberCount: _count.members,
      taskCount: _count.tasks,
    };
  }

  async remove(projectId: string, userId: string): Promise<{ id: string }> {
    await this.projectAccess.requireOwner(projectId, userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.githubLink.deleteMany({ where: { projectId } });
      await tx.progressSnapshot.deleteMany({ where: { projectId } });
      await tx.linkSuggestion.deleteMany({ where: { projectId } });
      await tx.task.deleteMany({ where: { projectId } });
      await tx.member.deleteMany({ where: { projectId } });
      await tx.project.delete({ where: { id: projectId } });
    });

    return { id: projectId };
  }

  async findMembers(projectId: string, userId: string) {
    await this.projectAccess.requireMember(projectId, userId);
    return this.prisma.member.findMany({
      where: { projectId },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: MEMBER_FIELDS,
    });
  }

  async addMember(projectId: string, input: AddProjectMemberDto, userId: string) {
    const myRole = await this.projectAccess.requireAdmin(projectId, userId);
    const githubLogin = this.requireText(input?.githubLogin, 'GitHub 로그인 아이디', 39);
    const role = this.validateAssignableRole(input?.role ?? MemberRole.MEMBER);
    // ADMIN이 다른 사람을 ADMIN으로 들이면 소유자 모르게 관리자가 늘어나므로 소유자만 허용한다.
    if (role === MemberRole.ADMIN) this.assertOwner(myRole);

    const user = await this.prisma.user.findFirst({
      where: { githubLogin: { equals: githubLogin, mode: 'insensitive' } },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException({
        errorCode: ErrorCode.USER_NOT_FOUND,
        message: '해당 GitHub 아이디로 가입한 사용자를 찾을 수 없습니다.',
      });
    }

    const existing = await this.prisma.member.findUnique({
      where: { userId_projectId: { userId: user.id, projectId } },
      select: { id: true },
    });
    if (existing) throw this.memberConflict();

    try {
      return await this.prisma.member.create({
        data: { projectId, userId: user.id, role },
        select: MEMBER_FIELDS,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw this.memberConflict();
      }
      throw error;
    }
  }

  async updateMember(
    projectId: string,
    memberId: string,
    input: UpdateProjectMemberDto,
    userId: string,
  ) {
    const myRole = await this.projectAccess.requireAdmin(projectId, userId);
    const role = this.validateAssignableRole(input?.role);
    const member = await this.findMemberOrThrow(projectId, memberId);
    this.assertNotOwner(member.role);
    // 역할 변경은 관리자 권한의 부여·회수이므로 소유자만 할 수 있다.
    this.assertOwner(myRole);

    return this.prisma.member.update({
      where: { id: memberId },
      data: { role },
      select: MEMBER_FIELDS,
    });
  }

  /**
   * 멤버 제거. 본인은 역할과 상관없이 스스로 나갈 수 있고(OWNER 제외),
   * 다른 멤버는 ADMIN 이상이 MEMBER를, OWNER가 ADMIN을 제거할 수 있다.
   * 제거된 멤버가 맡던 Task는 담당자를 비워, 프로젝트 밖 사용자가 담당자로 남지 않게 한다.
   */
  async removeMember(projectId: string, memberId: string, userId: string): Promise<{ id: string }> {
    const myRole = await this.projectAccess.requireMember(projectId, userId);
    const member = await this.findMemberOrThrow(projectId, memberId);
    this.assertNotOwner(member.role);

    if (member.userId !== userId) {
      this.assertAdmin(myRole);
      if (member.role === MemberRole.ADMIN) this.assertOwner(myRole);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.task.updateMany({
        where: { projectId, assigneeId: member.userId },
        data: { assigneeId: null },
      });
      await tx.member.delete({ where: { id: memberId } });
    });
    return { id: memberId };
  }

  async generateTaskTree(projectId: string, description: string, userId: string): Promise<TaskTree> {
    if (!description?.trim()) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '프로젝트 설명을 입력해 주세요.',
      });
    }

    await this.projectAccess.requireMember(projectId, userId);
    this.aiRateLimiter.consume(userId);

    const taskTree = await this.aiService.generateTaskTree(description.trim());
    await this.tasksService.createTaskTree(projectId, taskTree.tasks);
    return taskTree;
  }

  private validateCreateInput(input: CreateProjectDto) {
    return {
      name: this.requireText(input?.name, '프로젝트 이름', 100),
      description: this.optionalText(input?.description, '프로젝트 설명', 5000),
      visibility: this.validateVisibility(input?.visibility ?? ProjectVisibility.PRIVATE),
      repositoryFullName: this.validateRepositoryFullName(input?.repositoryFullName),
      dueDate: this.validateDueDate(input?.dueDate),
    };
  }

  private validateUpdateInput(input: UpdateProjectDto): Prisma.ProjectUpdateInput {
    if (!input || typeof input !== 'object') {
      throw this.validationError('수정할 프로젝트 정보를 입력해 주세요.');
    }

    const data: Prisma.ProjectUpdateInput = {};
    if ('name' in input) data.name = this.requireText(input.name, '프로젝트 이름', 100);
    if ('description' in input) {
      data.description = this.optionalText(input.description, '프로젝트 설명', 5000);
    }
    if ('visibility' in input) data.visibility = this.validateVisibility(input.visibility);
    if ('repositoryFullName' in input) {
      data.repositoryFullName = this.validateRepositoryFullName(input.repositoryFullName);
    }
    if ('dueDate' in input) data.dueDate = this.validateDueDate(input.dueDate);
    if ('discordWebhookUrl' in input) {
      data.discordWebhookUrl = this.encryptWebhookUrl(input.discordWebhookUrl);
    }

    if (Object.keys(data).length === 0) {
      throw this.validationError('수정할 프로젝트 정보를 입력해 주세요.');
    }
    return data;
  }

  private async findMemberOrThrow(projectId: string, memberId: string) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, projectId },
      select: { id: true, role: true, userId: true },
    });
    if (!member) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_MEMBER_NOT_FOUND,
        message: '프로젝트 멤버를 찾을 수 없습니다.',
      });
    }
    return member;
  }

  private assertNotOwner(role: MemberRole): void {
    if (role === MemberRole.OWNER) {
      throw new BadRequestException({
        errorCode: ErrorCode.PROJECT_OWNER_IMMUTABLE,
        message: '프로젝트 소유자의 역할을 변경하거나 소유자를 제거할 수 없습니다.',
      });
    }
  }

  private assertAdmin(role: MemberRole): void {
    if (role !== MemberRole.OWNER && role !== MemberRole.ADMIN) {
      throw new ForbiddenException({
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
        message: '프로젝트 관리자 권한이 필요합니다.',
      });
    }
  }

  private assertOwner(role: MemberRole): void {
    if (role !== MemberRole.OWNER) {
      throw new ForbiddenException({
        errorCode: ErrorCode.PROJECT_OWNER_REQUIRED,
        message: '관리자 권한의 부여·변경·회수는 프로젝트 소유자만 할 수 있습니다.',
      });
    }
  }

  private validateAssignableRole(role: MemberRole | undefined): MemberRole {
    if (role !== MemberRole.ADMIN && role !== MemberRole.MEMBER) {
      throw new BadRequestException({
        errorCode: ErrorCode.INVALID_MEMBER_ROLE,
        message: '멤버 역할은 ADMIN 또는 MEMBER만 지정할 수 있습니다.',
      });
    }
    return role;
  }

  private validateVisibility(value: ProjectVisibility | undefined): ProjectVisibility {
    if (value !== ProjectVisibility.PUBLIC && value !== ProjectVisibility.PRIVATE) {
      throw this.validationError('공개 범위는 PUBLIC 또는 PRIVATE여야 합니다.');
    }
    return value;
  }

  private validateRepositoryFullName(value: string | null | undefined): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.trim())) {
      throw this.validationError('저장소 이름은 owner/repository 형식이어야 합니다.');
    }
    return value.trim();
  }

  /** 'YYYY-MM-DD'만 받는다. null·빈 문자열은 마감일 해제 */
  private validateDueDate(value: string | null | undefined): Date | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !DUE_DATE_PATTERN.test(value)) {
      throw this.validationError('마감일은 YYYY-MM-DD 형식이어야 합니다.');
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    // 2026-02-30처럼 달력에 없는 날짜는 Date가 다음 달로 넘겨 버리므로 되돌려 비교한다
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw this.validationError('존재하지 않는 날짜입니다.');
    }
    return date;
  }

  /** Discord 웹훅 URL을 검증해 암호화한다. null·빈 문자열은 연결 해제 */
  private encryptWebhookUrl(value: string | null | undefined): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !DISCORD_WEBHOOK_PATTERN.test(value.trim())) {
      throw this.validationError(
        'Discord 웹훅 URL은 https://discord.com/api/webhooks/... 형식이어야 합니다.',
      );
    }
    if (!this.encryption) throw new Error('EncryptionService가 주입되지 않았습니다.');
    return this.encryption.encrypt(value.trim());
  }

  private optionalText(
    value: string | null | undefined,
    label: string,
    maxLength: number,
  ): string | null {
    if (value === undefined || value === null || value === '') return null;
    return this.requireText(value, label, maxLength);
  }

  private requireText(value: unknown, label: string, maxLength: number): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw this.validationError(`${label}을(를) 입력해 주세요.`);
    }
    const trimmed = value.trim();
    if (trimmed.length > maxLength) {
      throw this.validationError(`${label}은(는) ${maxLength}자 이하여야 합니다.`);
    }
    return trimmed;
  }

  private validationError(message: string): BadRequestException {
    return new BadRequestException({ errorCode: ErrorCode.VALIDATION_ERROR, message });
  }

  private projectNotFound(): NotFoundException {
    return new NotFoundException({
      errorCode: ErrorCode.PROJECT_NOT_FOUND,
      message: '프로젝트를 찾을 수 없습니다.',
    });
  }

  private memberConflict(): ConflictException {
    return new ConflictException({
      errorCode: ErrorCode.PROJECT_MEMBER_ALREADY_EXISTS,
      message: '이미 프로젝트에 참여 중인 사용자입니다.',
    });
  }
}
