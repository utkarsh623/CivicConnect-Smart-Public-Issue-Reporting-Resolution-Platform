import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  ISSUE_VISIBILITIES,
  LOCATION_SOURCES,
  REJECTION_REASON_CODES,
  ROUTING_STATUSES,
  SLA_STATES,
} from '@civicconnect/shared';

const issueImageSchema = new Schema(
  {
    objectKey: { type: String, required: true },
    url: { type: String, required: true },
    thumbUrl: { type: String, required: true },
    exifPresent: { type: Boolean, default: false, required: true },
    takenAt: { type: Date, default: null },
  },
  { _id: false },
);

const possibleDuplicateSchema = new Schema(
  {
    issueId: { type: String, required: true },
    publicId: { type: String, required: true },
    title: { type: String, required: true },
    status: { type: String, enum: ISSUE_STATUSES, required: true },
    category: { type: String, enum: ISSUE_CATEGORIES, required: true },
    affectedCount: { type: Number, required: true },
    distanceM: { type: Number, required: true },
    geoScore: { type: Number, required: true },
    textScore: { type: Number, required: true },
    timeScore: { type: Number, required: true },
    score: { type: Number, required: true },
    isStrongMatch: { type: Boolean, required: true },
  },
  { _id: false },
);

const issueSchema = new Schema(
  {
    publicId: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    category: { type: String, enum: ISSUE_CATEGORIES, required: true },
    severity: { type: String, enum: ISSUE_SEVERITIES, default: 'MEDIUM', required: true },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
      },
      coordinates: {
        type: [Number],
        required: true,
      },
    },
    locationAccuracyM: { type: Number, default: null },
    locationSource: { type: String, enum: LOCATION_SOURCES, required: true },
    address: {
      state: { type: String, default: null },
      district: { type: String, default: null },
      city: { type: String, default: null },
      locality: { type: String, default: null },
      pincode: { type: String, default: null },
    },
    geoUnitRefs: {
      stateId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', default: null },
      districtId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', default: null },
      cityId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', default: null },
      wardId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', default: null },
    },
    images: { type: [issueImageSchema], default: [] },
    resolutionImages: { type: [issueImageSchema], default: [] },
    reopenAttachments: { type: [issueImageSchema], default: [] },
    status: { type: String, enum: ISSUE_STATUSES, default: 'SUBMITTED', required: true },
    rejectionReasonCode: { type: String, enum: REJECTION_REASON_CODES, default: null },
    priorityScore: { type: Number, default: 50, required: true },
    priorityBreakdown: {
      severity: { type: Number, default: 50 },
      impact: { type: Number, default: 50 },
      affected: { type: Number, default: 25 },
      time: { type: Number, default: 0 },
      score: { type: Number, default: 50 },
    },
    affectedCount: { type: Number, default: 1, required: true },
    clusterSize: { type: Number, default: 1, required: true },
    duplicateOf: { type: Schema.Types.ObjectId, ref: 'Issue', default: null },
    possibleDuplicates: { type: [possibleDuplicateSchema], default: [] },
    clusterId: { type: String, default: null },
    reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reporterFirstName: { type: String, required: true, trim: true },
    anonymousDisplay: { type: Boolean, default: false, required: true },
    routingStatus: { type: String, enum: ROUTING_STATUSES, required: true },
    authorityId: { type: Schema.Types.ObjectId, ref: 'Authority', default: null },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    departmentName: { type: String, default: null },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assignedToName: { type: String, default: null },
    slaDueAt: { type: Date, default: null },
    slaState: { type: String, enum: SLA_STATES, default: 'ON_TRACK', required: true },
    slaAlertedAt: { type: Date, default: null },
    slaEscalatedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    reopenCount: { type: Number, default: 0, required: true },
    visibility: {
      type: String,
      enum: ISSUE_VISIBILITIES,
      default: 'PUBLIC',
      required: true,
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

issueSchema.index({ location: '2dsphere' });
issueSchema.index({ visibility: 1, status: 1, category: 1, createdAt: -1 });
issueSchema.index({ authorityId: 1, status: 1, priorityScore: -1 });
issueSchema.index({ reportedBy: 1, createdAt: -1 });
issueSchema.index({ 'address.state': 1, 'address.district': 1, 'address.city': 1 });
issueSchema.index({ visibility: 1, createdAt: -1, status: 1 });
issueSchema.index({ 'address.state': 1, createdAt: -1 });
issueSchema.index({ authorityId: 1, createdAt: -1 });
issueSchema.index({ category: 1, createdAt: -1 });
issueSchema.index({ title: 'text', description: 'text' });

export type IssueFields = InferSchemaType<typeof issueSchema>;
export type IssueDocument = HydratedDocument<IssueFields>;

export const IssueModel =
  (mongoose.models.Issue as mongoose.Model<IssueFields> | undefined) ??
  mongoose.model<IssueFields>('Issue', issueSchema);
