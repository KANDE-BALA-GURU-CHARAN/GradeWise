import express, { type Request, type Response, type NextFunction } from 'express';
import { createApiRouter } from '../backend/router.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

// Ensure req.url always begins with /api whether Vercel preserves or strips the prefix
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (!req.url.startsWith('/api')) {
    req.url = req.url === '/' ? '/api' : `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }
  next();
});

app.use('/api', createApiRouter());

export default app;
