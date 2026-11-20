import { Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { LinkSuggestionsService } from './link-suggestions.service';

/** 매핑 자동 추천 조회·수락·무시 (팀원 A, 11회차). 추천은 동기화가 만든다. */
@Controller('projects/:projectId/link-suggestions')
@UseGuards(JwtAuthGuard)
export class LinkSuggestionsController {
  constructor(private readonly suggestions: LinkSuggestionsService) {}

  @Get()
  list(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.suggestions.list(projectId, user.userId);
  }

  @Post(':suggestionId/accept')
  accept(
    @Param('projectId') projectId: string,
    @Param('suggestionId') suggestionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.suggestions.accept(projectId, suggestionId, user.userId);
  }

  @Post(':suggestionId/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(
    @Param('projectId') projectId: string,
    @Param('suggestionId') suggestionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.suggestions.dismiss(projectId, suggestionId, user.userId);
  }
}
