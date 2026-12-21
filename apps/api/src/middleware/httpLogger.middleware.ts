import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { logger as defaultLogger } from '../lib/logger.js';
import { getRequestId } from '../lib/requestContext.js';

export function createHttpLoggerMiddleware(logger: Logger = defaultLogger) {
  return pinoHttp({
    logger,
    genReqId: () => getRequestId() ?? '',
    customLogLevel: (req, res, err) => {
      if (err || res.statusCode >= 500) {
        return 'error';
      }
      if (res.statusCode >= 400) {
        return 'warn';
      }
      if (req.url === '/health' || req.url === '/api/v1/health') {
        return 'debug';
      }
      return 'info';
    },
  });
}
