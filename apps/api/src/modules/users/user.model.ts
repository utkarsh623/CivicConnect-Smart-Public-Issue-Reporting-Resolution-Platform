import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ROLES } from '@civicconnect/shared';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    phone: { type: String, trim: true, default: null },
    isPhoneVerified: { type: Boolean, default: false },
    role: { type: String, enum: ROLES, default: 'CITIZEN', required: true },
    authorityId: { type: String, default: null },
    state: { type: String, default: null },
    locale: { type: String, enum: ['en', 'hi'], default: 'en', required: true },
    isEmailVerified: { type: Boolean, default: false, required: true },
    isActive: { type: Boolean, default: true, required: true },
    failedLoginCount: { type: Number, default: 0, required: true },
    lockedUntil: { type: Date, default: null },
    consent: {
      termsVersion: { type: String, required: true },
      privacyVersion: { type: String, required: true },
      at: { type: Date, required: true },
    },
    lastLoginAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: true,
  },
);

userSchema.index({ role: 1, state: 1 });
userSchema.index({ authorityId: 1, role: 1 });

export type UserSchemaFields = InferSchemaType<typeof userSchema>;
export type UserDocument = HydratedDocument<UserSchemaFields>;

export const UserModel =
  (mongoose.models.User as mongoose.Model<UserSchemaFields> | undefined) ??
  mongoose.model<UserSchemaFields>('User', userSchema);
