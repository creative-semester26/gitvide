import { Module } from '@nestjs/common';
import { TokenModule } from '../auth/token.module';
import { ProjectAccessModule } from '../project-access/project-access.module';
import { LinkSuggestionsController } from './link-suggestions.controller';
import { LinkSuggestionsService } from './link-suggestions.service';

/** 매핑 자동 추천 API (팀원 A, 11회차). 추천 저장은 SyncsModule이 한다. */
@Module({
  imports: [TokenModule, ProjectAccessModule],
  controllers: [LinkSuggestionsController],
  providers: [LinkSuggestionsService],
})
export class LinkSuggestionsModule {}
