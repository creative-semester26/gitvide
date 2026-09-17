import { Injectable } from '@nestjs/common';
import { User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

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
