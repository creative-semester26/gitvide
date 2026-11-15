import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiModule } from '../ai/ai.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TaskIssueAiDraftsController } from './task-issue-ai-drafts.controller';
import { TaskIssueAiDraftsModule } from './task-issue-ai-drafts.module';
import { TaskIssueAiDraftsService } from './task-issue-ai-drafts.service';

/**
 * 실제 모듈 구성(AppModule에 등록하는 것과 같은 imports)으로 의존성 주입이 맞는지 확인한다.
 * .env는 읽지 않고 가짜 설정값만 쓴다. PrismaService는 첫 쿼리 전까지 DB에 연결하지 않는다.
 */
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn(),
}));

describe('TaskIssueAiDraftsModule', () => {
  it('GithubModule·AiModule·TokenModule만으로 만들 수 있고 기존 AI 기능과 같은 호출 제한을 쓴다', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              JWT_SECRET: 'test-secret',
              TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
              OPENAI_API_KEY: 'test-api-key',
              OPENAI_MODEL: 'test-model',
            }),
          ],
        }),
        PrismaModule,
        TaskIssueAiDraftsModule,
        AiModule,
      ],
    }).compile();

    expect(moduleRef.get(TaskIssueAiDraftsController)).toBeInstanceOf(TaskIssueAiDraftsController);
    expect(moduleRef.get(TaskIssueAiDraftsService)).toBeInstanceOf(TaskIssueAiDraftsService);

    const limiterInModule = moduleRef.select(TaskIssueAiDraftsModule).get(AiRateLimiterService);
    const limiterInAiModule = moduleRef.select(AiModule).get(AiRateLimiterService);
    expect(limiterInModule).toBe(limiterInAiModule);

    await moduleRef.close();
  });
});
