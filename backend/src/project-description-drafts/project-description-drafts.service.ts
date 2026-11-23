import { BadRequestException, Injectable } from '@nestjs/common';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import {
  hasProjectDescriptionContent,
  ProjectDescriptionContentEmptyError,
  ProjectDescriptionDraftInput,
} from '../ai/project-description-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubTextFileDto, GithubTextFileError } from '../github/dto/github-text-file.dto';
import { GithubRepositoryContext, GithubService } from '../github/github.service';
import {
  ProjectDescriptionDraftResponseDto,
  ProjectDescriptionSkippedDocumentDto,
} from './dto/project-description-draft.dto';

type FetchedDocument =
  | { path: string; file: GithubTextFileDto }
  | { path: string; skipped: ProjectDescriptionSkippedDocumentDto };

/**
 * 연결 저장소 문서로 프로젝트 제목·설명 초안 만들기 (12회차 팀원 A, 새 프로젝트 만들기 2단계).
 * 1. 프로젝트 멤버·연동 저장소·요청자 GitHub 토큰 확인 (GithubService.getRepositoryContext)
 * 2. README와 고른 문서(documentPaths, 최대 3개)를 GitHub에서 읽는다
 *    - 문서 목록은 B의 GET /projects/:projectId/repository-task-drafts/documents를 그대로 쓴다
 *    - 파일 하나를 읽을 수 없으면 그 문서만 건너뛰고 skippedDocuments에 남긴다(Task Tree 초안과 같은 규칙)
 * 3. 읽을 내용이 없으면 AI 호출 제한을 쓰지 않고 400으로 끝낸다
 * 4. AI 호출 제한을 소비한 뒤 AiService.generateProjectDescriptionDraft 호출
 * 5. 초안을 그대로 돌려준다. DB에 쓰지 않는다(이 서비스는 PrismaService를 쓰지 않는다).
 *    저장은 화면이 사용자 확인을 받은 뒤 PATCH /projects/:projectId 로 한다.
 */
@Injectable()
export class ProjectDescriptionDraftsService {
  constructor(
    private readonly github: GithubService,
    private readonly ai: AiService,
    private readonly aiRateLimiter: AiRateLimiterService,
  ) {}

  /** documentPaths는 parseDocumentPaths로 검증·중복 제거한 값이다(컨트롤러가 GitHub 호출 전에 검증한다) */
  async generate(
    projectId: string,
    userId: string,
    documentPaths: string[] = [],
  ): Promise<ProjectDescriptionDraftResponseDto> {
    const context = await this.github.getRepositoryContext(projectId, userId);
    const [readme, fetched] = await Promise.all([
      this.github.getReadme(context),
      this.fetchDocuments(context, documentPaths),
    ]);

    const input: ProjectDescriptionDraftInput = {
      repositoryFullName: context.fullName,
      readme: readme ? { path: readme.path, content: readme.content } : null,
      documents: fetched.flatMap((doc) => ('file' in doc ? [{ path: doc.path, content: doc.file.content }] : [])),
    };
    if (!hasProjectDescriptionContent(input)) {
      throw this.emptyRepository();
    }

    this.aiRateLimiter.consume(userId);

    let draft;
    try {
      draft = await this.ai.generateProjectDescriptionDraft(input);
    } catch (error) {
      // hasProjectDescriptionContent와 같은 기준이라 보통은 오지 않지만, 오면 같은 400으로 맞춘다
      if (error instanceof ProjectDescriptionContentEmptyError) throw this.emptyRepository();
      throw error;
    }

    const htmlUrls = new Map(fetched.flatMap((doc) => ('file' in doc ? [[doc.path, doc.file.htmlUrl]] : [])));
    return {
      repositoryFullName: context.fullName,
      name: draft.name,
      description: draft.description,
      readme: draft.source.readme
        ? { path: draft.source.readme.path, htmlUrl: readme?.htmlUrl ?? null, truncated: draft.source.readme.truncated }
        : null,
      documents: draft.source.documents.map((doc) => ({
        path: doc.path,
        htmlUrl: htmlUrls.get(doc.path) ?? null,
        truncated: doc.truncated,
      })),
      // GitHub 조회 단계에서 건너뛴 문서 → AI 입력 단계에서 건너뛴 문서 순
      skippedDocuments: [
        ...fetched.flatMap((doc) => ('skipped' in doc ? [doc.skipped] : [])),
        ...draft.source.skipped,
      ],
    };
  }

  private fetchDocuments(context: GithubRepositoryContext, paths: string[]): Promise<FetchedDocument[]> {
    return Promise.all(
      paths.map((path) =>
        this.github.getRepositoryTextFile(context, path).then(
          (file): FetchedDocument => ({ path, file }),
          (error: unknown): FetchedDocument => {
            // 저장소 전체 문제(토큰·권한·rate limit 등)는 그대로 던져 기존 오류 규칙(GITHUB_API_ERROR)을 따른다
            if (!(error instanceof GithubTextFileError)) throw error;
            return { path, skipped: { path, reason: error.reason } };
          },
        ),
      ),
    );
  }

  private emptyRepository(): BadRequestException {
    return new BadRequestException({
      errorCode: ErrorCode.VALIDATION_ERROR,
      message: '연결된 저장소에 README나 읽을 수 있는 문서가 없어 프로젝트 설명을 만들 수 없습니다.',
    });
  }
}
