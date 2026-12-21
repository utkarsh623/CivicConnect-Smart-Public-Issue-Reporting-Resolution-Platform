import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const ACTION_TOKEN_TYPES = ['VERIFY_EMAIL', 'RESET_PASSWORD'] as const;
export type ActionTokenType = (typeof ACTION_TOKEN_TYPES)[number];

const actionTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ACTION_TOKEN_TYPES, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: true,
  },
);

actionTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type ActionTokenFields = InferSchemaType<typeof actionTokenSchema>;
export type ActionTokenDocument = HydratedDocument<ActionTokenFields>;

export const ActionTokenModel =
  (mongoose.models.ActionToken as mongoose.Model<ActionTokenFields> | undefined) ??
  mongoose.model<ActionTokenFields>('ActionToken', actionTokenSchema);
