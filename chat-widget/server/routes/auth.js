const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Chat = require('../models/Chat');
const { cache } = require('../config/redis');
const { JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

// Регистрация пользователя (асинхронная, оптимизированная)
router.post('/register', async (req, res) => {
  const { username, password } = req.body;

  // Валидация
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  if (username.length < 3 || username.length > 50) {
    return res.status(400).json({ error: 'Username must be 3-50 characters' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  // Проверка в кеше (для популярных username)
  const cacheKey = `user:check:${username.toLowerCase()}`;
  const cached = await cache.get(cacheKey);
  if (cached) {
    return res.status(400).json({ error: 'Username already exists' });
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // Проверка уникальности
    const existing = await User.findOne({ username }).session(session);
    if (existing) {
      await cache.set(cacheKey, true, 300);
      throw new Error('Username already exists');
    }

    // Хеширование пароля асинхронно
    const hash = await bcrypt.hash(password, 10);

    // Создание пользователя
    const [user] = await User.create([{
      username,
      password_hash: hash,
      role: 'USER'
    }], { session });

    // Создание чата для пользователя
    await Chat.create([{ user_id: user._id }], { session });

    await session.commitTransaction();

    // Генерация JWT токена
    const token = jwt.sign(
      { id: user._id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const result = {
      id: user._id,
      username: user.username,
      role: user.role,
      created_at: user.created_at
    };

    // Кешируем данные пользователя на 1 час
    await cache.set(`user:${user._id}`, result, 3600);

    res.json({
      token,
      user: {
        id: user._id,
        username: user.username,
        role: user.role
      }
    });
  } catch (error) {
    await session.abortTransaction();
    if (error.message === 'Username already exists') {
      return res.status(400).json({ error: 'Username already exists' });
    }
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed' });
  } finally {
    session.endSession();
  }
});

// Логин (асинхронный с кешированием)
router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  try {
    // Проверка в кеше
    const cacheKey = `user:login:${username.toLowerCase()}`;
    let user = await cache.get(cacheKey);

    if (!user) {
      user = await User.findOne({ username });

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Кешируем на 10 минут (ioredis/mongoose handling)
      const userCache = user.toObject();
      delete userCache.password_hash;
      await cache.set(cacheKey, userCache, 600);
    } else {
      // If found in cache, we need the actual model or at least the hash for comparison
      // But standard practice: retrieve from DB to ensure security/latest hash
      user = await User.findById(user.id || user._id);
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);

    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Обновление last_active асинхронно
    User.findByIdAndUpdate(user._id, { last_active: new Date() }).catch(err => {
      console.error('Failed to update last_active:', err);
    });

    // Генерация токена
    const token = jwt.sign(
      { id: user._id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user._id,
        username: user.username,
        role: user.role
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Проверка токена (для auto-login)
router.get('/verify', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    // Проверка существования пользователя в кеше
    let user = await cache.get(`user:${decoded.id}`);

    if (!user) {
      user = await User.findById(decoded.id, 'username role');
      if (!user) {
        return res.status(401).json({ error: 'User not found' });
      }
      await cache.set(`user:${decoded.id}`, user, 3600);
    }

    res.json({ valid: true, user });
  } catch (error) {
    res.status(401).json({ error: 'Invalid token' });
  }
});

module.exports = router;
