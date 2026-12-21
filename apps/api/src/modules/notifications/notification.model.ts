import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { NOTIFICATION_EVENTS } from '@civicconnect/shared';

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', default: null },
    issuePublicId: { type: String, default: null },
    type: { type: String, enum: NOTIFICATION_EVENTS, required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    body: { type: String, required: true, trim: true, maxlength: 500 },
    readAt: { type: Date, default: null },
    channels: {
      inApp: { type: Boolean, default: true, required: true },
      emailQueued: { type: Boolean, default: false, required: true },
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  },
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

export type NotificationFields = InferSchemaType<typeof notificationSchema>;
export type NotificationDocument = HydratedDocument<NotificationFields>;

export const NotificationModel =
  (mongoose.models.Notification as mongoose.Model<NotificationFields> | undefined) ??
  mongoose.model<NotificationFields>('Notification', notificationSchema);
