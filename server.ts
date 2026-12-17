import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, {type NextFunction, type Request, type Response} from 'express';
import {createApiRouter} from './server/routes/api.ts';
import {
  ensureStorageDirectories,
  recoverInterruptedProjects,
} from './server/storage/projectStorage.ts';
import {logger} from './server/utils/logger.ts';

const PORT = 3000;

function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,Range');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Range,Accept-Ranges,Content-Length,Content-Disposition',
  );
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  ensureStorageDirectories();
  const recovered = recoverInterruptedProjects();
  if (recovered > 0) {
    logger.info('Recovery', `Recovered ${recovered} interrupted project(s) on startup`);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(corsMiddleware);
  app.use(express.json({limit: '2mb'}));

  app.use('/api', createApiRouter());

  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    logger.info('Server', `NT Recap server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error) => {
  logger.error('Server', 'Failed to start NT Recap server', error);
  process.exit(1);
});
