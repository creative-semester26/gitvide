/** Access 토큰에 담기는 클레임. sub는 JWT 표준대로 사용자 식별자를 담는다. */
export interface JwtPayload {
  sub: string;
  githubId: string;
  /** 발급 당시 User.tokenVersion. 6주차 이전에 발급된 토큰에는 없으므로 0으로 간주한다. */
  ver?: number;
}

/** 인증된 요청에서 `@CurrentUser()`로 꺼내 쓰는 값. DB 조회 없이 토큰에서만 복원한다. */
export interface AuthenticatedUser {
  userId: string;
  githubId: string;
}

/** 서명 검증을 통과한 토큰의 내용. 세션 버전은 가드가 DB와 대조한 뒤 버린다. */
export interface VerifiedAccessToken extends AuthenticatedUser {
  tokenVersion: number;
}

/** 발급 결과. accessToken은 응답 본문으로, refreshToken은 httpOnly 쿠키로 나간다. */
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}
