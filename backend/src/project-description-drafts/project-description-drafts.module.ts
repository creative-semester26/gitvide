import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { TokenModule } from '../auth/token.module';
import { GithubModule } from '../github/github.module';
import { ProjectDescriptionDraftsController } from './project-description-drafts.controller';
import { ProjectDescriptionDraftsService } from './project-description-drafts.service';

/**
 * 연결 저장소 문서로 프로젝트 제목·설명 초안 만들기 (팀원 A, 12회차).
 * POST /projects/:projectId/description-drafts — GithubModule(저장소 확인·README·문서), AiModule(AI·호출 제한).
 * 저장은 projects 모듈의 PATCH /projects/:projectId 가 하므로 이 모듈은 DB를 쓰지 않는다.
 */
@Module({
  imports: [TokenModule, GithubModule, AiModule],
  controllers: [ProjectDescriptionDraftsController],
  providers: [ProjectDescriptionDraftsService],
})
export class ProjectDescriptionDraftsModule {}
