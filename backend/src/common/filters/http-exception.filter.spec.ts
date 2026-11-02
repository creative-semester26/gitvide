import { Body, Controller, INestApplication, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'net';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { TokenService } from '../../auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ErrorCode } from '../constants/error-code';
import { TransformInterceptor } from '../interceptors/transform.interceptor';
import { HttpExceptionFilter } from './http-exception.filter';

/** 테스트 전용 서명 키. 실제 .env의 JWT_SECRET과 무관하다. */
const TEST_JWT_SECRET = 'http-exception-filter-spec-secret';

/** Express 기본 JSON 본문 제한(100KB)보다 크거나 작은 본문을 만든다 */
const jsonOfSize = (bytes: number) => JSON.stringify({ text: 'x'.repeat(bytes) });

const handled = jest.fn();

/** 본문 파싱·인증·예외 처리를 실제 HTTP로 확인하기 위한 테스트 전용 컨트롤러 */
@Controller('filter-spec')
class FilterSpecController {
  @Post('echo')
  echo(@Body() body: unknown) {
    handled(body);
    return { received: true };
  }

  @Post('protected')
  @UseGuards(JwtAuthGuard)
  protectedEcho(@Body() body: unknown) {
    handled(body);
    return { received: true };
  }

  @Post('not-found')
  notFound() {
    throw new NotFoundException({ errorCode: ErrorCode.PROJECT_NOT_FOUND, message: '프로젝트가 없습니다.' });
  }

  @Post('crash')
  crash() {
    throw new Error('예상하지 못한 오류');
  }
}

describe('HttpExceptionFilter (HTTP)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let jwt: JwtService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: TEST_JWT_SECRET, signOptions: { expiresIn: '5m' } })],
      controllers: [FilterSpecController],
      providers: [
        TokenService,
        JwtAuthGuard,
        {
          provide: PrismaService,
          useValue: { user: { findUnique: jest.fn(() => Promise.resolve({ tokenVersion: 0 })) } },
        },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    // main.ts와 같은 전역 응답 래핑·예외 필터
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    handled.mockClear();
  });

  const post = async (path: string, body?: string, headers: Record<string, string> = {}) => {
    const response = await fetch(`${baseUrl}/filter-spec/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
    });
    return { status: response.status, body: await response.json() };
  };

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  describe('요청 본문 크기 초과', () => {
    it('100KB를 넘는 본문은 500이 아닌 413과 공통 실패 형식으로 응답한다', async () => {
      const { status, body } = await post('echo', jsonOfSize(150 * 1024));

      expect(status).toBe(413);
      expect(body).toEqual({
        success: false,
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '요청 본문이 너무 큽니다. 내용을 줄여 다시 시도해 주세요.',
      });
      expect(handled).not.toHaveBeenCalled();
    });

    it('제한보다 작은 본문은 그대로 처리한다', async () => {
      const { status, body } = await post('echo', jsonOfSize(90 * 1024));

      expect(status).toBe(201);
      expect(body).toEqual({ success: true, data: { received: true }, message: '요청 성공' });
      expect(handled).toHaveBeenCalledTimes(1);
    });

    it('인증이 필요한 경로도 본문 파싱이 먼저라 413으로 응답한다', async () => {
      const { status, body } = await post('protected', jsonOfSize(150 * 1024));

      expect(status).toBe(413);
      expect(body.errorCode).toBe(ErrorCode.VALIDATION_ERROR);
      expect(handled).not.toHaveBeenCalled();
    });
  });

  describe('잘못된 JSON', () => {
    it('400 VALIDATION_ERROR로 응답한다', async () => {
      const { status, body } = await post('echo', '{"text":');

      expect(status).toBe(400);
      expect(body).toEqual({
        success: false,
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: expect.any(String),
      });
      expect(handled).not.toHaveBeenCalled();
    });
  });

  describe('인증 오류', () => {
    it('토큰이 없으면 401 TOKEN_MISSING', async () => {
      const { status, body } = await post('protected', '{}');

      expect(status).toBe(401);
      expect(body).toEqual({ success: false, errorCode: ErrorCode.TOKEN_MISSING, message: '로그인이 필요합니다.' });
    });

    it('서명이 다른 토큰은 401 TOKEN_INVALID', async () => {
      const forged = new JwtService({ secret: 'other-secret' }).sign({ sub: 'user-1', githubId: 'gh-1', ver: 0 });
      const { status, body } = await post('protected', '{}', bearer(forged));

      expect(status).toBe(401);
      expect(body.errorCode).toBe(ErrorCode.TOKEN_INVALID);
    });

    it('만료된 토큰은 401 TOKEN_EXPIRED', async () => {
      const expired = jwt.sign({ sub: 'user-1', githubId: 'gh-1', ver: 0 }, { expiresIn: '-1s' });
      const { status, body } = await post('protected', '{}', bearer(expired));

      expect(status).toBe(401);
      expect(body.errorCode).toBe(ErrorCode.TOKEN_EXPIRED);
    });

    it('유효한 토큰이면 통과한다', async () => {
      const token = jwt.sign({ sub: 'user-1', githubId: 'gh-1', ver: 0 });
      const { status } = await post('protected', '{"a":1}', bearer(token));

      expect(status).toBe(201);
      expect(handled).toHaveBeenCalledWith({ a: 1 });
    });
  });

  describe('기존 예외 처리', () => {
    it('errorCode를 지정한 HttpException은 상태와 코드를 그대로 쓴다', async () => {
      const { status, body } = await post('not-found', '{}');

      expect(status).toBe(404);
      expect(body).toEqual({
        success: false,
        errorCode: ErrorCode.PROJECT_NOT_FOUND,
        message: '프로젝트가 없습니다.',
      });
    });

    it('처리하지 못한 오류는 내부 메시지를 숨기고 500 INTERNAL_SERVER_ERROR', async () => {
      const { status, body } = await post('crash', '{}');

      expect(status).toBe(500);
      expect(body).toEqual({
        success: false,
        errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
        message: '서버 오류가 발생했습니다',
      });
    });
  });
});
