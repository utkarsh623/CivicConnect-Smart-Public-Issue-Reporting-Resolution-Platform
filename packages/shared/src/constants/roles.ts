import { z } from 'zod';

export const ROLES = [
  'CITIZEN',
  'DEPARTMENT_STAFF',
  'DEPARTMENT_MANAGER',
  'STATE_ADMIN',
  'SUPER_ADMIN',
  'MODERATOR',
] as const;

export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;
