import express from 'express';
import { db } from './db.ts';

export const app = express();
app.use(express.json());

app.get('/api/health', (_req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok' });
});
