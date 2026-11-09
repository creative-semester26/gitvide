import {
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/jwt-payload';
import { ErrorCode } from '../common/constants/error-code';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { DailyJobResultDto, DailyJobsService } from './daily-jobs.service';
import { DiscordService, DiscordSummaryResultDto } from './discord.service';

/** Discord 요약 지금 보내기. 프로젝트 설정 화면의 "테스트 전송" 버튼용 (OWNER·ADMIN). */
@Controller('projects/:projectId/discord-summaries')
@UseGuards(JwtAuthGuard)
export class DiscordSummariesController {
  constructor(private readonly discord: DiscordService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  send(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DiscordSummaryResultDto> {
    return this.discord.sendNow(projectId, user.userId);
  }
}

/**
 * 외부 크론이 일일 작업을 깨우는 경로. 사용자 로그인 대신 CRON_SECRET 헤더로 확인한다.
 * CRON_SECRET이 없으면 이 경로는 항상 거절한다(설정하지 않은 배포에서 누구나 부를 수 없도록).
 */
@Controller('internal/daily-jobs')
export class DailyJobsController {
  constructor(
    private readonly dailyJobs: DailyJobsService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  run(@Headers('x-cron-secret') secret: string | undefined): Promise<DailyJobResultDto> {
    const expected = this.config.get<string>('CRON_SECRET');
    if (!expected || !secret || !isEqual(secret, expected)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: '일일 작업을 실행할 권한이 없습니다.',
      });
    }
    return this.dailyJobs.run();
  }
}

function isEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
