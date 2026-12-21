import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { GEO_UNIT_TYPES } from '@civicconnect/shared';

const geoUnitSchema = new Schema(
  {
    type: { type: String, enum: GEO_UNIT_TYPES, required: true },
    code: { type: String, required: true, trim: true, maxlength: 32 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    parentId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', default: null },
    boundary: {
      type: {
        type: String,
        enum: ['Polygon', 'MultiPolygon'],
        required: true,
      },
      coordinates: {
        type: Schema.Types.Mixed,
        required: true,
      },
    },
    center: {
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
    source: { type: String, required: true, trim: true },
    sourceLicence: { type: String, required: true, trim: true },
    version: { type: String, required: true, trim: true },
  },
  {
    timestamps: true,
    strict: true,
  },
);

geoUnitSchema.index({ type: 1, code: 1 }, { unique: true });
geoUnitSchema.index({ type: 1, parentId: 1, name: 1 });
geoUnitSchema.index({ boundary: '2dsphere' });

export type GeoUnitFields = InferSchemaType<typeof geoUnitSchema>;
export type GeoUnitDocument = HydratedDocument<GeoUnitFields>;

export const GeoUnitModel =
  (mongoose.models.GeoUnit as mongoose.Model<GeoUnitFields> | undefined) ??
  mongoose.model<GeoUnitFields>('GeoUnit', geoUnitSchema);
