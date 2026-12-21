import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const scoringConfigDocSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'scoring' },
    config: { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: true,
    strict: true,
  },
);

export type ScoringConfigDocFields = InferSchemaType<typeof scoringConfigDocSchema>;
export type ScoringConfigDocument = HydratedDocument<ScoringConfigDocFields>;

export const ScoringConfigModel =
  (mongoose.models.ScoringConfig as mongoose.Model<ScoringConfigDocFields> | undefined) ??
  mongoose.model<ScoringConfigDocFields>('ScoringConfig', scoringConfigDocSchema);
