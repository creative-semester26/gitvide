import { BadRequestException, Injectable } from '@nestjs/common';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import {
  hasRepositoryContent,
  RepositoryAnalysisInput,
  RepositoryContentEmptyError,
} from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubService } from '../github/github.service';
import {
  RepositoryTaskDraftResponseDto,
  toRepositoryTaskDraftResponseDto,
} from './dto/repository-task-draft.dto';

/**
 * 기존 레포에서 Task Tree 만들기 — 초안 생성 (10주차 팀원 B).
 * 1. 프로젝트 멤버·연동 저장소·요청자 GitHub 토큰 확인 (GithubService.getRepositoryContext)
 * 2. README와 열린 Issue(본문 포함)를 GitHub에서 조회
 * 3. 분석할 자료가 없으면 AI 호출 제한을 쓰지 않고 400으로 끝낸다
 * 4. AI 호출 제한(AiRateLimiterService)을 소비한 뒤 AiService.generateRepositoryTaskDraft 호출
 * 5. 초안을 그대로 돌려준다. Task·GithubLink는 저장하지 않는다(이 서비스는 PrismaService를 쓰지 않는다).
 *
 * GitHub 조회를 AI 호출 제한보다 먼저 하므로, GitHub 오류·빈 저장소로 실패한 요청은 호출 횟수를 쓰지 않는다.
 */
@Injectable()
export class RepositoryTaskDraftsService {
  constructor(
    private readonly github: GithubService,
    private readonly ai: AiService,
    private readonly aiRateLimiter: AiRateLimiterService,
  ) {}

  async createDraft(projectId: string, userId: string): Promise<RepositoryTaskDraftResponseDto> {
    const context = await this.github.getRepositoryContext(projectId, userId);
    const [readme, issues] = await Promise.all([
      this.github.getReadme(context),
      this.github.listOpenIssuesForAnalysis(context),
    ]);

    const input: RepositoryAnalysisInput = {
      repositoryFullName: context.fullName,
      readme,
      issues,
    };
    if (!hasRepositoryContent(input)) {
      throw this.emptyRepository();
    }

    this.aiRateLimiter.consume(userId);

    try {
      const draft = await this.ai.generateRepositoryTaskDraft(input);
      return toRepositoryTaskDraftResponseDto(context.fullName, readme, issues, draft);
    } catch (error) {
      // hasRepositoryContent와 같은 기준이라 보통은 오지 않지만, 오면 같은 400으로 맞춘다
      if (error instanceof RepositoryContentEmptyError) throw this.emptyRepository();
      throw error;
    }
  }

  private emptyRepository(): BadRequestException {
    return new BadRequestException({
      errorCode: ErrorCode.VALIDATION_ERROR,
      message: '연결된 저장소에 README와 열린 Issue가 없어 Task Tree를 만들 수 없습니다.',
    });
  }
}
