const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

// Инициализация БД и Redis
const connectDB = require('./config/mongoose');
const { redis, redisSub } = require('./config/redis');
const { createAdapter } = require('@socket.io/redis-adapter');

const authRoutes = require('./routes/auth');
const chatRoutes = require('./routes/chat');
const socketHandlers = require('./socket/handlers');

const app = express();
const server = http.createServer(app);

const io = socketIo(server, {
  cors: {
    origin: process.env.CORS_ORIGINS?.split(',') || '*',
    methods: ['GET', 'POST'],
    credentials: true
  },
  adapter: createAdapter(redis, redisSub),
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: 1e6,
  allowEIO3: true
});

// Security
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));

app.use(compression());

// CORS
app.use(cors({
  origin: process.env.CORS_ORIGINS?.split(',') || '*',
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/api/health'
});

app.use('/api/', apiLimiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: 'Too many login attempts, please try again later' }
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Static files
app.use(express.static(path.join(__dirname, '../public'), {
  maxAge: '1h',
  etag: true
}));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/chats', chatRoutes);

// WebSocket
socketHandlers(io);

// Health check
app.get('/api/health', async (req, res) => {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) throw new Error('MongoDB not connected');
    await redis.ping();

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      connections: io.engine.clientsCount,
      memory: process.memoryUsage()
    });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(503).json({
      status: 'error',
      error: error.message
    });
  }
});

// Metrics
app.get('/api/metrics', async (req, res) => {
  const { cache } = require('./config/redis');
  const metrics = await cache.get('metrics:connections');

  res.json({
    ...metrics,
    memory: process.memoryUsage(),
    uptime: process.uptime()
  });
});

// Admin panel
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin.html'));
});

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({
    error: process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err.message
  });
});

// Graceful shutdown
const gracefulShutdown = async () => {
  console.log('\n🛑 Shutting down gracefully...');

  server.close(async () => {
    console.log('✓ HTTP server closed');

    io.close(() => {
      console.log('✓ Socket.IO closed');
    });

    await redis.quit();
    console.log('✓ Redis closed');

    const mongoose = require('mongoose');
    await mongoose.connection.close();
    console.log('✓ MongoDB closed');

    process.exit(0);
  });

  setTimeout(() => {
    console.error('⚠️  Forced shutdown');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  gracefulShutdown();
});

// Запуск
const PORT = process.env.PORT || 3000;

const startServer = async () => {
  try {
    await connectDB();
    console.log('✓ Database initialized');

    await redis.ping();
    console.log('✓ Redis connected');

    server.listen(PORT, () => {
      console.log(`
╔════════════════════════════════════════════════════════╗
║              🚀 PRODUCTION SERVER RUNNING              ║
╠════════════════════════════════════════════════════════╣
║  Port:           ${PORT.toString().padEnd(37)}║
║  Environment:    ${(process.env.NODE_ENV || 'development').padEnd(37)}║
║  Admin Panel:    http://localhost:${PORT}/admin${' '.repeat(15)}║
║  API Health:     http://localhost:${PORT}/api/health${' '.repeat(11)}║
║  Metrics:        http://localhost:${PORT}/api/metrics${' '.repeat(10)}║
╠════════════════════════════════════════════════════════╣
║  Features:                                             ║
║  ✓ MongoDB with connection pooling                    ║
║  ✓ Redis caching and pub/sub                          ║
║  ✓ Socket.IO with Redis adapter                       ║
║  ✓ Rate limiting and throttling                       ║
║  ✓ Compression and security headers                   ║
║  ✓ Graceful shutdown support                          ║
╠════════════════════════════════════════════════════════╣
║  Default Admin:  admin / admin123                     ║
╚════════════════════════════════════════════════════════╝
      `);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

startServer();