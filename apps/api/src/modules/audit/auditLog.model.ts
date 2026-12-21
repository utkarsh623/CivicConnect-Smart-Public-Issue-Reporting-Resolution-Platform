import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const auditLogSchema = new Schema(
  {
    actorId: { type: String, default: null, index: true },
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    ipHash: { type: String, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  },
);

auditLogSchema.index({ createdAt: -1 });

export type AuditLogFields = InferSchemaType<typeof auditLogSchema>;
export type AuditLogDocument = HydratedDocument<AuditLogFields>;

export const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<AuditLogFields> | undefined) ??
  mongoose.model<AuditLogFields>('AuditLog', auditLogSchema);
