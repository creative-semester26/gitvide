import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Response } from 'express';
import { ErrorCode } from '../constants/error-code';
import { ApiErrorResponse } from '../dto/api-response.dto';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(caught: unknown, host: ArgumentsHost) {
    const exception = this.fromBodyParserError(caught);
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = isHttpException ? exception.getResponse() : null;

    const errorCode =
      (typeof body === 'object' && body && 'errorCode' in body && (body as any).errorCode) ||
      this.defaultErrorCode(status);

    const message =
      (typeof body === 'object' && body && 'message' in body && (body as any).message) ||
      (isHttpException ? exception.message : '서버 오류가 발생했습니다');

    const payload: ApiErrorResponse = {
      success: false,
      errorCode,
      message: Array.isArray(message) ? message.join(', ') : message,
    };

    response.status(status).json(payload);
  }

  /**
   * 본문이 크기 제한(기본 100KB)을 넘으면 body-parser가 HttpException이 아닌 오류를 던진다.
   * Nest는 잘못된 JSON(SyntaxError)만 400으로 바꿔 주므로, 그대로 두면 500이 나간다.
   */
  private fromBodyParserError(exception: unknown): unknown {
    if (exception instanceof Error && (exception as { type?: unknown }).type === 'entity.too.large') {
      return new PayloadTooLargeException({
        errorCode: ErrorCode.VALIDATION_ERROR,
        message: '요청 본문이 너무 큽니다. 내용을 줄여 다시 시도해 주세요.',
      });
    }
    return exception;
  }

  private defaultErrorCode(status: number): ErrorCode {
    switch (status) {
      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ErrorCode.NOT_FOUND;
      case HttpStatus.BAD_REQUEST:
        return ErrorCode.VALIDATION_ERROR;
      default:
        return ErrorCode.INTERNAL_SERVER_ERROR;
    }
  }
}
