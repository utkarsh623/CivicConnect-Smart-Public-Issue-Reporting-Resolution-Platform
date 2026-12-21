import { AuditLogModel } from './auditLog.model.js';

export async function recordAuditEvent(input: {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown> | null | undefined;
  after?: Record<string, unknown> | null | undefined;
  ipHash: string;
}): Promise<void> {
  await AuditLogModel.create({
    actorId: input.actorId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    before: input.before ?? null,
    after: input.after ?? null,
    ipHash: input.ipHash,
  });
}

export async function listAuditLogsPaginated(page: number, limit: number) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    AuditLogModel.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean().exec(),
    AuditLogModel.countDocuments().exec(),
  ]);

  return {
    items: items.map((doc) => ({
      id: doc._id.toString(),
      actorId: doc.actorId ?? null,
      action: doc.action,
      targetType: doc.targetType,
      targetId: doc.targetId,
      before: (doc.before as Record<string, unknown> | null | undefined) ?? null,
      after: (doc.after as Record<string, unknown> | null | undefined) ?? null,
      createdAt: doc.createdAt.toISOString(),
    })),
    total,
  };
}
