import { BadRequestException, Injectable } from '@nestjs/common';
import { AiRateLimiterService } from '../ai/ai-rate-limiter.service';
import { AiService } from '../ai/ai.service';
import {
  hasRepositoryContent,
  RepositoryAnalysisInput,
  RepositoryContentEmptyError,
  RepositoryDocumentsSource,
} from '../ai/repository-task-draft';
import { ErrorCode } from '../common/constants/error-code';
import { GithubTextFileDto, GithubTextFileError } from '../github/dto/github-text-file.dto';
import { GithubRepositoryContext, GithubService } from '../github/github.service';
import {
  RepositoryDocumentListResponseDto,
  RepositoryTaskDraftDocumentDto,
  RepositoryTaskDraftResponseDto,
  RepositoryTaskDraftSkippedDocumentDto,
  toRepositoryTaskDraftResponseDto,
} from './dto/repository-task-draft.dto';

/** 선택 문서 하나의 GitHub 조회 결과. 개별 파일 문제(GithubTextFileError)는 skipped로 바꾼다 */
type FetchedDocument =
  | { path: string; file: GithubTextFileDto }
  | { path: string; skipped: RepositoryTaskDraftSkippedDocumentDto };

/**
 * 기존 레포에서 Task Tree 만들기 — 초안 생성 (10주차 팀원 B).
 * 1. 프로젝트 멤버·연동 저장소·요청자 GitHub 토큰 확인 (GithubService.getRepositoryContext)
 * 2. README와 열린 Issue(본문 포함)를 GitHub에서 조회. 선택 문서(documentPaths, 11회차 B)가 있으면 함께 조회
 * 3. 분석할 자료가 없으면 AI 호출 제한을 쓰지 않고 400으로 끝낸다
 * 4. AI 호출 제한(AiRateLimiterService)을 소비한 뒤 AiService.generateRepositoryTaskDraft 호출
 * 5. 초안을 그대로 돌려준다. Task·GithubLink는 저장하지 않는다(이 서비스는 PrismaService를 쓰지 않는다).
 *
 * GitHub 조회를 AI 호출 제한보다 먼저 하므로, GitHub 오류·빈 저장소로 실패한 요청은 호출 횟수를 쓰지 않는다.
 * 선택 문서: 파일 하나를 읽을 수 없으면(없음·폴더·200KB 초과·텍스트 아님) 그 문서만 건너뛰고 skippedDocuments에 남긴다.
 * 토큰·권한·rate limit·5xx처럼 저장소 전체 문제는 README·Issue 조회와 같은 규칙(GITHUB_API_ERROR)으로 실패한다.
 * documentPaths가 없거나 빈 배열이면 GitHub 호출·AI 입력·응답이 문서 기능 이전과 똑같다.
 */
@Injectable()
export class RepositoryTaskDraftsService {
  constructor(
    private readonly github: GithubService,
    private readonly ai: AiService,
    private readonly aiRateLimiter: AiRateLimiterService,
  ) {}

  /** documentPaths는 parseDocumentPaths로 검증·중복 제거한 값이다(컨트롤러가 GitHub 호출 전에 검증한다) */
  async createDraft(
    projectId: string,
    userId: string,
    documentPaths: string[] = [],
  ): Promise<RepositoryTaskDraftResponseDto> {
    const context = await this.github.getRepositoryContext(projectId, userId);
    const [readme, issues, documents] = await Promise.all([
      this.github.getReadme(context),
      this.github.listOpenIssuesForAnalysis(context),
      this.fetchDocuments(context, documentPaths),
    ]);

    const input: RepositoryAnalysisInput = {
      repositoryFullName: context.fullName,
      readme,
      issues,
    };
    if (documentPaths.length > 0) {
      input.documents = documents.flatMap((doc) =>
        'file' in doc ? [{ path: doc.path, content: doc.file.content }] : [],
      );
    }
    if (!hasRepositoryContent(input)) {
      throw this.emptyRepository();
    }

    this.aiRateLimiter.consume(userId);

    try {
      const draft = await this.ai.generateRepositoryTaskDraft(input);
      const response = toRepositoryTaskDraftResponseDto(context.fullName, readme, issues, draft);
      // 문서를 고르지 않았으면 새 필드를 붙이지 않는다(기존 응답과 같다)
      if (documentPaths.length === 0) return response;
      return { ...response, ...this.documentMetadata(documents, draft.documents) };
    } catch (error) {
      // hasRepositoryContent와 같은 기준이라 보통은 오지 않지만, 오면 같은 400으로 맞춘다
      if (error instanceof RepositoryContentEmptyError) throw this.emptyRepository();
      throw error;
    }
  }

  /**
   * GET /projects/:projectId/repository-task-drafts/documents. 분석에 추가할 수 있는 .md/.txt 문서 목록.
   * README로 이미 분석하는 파일은 목록에서 뺀다(README 경로는 getReadme로 확인). AI 호출 제한을 쓰지 않는다.
   */
  async listDocuments(projectId: string, userId: string): Promise<RepositoryDocumentListResponseDto> {
    const context = await this.github.getRepositoryContext(projectId, userId);
    const [list, readme] = await Promise.all([
      this.github.listRepositoryTextFiles(context),
      this.github.getReadme(context),
    ]);

    return {
      files: readme ? list.files.filter((file) => file.path !== readme.path) : list.files,
      truncated: list.truncated,
      omittedFileCount: list.omittedFileCount,
    };
  }

  private fetchDocuments(context: GithubRepositoryContext, paths: string[]): Promise<FetchedDocument[]> {
    return Promise.all(
      paths.map((path) =>
        this.github.getRepositoryTextFile(context, path).then(
          (file): FetchedDocument => ({ path, file }),
          (error: unknown): FetchedDocument => {
            // 저장소 전체 문제(HttpException 등)는 그대로 던져 기존 오류 규칙을 따른다
            if (!(error instanceof GithubTextFileError)) throw error;
            return { path, skipped: { path, reason: error.reason } };
          },
        ),
      ),
    );
  }

  /** 요청 순서대로 AI에 넘긴 문서와 건너뛴 문서(GitHub 조회 단계 + AI 입력 단계)를 나눈다 */
  private documentMetadata(
    documents: FetchedDocument[],
    prepared: RepositoryDocumentsSource | undefined,
  ): { documents: RepositoryTaskDraftDocumentDto[]; skippedDocuments: RepositoryTaskDraftSkippedDocumentDto[] } {
    const included = new Map(prepared?.included.map((doc) => [doc.path, doc]) ?? []);
    const skippedInInput = new Map(prepared?.skipped.map((doc) => [doc.path, doc.reason]) ?? []);
    const result = {
      documents: [] as RepositoryTaskDraftDocumentDto[],
      skippedDocuments: [] as RepositoryTaskDraftSkippedDocumentDto[],
    };

    for (const doc of documents) {
      if ('skipped' in doc) {
        result.skippedDocuments.push(doc.skipped);
        continue;
      }
      const used = included.get(doc.path);
      if (used) {
        result.documents.push({ path: doc.path, htmlUrl: doc.file.htmlUrl, truncated: used.truncated });
      } else {
        result.skippedDocuments.push({ path: doc.path, reason: skippedInInput.get(doc.path) ?? 'EMPTY' });
      }
    }
    return result;
  }

  private emptyRepository(): BadRequestException {
    return new BadRequestException({
      errorCode: ErrorCode.VALIDATION_ERROR,
      message: '연결된 저장소에 README와 열린 Issue가 없어 Task Tree를 만들 수 없습니다.',
    });
  }
}
