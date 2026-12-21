import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const upvoteSchema = new Schema(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  },
);

upvoteSchema.index({ issueId: 1, userId: 1 }, { unique: true });
upvoteSchema.index({ userId: 1, createdAt: -1 });

export type UpvoteFields = InferSchemaType<typeof upvoteSchema>;
export type UpvoteDocument = HydratedDocument<UpvoteFields>;

export const UpvoteModel =
  (mongoose.models.Upvote as mongoose.Model<UpvoteFields> | undefined) ??
  mongoose.model<UpvoteFields>('Upvote', upvoteSchema);
