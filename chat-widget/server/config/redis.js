const Redis = require('ioredis');

// Redis для кеширования и pub/sub (масштабирование Socket.IO)
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  enableOfflineQueue: true
});

const redisSub = redis.duplicate(); // Для pub/sub

redis.on('connect', () => {
  console.log('✓ Redis connected');
});

redis.on('error', (err) => {
  console.error('Redis error:', err);
});

// Cache wrapper с TTL
class Cache {
  constructor(redis) {
    this.redis = redis;
  }

  // Получить из кеша
  async get(key) {
    try {
      const data = await this.redis.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      console.error('Cache get error:', error);
      return null;
    }
  }

  // Сохранить в кеш с TTL (в секундах)
  async set(key, value, ttl = 3600) {
    try {
      await this.redis.setex(key, ttl, JSON.stringify(value));
      return true;
    } catch (error) {
      console.error('Cache set error:', error);
      return false;
    }
  }

  // Удалить из кеша
  async del(key) {
    try {
      await this.redis.del(key);
      return true;
    } catch (error) {
      console.error('Cache del error:', error);
      return false;
    }
  }

  // Инвалидация по паттерну
  async invalidatePattern(pattern) {
    try {
      const keys = await this.redis.keys(pattern);
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
      return true;
    } catch (error) {
      console.error('Cache invalidate error:', error);
      return false;
    }
  }

  // Increment счетчика
  async incr(key, ttl = 86400) {
    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.expire(key, ttl);
      }
      return count;
    } catch (error) {
      console.error('Cache incr error:', error);
      return 0;
    }
  }

  // Rate limiting
  async checkRateLimit(identifier, limit, window) {
    const key = `ratelimit:${identifier}`;
    const count = await this.incr(key, window);
    return count <= limit;
  }
}

// Session store для активных пользователей
class SessionStore {
  constructor(redis) {
    this.redis = redis;
    this.prefix = 'session:';
  }

  async setUserSocket(userId, socketId) {
    await this.redis.setex(`${this.prefix}${userId}`, 3600, socketId);
  }

  async getUserSocket(userId) {
    return await this.redis.get(`${this.prefix}${userId}`);
  }

  async deleteUserSocket(userId) {
    await this.redis.del(`${this.prefix}${userId}`);
  }

  async getOnlineUsers() {
    const keys = await this.redis.keys(`${this.prefix}*`);
    return keys.length;
  }
}

// Pub/Sub для распределенных событий
class PubSub {
  constructor(redis, redisSub) {
    this.redis = redis;
    this.redisSub = redisSub;
    this.handlers = new Map();
  }

  async publish(channel, message) {
    await this.redis.publish(channel, JSON.stringify(message));
  }

  subscribe(channel, handler) {
    if (!this.handlers.has(channel)) {
      this.handlers.set(channel, []);
      this.redisSub.subscribe(channel);
    }
    this.handlers.get(channel).push(handler);
  }

  start() {
    this.redisSub.on('message', (channel, message) => {
      const handlers = this.handlers.get(channel);
      if (handlers) {
        const data = JSON.parse(message);
        handlers.forEach(handler => handler(data));
      }
    });
  }
}

const cache = new Cache(redis);
const sessionStore = new SessionStore(redis);
const pubsub = new PubSub(redis, redisSub);

// Запуск pub/sub
pubsub.start();

module.exports = {
  redis,
  redisSub,
  cache,
  sessionStore,
  pubsub
};