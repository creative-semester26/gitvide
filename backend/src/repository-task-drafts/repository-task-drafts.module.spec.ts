import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiModule } from '../ai/ai.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RepositoryTaskDraftApplyService } from './repository-task-draft-apply.service';
import { RepositoryTaskDraftsController } from './repository-task-drafts.controller';
import { RepositoryTaskDraftsModule } from './repository-task-drafts.module';
import { RepositoryTaskDraftsService } from './repository-task-drafts.service';

/**
 * 실제 모듈 구성(AppModule에 등록하는 것과 같은 imports)으로 의존성 주입이 맞는지 확인한다.
 * .env는 읽지 않고 가짜 설정값만 쓴다. PrismaService는 첫 쿼리 전까지 DB에 연결하지 않는다.
 */
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn(),
}));

describe('RepositoryTaskDraftsModule', () => {
  it('GithubModule·AiModule·TokenModule만으로 컨트롤러와 서비스를 만들 수 있다(projects 모듈 불필요)', async () => {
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
        RepositoryTaskDraftsModule,
        // 기존 AI Task 생성(ProjectsModule)도 AiModule을 import한다. 같은 인스턴스를 쓰는지 확인하려고 함께 둔다
        AiModule,
      ],
    }).compile();

    expect(moduleRef.get(RepositoryTaskDraftsController)).toBeInstanceOf(RepositoryTaskDraftsController);
    expect(moduleRef.get(RepositoryTaskDraftsService)).toBeInstanceOf(RepositoryTaskDraftsService);
    // 저장 API는 TasksModule·GithubLinkModule까지 주입받는다
    expect(moduleRef.get(RepositoryTaskDraftApplyService)).toBeInstanceOf(RepositoryTaskDraftApplyService);

    // AI 호출 제한은 기존 AI Task 생성과 같은 인스턴스(같은 사용자별 한도)를 쓴다
    const limiterInDrafts = moduleRef.select(RepositoryTaskDraftsModule).get(AiRateLimiterService);
    const limiterInAiModule = moduleRef.select(AiModule).get(AiRateLimiterService);
    expect(limiterInDrafts).toBe(limiterInAiModule);

    await moduleRef.close();
  });
});
