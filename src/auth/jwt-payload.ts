/** Access 토큰에 담기는 클레임. sub는 JWT 표준대로 사용자 식별자를 담는다. */
export interface JwtPayload {
  sub: string;
  githubId: string;
}

/** 인증된 요청에서 `@CurrentUser()`로 꺼내 쓰는 값. DB 조회 없이 토큰에서만 복원한다. */
export interface AuthenticatedUser {
  userId: string;
  githubId: string;
}

/** 발급 결과. accessToken은 응답 본문으로, refreshToken은 httpOnly 쿠키로 나간다. */
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}
