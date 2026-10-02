import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MemberRole } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProjectAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async requireMember(projectId: string, userId: string): Promise<MemberRole> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        ownerId: true,
        members: {
          where: { userId },
          select: { role: true },
          take: 1,
        },
      },
    });

    if (!project) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트를 찾을 수 없습니다.',
      });
    }

    // 기존 프로젝트에 OWNER Member row가 없더라도 ownerId는 항상 소유권의 기준이다.
    if (project.ownerId === userId) {
      return MemberRole.OWNER;
    }

    const role = project.members[0]?.role;
    if (!role) {
      throw new ForbiddenException({
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
        message: '이 프로젝트에 접근할 권한이 없습니다.',
      });
    }

    return role;
  }

  async requireAdmin(projectId: string, userId: string): Promise<MemberRole> {
    const role = await this.requireMember(projectId, userId);
    if (role !== MemberRole.OWNER && role !== MemberRole.ADMIN) {
      throw new ForbiddenException({
        errorCode: ErrorCode.PROJECT_ACCESS_DENIED,
        message: '프로젝트 관리자 권한이 필요합니다.',
      });
    }
    return role;
  }

  async requireOwner(projectId: string, userId: string): Promise<void> {
    const role = await this.requireMember(projectId, userId);
    if (role !== MemberRole.OWNER) {
      throw new ForbiddenException({
        errorCode: ErrorCode.PROJECT_OWNER_REQUIRED,
        message: '프로젝트 소유자만 수행할 수 있습니다.',
      });
    }
  }
}
