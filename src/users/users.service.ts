import { Injectable, NotFoundException } from '@nestjs/common';
import { User } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { PrismaService } from '../prisma/prisma.service';
import { UserProfileDto, toUserProfileDto } from './dto/user-profile.dto';

export interface GithubProfile {
  githubId: string;
  name: string;
  profileUrl: string | null;
  accessToken: string;
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GitHub 프로필 기준으로 사용자를 생성하거나 갱신한다.
   * githubId가 계정의 불변 식별자이므로(로그인 아이디는 변경 가능) 이 값을 기준으로 upsert 한다.
   */
  async upsertFromGithub(profile: GithubProfile): Promise<User> {
    return this.prisma.user.upsert({
      where: { githubId: profile.githubId },
      create: {
        githubId: profile.githubId,
        name: profile.name,
        profileUrl: profile.profileUrl,
        accessToken: profile.accessToken,
      },
      // 재로그인 때마다 최신 프로필과 새 GitHub 토큰으로 갱신 (팀원 B가 이 토큰으로 GitHub API 호출)
      update: {
        name: profile.name,
        profileUrl: profile.profileUrl,
        accessToken: profile.accessToken,
      },
    });
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /**
   * 토큰은 유효하지만 사용자가 DB에 없을 수 있다(탈퇴 등). 이 경우 404로 구분해 알린다.
   * 401로 내리면 프론트가 토큰 재발급을 시도하며 같은 실패를 반복한다.
   */
  async getProfile(id: string): Promise<UserProfileDto> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException({
        errorCode: ErrorCode.USER_NOT_FOUND,
        message: '사용자를 찾을 수 없습니다.',
      });
    }

    return toUserProfileDto(user);
  }

  async findByRefreshTokenHash(refreshTokenHash: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { refreshTokenHash } });
  }

  /** Refresh 토큰 발급·회전 시 해시와 만료 시각을 갱신한다. null을 넣으면 세션이 무효화된다. */
  async setRefreshToken(
    userId: string,
    refreshTokenHash: string | null,
    refreshTokenExpiresAt: Date | null,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash, refreshTokenExpiresAt },
    });
  }
}
