import http from 'http';
import express from 'express';
import dotenv from 'dotenv';
import { bonsaiRouter } from './api/bonsai-router';
import { logsRouter } from './api/logs-router';
import { statsRouter } from './api/stats-router';
import { globalErrorHandler } from './middleware/error-handler';
import { createWsServer } from './websocket/ws-server';

dotenv.config();

const app = express();

// CORS — allow frontend dev server
app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (_req.method === 'OPTIONS') { res.status(204).end(); return; }
  next();
});

app.use(express.json());
app.use('/api', bonsaiRouter);
app.use('/api', logsRouter);
app.use('/api', statsRouter);

// Global error handler MUST be registered last
app.use(globalErrorHandler);

const PORT = process.env.PORT ?? 3000;

// Wrap Express in an HTTP server so WebSocket can share the same port
const server = http.createServer(app);
createWsServer(server);

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));

export { app, server };
