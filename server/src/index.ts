import express from 'express';
import cors from 'cors';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { initSchema } from './db/schema.js';
import uploadRoutes from './routes/upload.js';
import photoRoutes from './routes/photos.js';
import tripRoutes from './routes/trips.js';
import stopRoutes from './routes/stops.js';
import filterRoutes from './routes/filter.js';
import storageRoutes from './routes/storage.js';
import { initFilterSchema } from './services/filter-store.service.js';
import { initStorage } from './core/storage.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// 静态文件服务
app.use('/uploads', express.static(join(__dirname, '..', 'uploads')));
app.use('/photos', express.static(join(__dirname, '..', 'photos')));
app.use('/thumbnails', express.static(join(__dirname, '..', 'thumbnails')));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes — TripMap 核心
app.use('/api/upload', uploadRoutes);
app.use('/api/photos', photoRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/stops', stopRoutes);
app.use('/api/filter', filterRoutes);
app.use('/api/storage', storageRoutes);

// Error handler
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[Server] Error:', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// Initialize DB and start
async function start() {
  try {
    initStorage();
    await initSchema();
    await initFilterSchema();

    const server = app.listen(PORT, () => {
      console.log(`[Server] TripTrace API running on http://localhost:${PORT}`);
      console.log(`[Server] /api/upload /api/photos /api/trips /api/stops /api/filter /api/storage`);
    });

    server.timeout = 0;
    server.requestTimeout = 0;
    server.headersTimeout = 0;
    server.keepAliveTimeout = 0;

    server.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[Server] 端口 ${PORT} 被占用，请等待几秒后重试`);
        process.exit(1);
      }
      throw err;
    });
  } catch (err) {
    console.error('[Server] Failed to start:', err);
    process.exit(1);
  }
}

start();
