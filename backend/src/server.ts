import express from 'express';
import path from 'node:path';
import { authorizeStoryMedia } from './routes/media.routes.js';
import { prisma } from './config/database.js';
import { createServer } from 'node:http';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import morgan from 'morgan';
import { Server } from 'socket.io';
import { env } from './config/env.js';
import { api } from './routes/api.js';
import { socketHandlers } from './socket/index.js';
import { errorHandler } from './utils/errors.js';

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
if (env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

app.use(
  '/api',
  rateLimit({
    windowMs: 60_000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.use('/api', api);

// Serve uploaded media safely (disable script execution / sniffing)
app.use(
  '/uploads',
    async (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
      try {
        const suffix = path.posix.normalize(decodeURIComponent(req.originalUrl.split('?')[0]).replaceAll('\\', '/'));
        if (!suffix.startsWith('/uploads/')) {
          res.sendStatus(404);
          return;
        }
        const story = await prisma.story.findFirst({ where: { mediaUrl: { endsWith: suffix, mode: 'insensitive' } }, select: { id: true } });
        if (story || suffix.toLowerCase().startsWith('/uploads/stories/')) {
          await authorizeStoryMedia(req, res, suffix);
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Vary', 'Cookie');
        }
        next();
      } catch (err) { next(err); }
  },
  express.static(env.UPLOAD_PATH)
);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
  });
});

app.use(errorHandler);

const server = createServer(app);
const io = new Server(server, {
  pingInterval: 5000,
  pingTimeout: 5000,
  cors: {
    origin: env.CLIENT_URL,
    credentials: true,
  },
  maxHttpBufferSize: 1e6,
});

socketHandlers(io);

server.listen(env.PORT, () => {
  console.log(`Relay API listening on http://localhost:${env.PORT}`);
});
