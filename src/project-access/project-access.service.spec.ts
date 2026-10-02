import { MemberRole } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessService } from './project-access.service';

describe('ProjectAccessService', () => {
  let findUnique: jest.Mock;
  let service: ProjectAccessService;

  beforeEach(() => {
    findUnique = jest.fn();
    service = new ProjectAccessService({ project: { findUnique } } as unknown as PrismaService);
  });

  it('ownerId가 일치하면 Member row가 없어도 OWNER로 판단한다', async () => {
    findUnique.mockResolvedValue({ ownerId: 'owner-1', members: [] });
    await expect(service.requireMember('project-1', 'owner-1')).resolves.toBe(MemberRole.OWNER);
  });

  it('멤버의 역할을 반환한다', async () => {
    findUnique.mockResolvedValue({ ownerId: 'owner-1', members: [{ role: MemberRole.MEMBER }] });
    await expect(service.requireMember('project-1', 'member-1')).resolves.toBe(MemberRole.MEMBER);
  });

  it('존재하지 않는 프로젝트는 PROJECT_NOT_FOUND로 거부한다', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.requireMember('missing', 'user-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_NOT_FOUND },
    });
  });

  it('비멤버는 PROJECT_ACCESS_DENIED로 거부한다', async () => {
    findUnique.mockResolvedValue({ ownerId: 'owner-1', members: [] });
    await expect(service.requireMember('project-1', 'outsider')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
  });

  it('일반 멤버는 관리자 작업을 할 수 없다', async () => {
    findUnique.mockResolvedValue({ ownerId: 'owner-1', members: [{ role: MemberRole.MEMBER }] });
    await expect(service.requireAdmin('project-1', 'member-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_ACCESS_DENIED },
    });
  });

  it('ADMIN은 관리자 작업을 할 수 있다', async () => {
    findUnique.mockResolvedValue({ ownerId: 'owner-1', members: [{ role: MemberRole.ADMIN }] });
    await expect(service.requireAdmin('project-1', 'admin-1')).resolves.toBe(MemberRole.ADMIN);
  });

  it('OWNER가 아니면 소유자 전용 작업을 거부한다', async () => {
    findUnique.mockResolvedValue({ ownerId: 'owner-1', members: [{ role: MemberRole.ADMIN }] });
    await expect(service.requireOwner('project-1', 'admin-1')).rejects.toMatchObject({
      response: { errorCode: ErrorCode.PROJECT_OWNER_REQUIRED },
    });
  });
});
