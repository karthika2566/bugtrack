const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: {
    type: String,
    enum: ['issue-assigned', 'issue-status-changed', 'critical-incident', 'task-due-soon'],
    required: true,
  },
  message: { type: String, required: true, trim: true, maxlength: 300 },
  link: { type: String, required: true, trim: true, maxlength: 300 },
  read: { type: Boolean, default: false, index: true },
  createdAt: { type: Date, default: Date.now, index: true },
});

notificationSchema.index(
  { user: 1, type: 1, link: 1 },
  { unique: true, partialFilterExpression: { type: 'task-due-soon' } }
);

module.exports = mongoose.model('Notification', notificationSchema);
