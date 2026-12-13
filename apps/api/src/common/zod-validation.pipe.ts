import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { ErrorCode } from '@zoomle/contracts';
import type { ZodSchema } from 'zod';

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Input validation failed',
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || 'root',
          issue: issue.message,
        })),
      });
    }
    return parsed.data;
  }
}
