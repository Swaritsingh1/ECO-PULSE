import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import chatRouter from './routes/chat.mjs';

const app = express();
app.disable('x-powered-by');
const origins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map(s=>s.trim());
app.use(cors({ origin:(origin,cb) => !origin || origins.includes(origin) ? cb(null,true) : cb(new Error('Origin not allowed')) }));
app.use(express.json({limit:'80kb'}));
// Simple in-memory per-IP throttle for a local MVP. Public deployment needs production-grade protection and authentication.
const requests = new Map();
app.use('/api/ai/chat', (req,res,next) => {
  const now = Date.now();
  const bucket = (requests.get(req.ip) || []).filter(time=>now-time<60_000);
  if (bucket.length >= 24) return res.status(429).json({error:'Too many questions. Try again shortly.'});
  bucket.push(now); requests.set(req.ip,bucket);
  next();
});
app.use('/api/ai',chatRouter);
app.use((err,_req,res,_next)=> res.status(err.status || 400).json({error:'Invalid or blocked request.'}));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT) || 8787;
app.listen(port,host,()=> console.log(`EcoPulse AI API: http://${host}:${port}/api/ai/health`));
