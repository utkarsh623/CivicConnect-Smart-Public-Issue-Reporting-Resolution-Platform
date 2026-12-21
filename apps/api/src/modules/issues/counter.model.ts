import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const counterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0, required: true },
  },
  { strict: true },
);

export type CounterFields = InferSchemaType<typeof counterSchema>;

export const CounterModel =
  (mongoose.models.Counter as mongoose.Model<CounterFields> | undefined) ??
  mongoose.model<CounterFields>('Counter', counterSchema);

export async function nextIssuePublicId(now = new Date()): Promise<string> {
  const year = now.getUTCFullYear();
  const key = `issue-${year}`;
  const doc = await CounterModel.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).exec();
  const seq = doc?.seq ?? 1;
  return `CC-${year}-${String(seq).padStart(6, '0')}`;
}
