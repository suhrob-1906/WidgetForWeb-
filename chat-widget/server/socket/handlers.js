const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const { cache, sessionStore, pubsub } = require('../config/redis');
const { JWT_SECRET } = require('../middleware/auth');

// Throttling для предотвращения спама
const messageThrottles = new Map();

const THROTTLE_WINDOW = 1000; // 1 секунда
const MAX_MESSAGES_PER_WINDOW = 5; // Максимум 5 сообщений в секунду

// Проверка throttling
function checkThrottle(userId) {
  const now = Date.now();
  const userThrottle = messageThrottles.get(userId);

  if (!userThrottle) {
    messageThrottles.set(userId, { count: 1, resetAt: now + THROTTLE_WINDOW });
    return true;
  }

  if (now > userThrottle.resetAt) {
    messageThrottles.set(userId, { count: 1, resetAt: now + THROTTLE_WINDOW });
    return true;
  }

  if (userThrottle.count >= MAX_MESSAGES_PER_WINDOW) {
    return false;
  }

  userThrottle.count++;
  return true;
}

// Очистка старых throttles каждую минуту
setInterval(() => {
  const now = Date.now();
  for (const [userId, throttle] of messageThrottles.entries()) {
    if (now > throttle.resetAt + 60000) {
      messageThrottles.delete(userId);
    }
  }
}, 60000);

module.exports = (io) => {
  // Middleware для аутентификации WebSocket
  io.use(async (socket, next) => {
    const token = socket.handshake.auth.token || socket.handshake.query.token;

    if (!token) {
      return next(new Error('Authentication error'));
    }

    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      socket.user = decoded;
      next();
    } catch (error) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    console.log(`User connected: ${socket.user.username} (${socket.id})`);

    // Сохранение сессии в Redis
    await sessionStore.setUserSocket(socket.user.id, socket.id);

    // Присоединение к комнатам
    if (socket.user.role === 'ADMIN') {
      socket.join('admin-room');
      console.log(`Admin joined: ${socket.user.username}`);
    } else {
      // Получение chatId пользователя
      const cacheKey = `chat:user:${socket.user.id}`;
      let chat = await cache.get(cacheKey);

      if (!chat) {
        chat = await Chat.findOne({ user_id: socket.user.id });
        if (chat) {
          await cache.set(cacheKey, chat, 3600);
        }
      }

      if (chat) {
        socket.chatId = chat._id.toString();
        socket.join(`chat-${socket.chatId}`);
        console.log(`User joined chat: ${socket.user.username} -> chat-${socket.chatId}`);
      }
    }

    socket.emit('connected', {
      success: true,
      user: socket.user,
      timestamp: new Date().toISOString()
    });

    // Обработка отправки сообщения
    socket.on('send_message', async (data) => {
      try {
        const { chatId, text } = data;

        // Валидация
        if (!text || typeof text !== 'string' || text.trim().length === 0) {
          return socket.emit('error', { message: 'Message cannot be empty' });
        }

        if (text.length > 5000) {
          return socket.emit('error', { message: 'Message too long (max 5000 characters)' });
        }

        // Throttling (защита от спама)
        if (!checkThrottle(socket.user.id)) {
          return socket.emit('error', { message: 'Too many messages. Please slow down.' });
        }

        // Проверка доступа
        if (socket.user.role === 'USER') {
          if (chatId !== socket.chatId) {
            return socket.emit('error', { message: 'Access denied' });
          }
        } else if (socket.user.role === 'ADMIN') {
          // Админ может писать в любой чат
          const chatCheck = await Chat.findById(chatId);
          if (!chatCheck) {
            return socket.emit('error', { message: 'Chat not found' });
          }
        }

        // Сохранение сообщения в БД
        const sender = socket.user.role === 'ADMIN' ? 'ADMIN' : 'USER';
        const message = await Message.create({
          chat_id: chatId,
          sender,
          text: text.trim()
        });

        // Обновление времени последнего сообщения в чате
        Chat.findByIdAndUpdate(chatId, { updated_at: new Date() }).catch(err => {
          console.error('Failed to update chat timestamp:', err);
        });

        // Инвалидация кеша
        Promise.all([
          cache.del(`messages:chat:${chatId}:latest:100`),
          cache.invalidatePattern('chats:all:*')
        ]).catch(err => {
          console.error('Failed to invalidate cache:', err);
        });

        const messageData = message.toObject();
        messageData.id = messageData._id; // Compatibility with frontend if it expects 'id'

        // Отправка в комнату чата (локальный сервер)
        io.to(`chat-${chatId}`).emit('new_message', messageData);

        // Уведомление админов (если сообщение от пользователя)
        if (sender === 'USER') {
          io.to('admin-room').emit('new_message', messageData);

          // Pub/sub для распределенных систем
          await pubsub.publish('new_message', {
            chatId,
            message: messageData,
            sender: 'USER'
          });
        }

        // Подтверждение отправки
        socket.emit('message_sent', {
          success: true,
          message: messageData,
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        console.error('Send message error:', error);
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // Админ присоединяется к чату
    socket.on('join_chat', async (chatId) => {
      if (socket.user?.role !== 'ADMIN') {
        return socket.emit('error', { message: 'Admin access required' });
      }

      try {
        const chatCheck = await Chat.findById(chatId);
        if (!chatCheck) {
          return socket.emit('error', { message: 'Chat not found' });
        }

        socket.join(`chat-${chatId}`);
        socket.emit('joined_chat', { chatId, timestamp: new Date().toISOString() });

        // Отметить сообщения как прочитанные
        Message.updateMany(
          { chat_id: chatId, sender: 'USER', read_at: null },
          { read_at: new Date() }
        ).catch(err => console.error('Failed to mark as read:', err));

      } catch (error) {
        console.error('Join chat error:', error);
        socket.emit('error', { message: 'Failed to join chat' });
      }
    });

    // Админ покидает чат
    socket.on('leave_chat', (chatId) => {
      if (socket.user?.role === 'ADMIN') {
        socket.leave(`chat-${chatId}`);
        socket.emit('left_chat', { chatId });
      }
    });

    // Typing indicator
    socket.on('typing', async (chatId) => {
      if (socket.user.role === 'USER' && chatId === socket.chatId) {
        io.to('admin-room').emit('user_typing', {
          chatId,
          username: socket.user.username
        });
      } else if (socket.user.role === 'ADMIN') {
        io.to(`chat-${chatId}`).emit('admin_typing', { chatId });
      }
    });

    // Отключение
    socket.on('disconnect', async () => {
      console.log(`User disconnected: ${socket.user.username} (${socket.id})`);
      await sessionStore.deleteUserSocket(socket.user.id);
      messageThrottles.delete(socket.user.id);
    });

    // Обработка ошибок
    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });
  });

  // Подписка на события из Redis
  pubsub.subscribe('new_message', (data) => {
    io.to(`chat-${data.chatId}`).emit('new_message', data.message);
    if (data.sender === 'USER') {
      io.to('admin-room').emit('new_message', data.message);
    }
  });

  // Мониторинг
  setInterval(async () => {
    const socketCount = io.engine.clientsCount;
    const onlineUsers = await sessionStore.getOnlineUsers();

    console.log(`[Monitor] Active connections: ${socketCount}, Online users: ${onlineUsers}`);
    await cache.set('metrics:connections', { socketCount, onlineUsers, timestamp: Date.now() }, 60);
  }, 30000);
};
