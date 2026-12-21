import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { API_KEY_SCOPES } from '@civicconnect/shared';

const apiKeySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    keyPrefix: { type: String, required: true, trim: true },
    keyHash: { type: String, required: true, unique: true, select: false },
    scopes: {
      type: [{ type: String, enum: API_KEY_SCOPES }],
      required: true,
      default: ['open311:read'],
    },
    rateLimitPerMin: { type: Number, required: true, default: 60 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastUsedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: true,
  },
);

apiKeySchema.index({ createdAt: -1 });
apiKeySchema.index({ expiresAt: 1 }, { sparse: true });

export type ApiKeyFields = InferSchemaType<typeof apiKeySchema>;
export type ApiKeyDocument = HydratedDocument<ApiKeyFields>;

export const ApiKeyModel =
  (mongoose.models.ApiKey as mongoose.Model<ApiKeyFields> | undefined) ??
  mongoose.model<ApiKeyFields>('ApiKey', apiKeySchema);
