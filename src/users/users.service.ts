import { Injectable, NotFoundException } from '@nestjs/common';
import { User } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-code';
import { EncryptionService } from '../common/crypto/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { UserProfileDto, toUserProfileDto } from './dto/user-profile.dto';

export interface GithubProfile {
  githubId: string;
  githubLogin: string;
  name: string;
  profileUrl: string | null;
  accessToken: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
  ) {}

  /**
   * GitHub 프로필 기준으로 사용자를 생성하거나 갱신한다.
   * githubId가 계정의 불변 식별자이므로(로그인 아이디는 변경 가능) 이 값을 기준으로 upsert 한다.
   */
  async upsertFromGithub(profile: GithubProfile): Promise<User> {
    // GitHub 토큰은 사용자의 저장소에 접근할 수 있는 값이므로 암호화해서 저장한다
    const accessToken = this.encryption.encrypt(profile.accessToken);

    return this.prisma.user.upsert({
      where: { githubId: profile.githubId },
      create: {
        githubId: profile.githubId,
        githubLogin: profile.githubLogin,
        name: profile.name,
        profileUrl: profile.profileUrl,
        accessToken,
      },
      // 재로그인 때마다 최신 프로필과 새 GitHub 토큰으로 갱신 (팀원 B가 이 토큰으로 GitHub API 호출)
      update: {
        githubLogin: profile.githubLogin,
        name: profile.name,
        profileUrl: profile.profileUrl,
        accessToken,
      },
    });
  }

  /** 반환되는 User의 accessToken은 암호문이다. 평문이 필요하면 getGithubAccessToken()을 쓸 것. */
  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /**
   * GitHub API 호출에 쓸 access token을 복호화해서 돌려준다. (팀원 B의 GitHub 연동용)
   * DB 컬럼을 직접 읽으면 암호문이 나오므로 반드시 이 메서드를 통해 꺼내야 한다.
   */
  async getGithubAccessToken(userId: string): Promise<string> {
    const user = await this.findById(userId);
    if (!user?.accessToken) {
      throw new NotFoundException({
        errorCode: ErrorCode.USER_NOT_FOUND,
        message: 'GitHub 연동 정보가 없습니다. 다시 로그인해 주세요.',
      });
    }

    return this.encryption.decrypt(user.accessToken);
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

  /** 모든 세션을 끊는다. Refresh 토큰을 지우고 tokenVersion을 올려 기존 Access 토큰도 무효화한다. */
  async revokeSessions(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        refreshTokenHash: null,
        refreshTokenExpiresAt: null,
        tokenVersion: { increment: 1 },
      },
    });
  }
}
