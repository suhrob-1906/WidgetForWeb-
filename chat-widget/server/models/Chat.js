const mongoose = require('mongoose');

const ChatSchema = new mongoose.Schema({
    user_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        unique: true,
        index: true
    },
    created_at: {
        type: Date,
        default: Date.now
    },
    updated_at: {
        type: Date,
        default: Date.now,
        index: true
    }
});

// For performance, we sort by updated_at descending
ChatSchema.index({ updated_at: -1 });

module.exports = mongoose.model('Chat', ChatSchema);
