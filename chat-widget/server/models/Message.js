const mongoose = require('mongoose');

const MessageSchema = new mongoose.Schema({
    chat_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Chat',
        required: true,
        index: true
    },
    sender: {
        type: String,
        enum: ['USER', 'ADMIN'],
        required: true,
        index: true
    },
    text: {
        type: String,
        required: true
    },
    created_at: {
        type: Date,
        default: Date.now,
        index: true
    },
    read_at: {
        type: Date,
        default: null,
        index: true
    }
});

// Compound index for efficient message retrieval within a chat
MessageSchema.index({ chat_id: 1, created_at: -1 });

module.exports = mongoose.model('Message', MessageSchema);
