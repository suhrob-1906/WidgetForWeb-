const express = require('express');
const mongoose = require('mongoose');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const User = require('../models/User');
const { cache } = require('../config/redis');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');

const router = express.Router();

// Получить свой чат (для пользователя) - с кешированием
router.get('/my', authMiddleware, async (req, res) => {
  try {
    if (req.user.role === 'ADMIN') {
      return res.status(400).json({ error: 'Admins do not have personal chats' });
    }

    // Проверка в кеше
    const cacheKey = `chat:user:${req.user.id}`;
    let chat = await cache.get(cacheKey);

    if (!chat) {
      chat = await Chat.findOne({ user_id: req.user.id });

      if (!chat) {
        return res.status(404).json({ error: 'Chat not found' });
      }

      // Convert to object and rename _id to id
      chat = chat.toObject();
      chat.id = chat._id;

      // Кешируем на 1 час
      await cache.set(cacheKey, chat, 3600);
    }

    res.json(chat);
  } catch (error) {
    console.error('Get chat error:', error);
    res.status(500).json({ error: 'Failed to get chat' });
  }
});

// Получить все чаты (только для админа) - оптимизированный запрос
router.get('/all', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    // Проверка в кеше
    const cacheKey = `chats:all:page:${page}:limit:${limit}`;
    let chats = await cache.get(cacheKey);

    if (!chats) {
      // Оптимизированная агрегация для получения чатов с последними сообщениями и статистикой
      chats = await Chat.aggregate([
        {
          $lookup: {
            from: 'users',
            localField: 'user_id',
            foreignField: '_id',
            as: 'user'
          }
        },
        { $unwind: '$user' },
        {
          $lookup: {
            from: 'messages',
            let: { chatId: '$_id' },
            pipeline: [
              { $match: { $expr: { $eq: ['$chat_id', '$$chatId'] } } },
              { $sort: { created_at: -1 } },
              {
                $group: {
                  _id: '$chat_id',
                  last_message: { $first: '$text' },
                  last_message_time: { $first: '$created_at' },
                  message_count: { $sum: 1 },
                  unread_count: { $sum: { $cond: [{ $and: [{ $eq: ['$sender', 'USER'] }, { $eq: ['$read_at', null] }] }, 1, 0] } }
                }
              }
            ],
            as: 'stats'
          }
        },
        { $unwind: { path: '$stats', preserveNullAndEmptyArrays: true } },
        {
          $project: {
            id: '$_id',
            user_id: 1,
            created_at: 1,
            updated_at: 1,
            username: '$user.username',
            last_active: '$user.last_active',
            message_count: { $ifNull: ['$stats.message_count', 0] },
            last_message: '$stats.last_message',
            last_message_time: '$stats.last_message_time',
            unread_count: { $ifNull: ['$stats.unread_count', 0] }
          }
        },
        { $sort: { last_message_time: -1, unread_count: -1 } },
        { $skip: skip },
        { $limit: limit }
      ]);

      // Кешируем на 10 секунд
      await cache.set(cacheKey, chats, 10);
    }

    res.json(chats);
  } catch (error) {
    console.error('Get all chats error:', error);
    res.status(500).json({ error: 'Failed to get chats' });
  }
});

// Получить сообщения чата - с пагинацией и кешированием
router.get('/:chatId/messages', authMiddleware, async (req, res) => {
  try {
    const chatId = req.params.chatId;
    const limit = parseInt(req.query.limit) || 100;
    const before = req.query.before;

    // Проверка доступа
    if (req.user.role === 'USER') {
      const chatCheck = await Chat.findOne({ _id: chatId, user_id: req.user.id });
      if (!chatCheck) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    // Кеш для последней страницы
    const cacheKey = !before ? `messages:chat:${chatId}:latest:${limit}` : null;
    let messages;

    if (cacheKey) {
      messages = await cache.get(cacheKey);
    }

    if (!messages) {
      let query = { chat_id: chatId };
      if (before) {
        query.created_at = { $lt: new Date(before) };
      }

      messages = await Message.find(query)
        .sort({ created_at: -1 })
        .limit(limit);

      messages.reverse();

      if (cacheKey) {
        await cache.set(cacheKey, messages, 5);
      }
    }

    // Асинхронно отмечаем сообщения как прочитанные (если админ)
    if (req.user.role === 'ADMIN') {
      Message.updateMany(
        { chat_id: chatId, sender: 'USER', read_at: null },
        { read_at: new Date() }
      ).catch(err => console.error('Failed to mark as read:', err));

      cache.invalidatePattern('chats:all:*').catch(err => console.error('Cache invalidate error:', err));
    }

    res.json(messages);
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ error: 'Failed to get messages' });
  }
});

// Статистика (для мониторинга)
router.get('/stats', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const cacheKey = 'stats:overview';
    let stats = await cache.get(cacheKey);

    if (!stats) {
      const [total_users, total_chats, total_messages, messages_today] = await Promise.all([
        User.countDocuments({ role: 'USER' }),
        Chat.countDocuments(),
        Message.countDocuments(),
        Message.countDocuments({ created_at: { $gte: new Date().setHours(0, 0, 0, 0) } })
      ]);

      stats = {
        total_users,
        total_chats,
        total_messages,
        messages_today,
        timestamp: new Date().toISOString()
      };

      await cache.set(cacheKey, stats, 30);
    }

    res.json(stats);
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: 'Failed to get stats' });
  }
});

module.exports = router;
