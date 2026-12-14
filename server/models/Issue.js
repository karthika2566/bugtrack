const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

const activitySchema = new mongoose.Schema({
  type: {
    type: String,
    enum: [
      'created',
      'updated',
      'status-changed',
      'assigned',
      'resolved',
      'commented',
      'due-date-changed',
      'attachment-added',
    ],
    required: true,
  },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  from: { type: String, default: null },
  to: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

const attachmentSchema = new mongoose.Schema({
  filename: { type: String, required: true, maxlength: 180 },
  contentType: { type: String, required: true, enum: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'] },
  size: { type: Number, required: true, max: 5 * 1024 * 1024 },
  data: { type: Buffer, required: true, select: false },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
});

const issueSchema = new mongoose.Schema(
  {
    issueKey: { type: String, unique: true, sparse: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, default: '', maxlength: 10000 },
    projectName: { type: String, trim: true, maxlength: 80 },
    category: {
      type: String,
      enum: ['general', 'reliability', 'data-integrity', 'payments', 'user-interface'],
      default: 'general',
    },
    priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    status: {
      type: String,
      enum: ['open', 'in-progress', 'in-review', 'resolved', 'closed', 'done'],
      default: 'open',
    },
    resolutionNotes: { type: String, trim: true, default: '', maxlength: 5000 },
    dueDate: { type: Date, default: null },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    comments: { type: [commentSchema], default: [] },
    activity: { type: [activitySchema], default: [] },
    attachments: { type: [attachmentSchema], default: [] },
  },
  { timestamps: true }
);

issueSchema.index({ title: 'text' });

module.exports = mongoose.model('Issue', issueSchema);