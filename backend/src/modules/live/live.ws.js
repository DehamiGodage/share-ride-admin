import { WebSocketServer } from 'ws';
import mongoose from 'mongoose';
import { verifyAccess } from '../../core/tokens.js';
import { can } from '../../core/permissions.js';
import Admin from '../admins/admin.model.js';
import Session from '../auth/session.model.js';
import { buildLiveSnapshot } from './live.routes.js';

async function authenticateWs(req) {
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('token');

  if (!token && process.env.DEV_BYPASS_AUTH === 'true' && ['development', 'test'].includes(process.env.NODE_ENV)) {
    const role = url.searchParams.get('role') || 'super_admin';
    return { id: 'USR-0001', role };
  }
  if (!token) return null;

  let payload;
  try {
    payload = verifyAccess(token);
  } catch {
    return null;
  }

  const now = new Date();
  const [admin, session] = await Promise.all([
    Admin.findOne({ _id: payload.sub, status: 'active' }).lean(),
    Session.findOne({
      _id: payload.sid,
      adminId: payload.sub,
      revokedAt: null,
      expiresAt: { $gt: now },
      absoluteExpiresAt: { $gt: now },
    }).lean(),
  ]);
  if (!admin || !session) return null;
  return { id: String(admin._id), role: admin.role };
}

export function attachLiveWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/admin/live') return;

      const user = await authenticateWs(req);
      if (!user || !can(user.role, 'live_map', 'view')) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.upgradeRequest = req;
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  const interval = setInterval(async () => {
    if (wss.clients.size === 0 || mongoose.connection.readyState !== 1) return;
    for (const ws of wss.clients) {
      if (ws.readyState !== 1) continue;
      try {
        const user = await authenticateWs(ws.upgradeRequest);
        if (!user || !can(user.role, 'live_map', 'view')) {
          ws.close(1008, 'Session expired or access revoked');
          continue;
        }
        const countsOnly = !can(user.role, 'live_map', 'full');
        const snap = await buildLiveSnapshot({
          filter: 'all',
          countsOnly,
          adminId: user.id,
        });
        ws.send(JSON.stringify({ type: 'live.snapshot', ...snap }));
      } catch {
        // skip single tick error
      }
    }
  }, 7000);

  wss.on('close', () => clearInterval(interval));
  return wss;
}
