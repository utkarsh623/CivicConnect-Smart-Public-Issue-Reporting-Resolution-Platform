import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ISSUE_CATEGORIES } from '@civicconnect/shared';

const departmentSchema = new Schema(
  {
    authorityId: { type: Schema.Types.ObjectId, ref: 'Authority', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    categories: [{ type: String, enum: ISSUE_CATEGORIES, required: true }],
    isActive: { type: Boolean, default: true, required: true },
  },
  {
    timestamps: true,
    strict: true,
  },
);

departmentSchema.index({ authorityId: 1, name: 1 }, { unique: true });

export type DepartmentFields = InferSchemaType<typeof departmentSchema>;
export type DepartmentDocument = HydratedDocument<DepartmentFields>;

export const DepartmentModel =
  (mongoose.models.Department as mongoose.Model<DepartmentFields> | undefined) ??
  mongoose.model<DepartmentFields>('Department', departmentSchema);
