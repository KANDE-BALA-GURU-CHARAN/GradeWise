import 'dotenv/config';
import express from 'express';
import { createApiRouter } from './router.js';

const PORT = Number(process.env.API_PORT || 4000);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

// Restrict CORS strictly to local frontend dev origins
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use('/api', createApiRouter());

app.listen(PORT, '127.0.0.1', () => {
  console.log(`GradeWise API listening at http://127.0.0.1:${PORT}/api`);
});
