import type http from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { Server, type Socket } from 'socket.io';
import { REALTIME_PATH } from '@civicconnect/shared';
import { ACCESS_COOKIE_NAME } from '../../lib/cookies.js';
import { verifyAccessToken } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';
import { findActiveUserById } from '../users/user.repository.js';

export function parseCookieHeader(rawCookie: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawCookie) return out;
  for (const part of rawCookie.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

export interface RealtimeEmitter {
  emitToUser(userId: string, event: string, payload: unknown): void;
  emitToRoom(room: string, event: string, payload: unknown): void;
}

export interface RealtimeHub extends RealtimeEmitter {
  readonly io: Server;
  close(): Promise<void>;
}

export function createRealtimeHub(options: {
  httpServer: http.Server;
  corsOrigins: string[];
  jwtAccessSecret: string;
  redisPubClient?: Redis | null | undefined;
  redisSubClient?: Redis | null | undefined;
  customAdapter?: Parameters<Server['adapter']>[0] | undefined;
}): RealtimeHub {
  const io = new Server(options.httpServer, {
    path: REALTIME_PATH,
    cors: {
      origin: options.corsOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  if (options.customAdapter) {
    io.adapter(options.customAdapter);
  } else if (
    options.redisPubClient &&
    options.redisSubClient &&
    options.redisPubClient.status === 'ready' &&
    options.redisSubClient.status === 'ready'
  ) {
    io.adapter(createAdapter(options.redisPubClient, options.redisSubClient));
    logger.info('Socket.IO Redis adapter attached');
  }

  // Authenticate every WebSocket handshake via the same HttpOnly cc_access cookie
  io.use((socket: Socket, next) => {
    void (async () => {
      try {
        const cookies = parseCookieHeader(socket.handshake.headers.cookie);
        const rawToken = cookies[ACCESS_COOKIE_NAME] ?? '';
        if (!rawToken) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        const payload = await verifyAccessToken(rawToken, options.jwtAccessSecret);
        const user = await findActiveUserById(payload.sub);
        if (!user) {
          next(new Error('UNAUTHORIZED'));
          return;
        }

        // Assign private rooms strictly server-side; never trust client-sent room names
        await socket.join(`user:${user.id}`);
        if (
          user.authorityId &&
          (user.role === 'DEPARTMENT_STAFF' || user.role === 'DEPARTMENT_MANAGER')
        ) {
          await socket.join(`authority:${user.authorityId}`);
        }
        if (user.state && user.role === 'STATE_ADMIN') {
          await socket.join(`state:${user.state}`);
        }
        if (user.role === 'MODERATOR' || user.role === 'SUPER_ADMIN') {
          await socket.join(`role:${user.role}`);
        }

        socket.data = { userId: user.id, role: user.role };
        next();
      } catch {
        next(new Error('UNAUTHORIZED'));
      }
    })();
  });

  return {
    io,
    emitToUser(userId, event, payload) {
      io.to(`user:${userId}`).emit(event, payload);
    },
    emitToRoom(room, event, payload) {
      io.to(room).emit(event, payload);
    },
    async close() {
      await io.close();
    },
  };
}
