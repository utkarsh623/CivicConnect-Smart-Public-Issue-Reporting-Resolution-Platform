import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ISSUE_STATUSES, ROLES } from '@civicconnect/shared';

const issueHistorySchema = new Schema(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true, index: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorRole: { type: String, enum: ROLES, required: true },
    from: { type: String, enum: ISSUE_STATUSES, default: null },
    to: { type: String, enum: ISSUE_STATUSES, required: true },
    remarks: { type: String, trim: true, maxlength: 500, default: null },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  },
);

issueHistorySchema.index({ issueId: 1, createdAt: 1 });

export type IssueHistoryFields = InferSchemaType<typeof issueHistorySchema>;
export type IssueHistoryDocument = HydratedDocument<IssueHistoryFields>;

export const IssueHistoryModel =
  (mongoose.models.IssueHistory as mongoose.Model<IssueHistoryFields> | undefined) ??
  mongoose.model<IssueHistoryFields>('IssueHistory', issueHistorySchema);
