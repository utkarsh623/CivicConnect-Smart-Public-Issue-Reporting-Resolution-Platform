import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import {
  AUTHORITY_TYPES,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ONBOARDING_STATUSES,
} from '@civicconnect/shared';

const slaRuleSchema = new Schema(
  {
    category: { type: String, enum: ISSUE_CATEGORIES, required: true },
    severity: { type: String, enum: ISSUE_SEVERITIES, required: true },
    hours: { type: Number, required: true, min: 1, max: 720 },
  },
  { _id: false },
);

const authoritySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150, unique: true },
    type: { type: String, enum: AUTHORITY_TYPES, required: true },
    stateName: { type: String, required: true, trim: true, maxlength: 80, index: true },
    geoUnitIds: [{ type: Schema.Types.ObjectId, ref: 'GeoUnit', required: true }],
    // Optional GeoJSON Polygon/MultiPolygon stored only when provided (sparse 2dsphere index)
    coverage: { type: Schema.Types.Mixed, default: undefined },
    contactEmails: [{ type: String, trim: true, lowercase: true }],
    categories: [{ type: String, enum: ISSUE_CATEGORIES, required: true }],
    onboardingStatus: {
      type: String,
      enum: ONBOARDING_STATUSES,
      default: 'LISTED',
      required: true,
    },
    defaultSlaHours: { type: Number, default: 72, min: 1, max: 720, required: true },
    slaRules: { type: [slaRuleSchema], default: [] },
    isActive: { type: Boolean, default: true, required: true },
  },
  {
    timestamps: true,
    strict: true,
  },
);

authoritySchema.index({ geoUnitIds: 1, onboardingStatus: 1 });
authoritySchema.index({ stateName: 1, onboardingStatus: 1 });
authoritySchema.index({ coverage: '2dsphere' }, { sparse: true });

export type AuthorityFields = InferSchemaType<typeof authoritySchema>;
export type AuthorityDocument = HydratedDocument<AuthorityFields>;

export const AuthorityModel =
  (mongoose.models.Authority as mongoose.Model<AuthorityFields> | undefined) ??
  mongoose.model<AuthorityFields>('Authority', authoritySchema);
