import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { COMMENT_KINDS, ROLES } from '@civicconnect/shared';

const commentAttachmentSchema = new Schema(
  {
    objectKey: { type: String, required: true },
    url: { type: String, required: true },
    thumbUrl: { type: String, required: true },
  },
  { _id: false },
);

const commentSchema = new Schema(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorFirstName: { type: String, required: true, trim: true, maxlength: 80 },
    authorRole: { type: String, enum: ROLES, required: true },
    body: { type: String, required: true, trim: true, maxlength: 1500 },
    kind: { type: String, enum: COMMENT_KINDS, default: 'PUBLIC', required: true },
    attachments: { type: [commentAttachmentSchema], default: [] },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  },
);

commentSchema.index({ issueId: 1, createdAt: 1 });

export type CommentFields = InferSchemaType<typeof commentSchema>;
export type CommentDocument = HydratedDocument<CommentFields>;

export const CommentModel =
  (mongoose.models.Comment as mongoose.Model<CommentFields> | undefined) ??
  mongoose.model<CommentFields>('Comment', commentSchema);
