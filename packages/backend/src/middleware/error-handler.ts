/**
 * Global error handler middleware
 * Requirements: 1.3, 2.8
 */

import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

export function globalErrorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const traceId = uuidv4();
  console.error(`[${traceId}] Unhandled error:`, err.message, err.stack);
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred.',
    traceId,
  });
}
