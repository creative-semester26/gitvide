import { User } from '@prisma/client';

/**
 * 클라이언트에 내려가는 사용자 정보.
 * User 엔티티를 그대로 반환하면 accessToken/refreshTokenHash가 함께 나가므로 반드시 이 형태로 변환한다.
 */
export interface UserProfileDto {
  id: string;
  githubId: string;
  githubLogin: string | null;
  name: string;
  profileUrl: string | null;
  /** GitHub 계정 연동 상태 (토큰 보유 여부). 토큰 값 자체는 내려보내지 않는다. */
  githubConnected: boolean;
  createdAt: Date;
}

export const toUserProfileDto = (user: User): UserProfileDto => ({
  id: user.id,
  githubId: user.githubId,
  githubLogin: user.githubLogin,
  name: user.name,
  profileUrl: user.profileUrl,
  githubConnected: Boolean(user.accessToken),
  createdAt: user.createdAt,
});
