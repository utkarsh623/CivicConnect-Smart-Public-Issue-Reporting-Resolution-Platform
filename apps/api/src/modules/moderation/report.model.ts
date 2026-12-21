import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import {
  ABUSE_REASON_CODES,
  ABUSE_REPORT_STATUSES,
  ABUSE_TARGET_TYPES,
} from '@civicconnect/shared';

const abuseReportSchema = new Schema(
  {
    targetType: { type: String, enum: ABUSE_TARGET_TYPES, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    issuePublicId: { type: String, default: null },
    targetSummary: { type: String, required: true, trim: true, maxlength: 160 },
    targetAuthorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, enum: ABUSE_REASON_CODES, required: true },
    details: { type: String, default: null, trim: true, maxlength: 500 },
    status: { type: String, enum: ABUSE_REPORT_STATUSES, default: 'PENDING', required: true },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedByRole: { type: String, default: null },
    decisionNote: { type: String, default: null, trim: true, maxlength: 500 },
    decidedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: true,
  },
);

abuseReportSchema.index({ status: 1, createdAt: -1 });
abuseReportSchema.index({ targetType: 1, targetId: 1, reporterId: 1 });

export type AbuseReportFields = InferSchemaType<typeof abuseReportSchema>;
export type AbuseReportDocument = HydratedDocument<AbuseReportFields>;

export const AbuseReportModel =
  (mongoose.models.AbuseReport as mongoose.Model<AbuseReportFields> | undefined) ??
  mongoose.model<AbuseReportFields>('AbuseReport', abuseReportSchema);
