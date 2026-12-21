import type { PolicyActor } from '@civicconnect/shared';

export interface AuthenticatedRequestUser extends PolicyActor {
  email: string;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedRequestUser;
    }
  }
}

export {};
