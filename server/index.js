import express from 'express';
import cors from 'cors';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import db from './db.js';
import { authMiddleware, hashPassword, verifyPassword, signToken, verifyToken } from './auth.js';
import { seedIfEmpty } from './seed.js';
import { getUserStatsSummary, getUserQuickMetrics, toLocalDateKey } from './stats.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
seedIfEmpty();

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Track connected WebSocket clients by userId
const wsClients = new Map(); // userId -> Set<ws>

function broadcast(type, payload, targetUserId = null) {
  const msg = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
  if (targetUserId) {
    const set = wsClients.get(targetUserId);
    if (set) {
      for (const client of set) {
        if (client.readyState === 1) client.send(msg);
      }
    }
    return;
  }
  for (const set of wsClients.values()) {
    for (const client of set) {
      if (client.readyState === 1) client.send(msg);
    }
  }
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('token');
  const payload = token ? verifyToken(token) : null;
  const userId = payload?.sub || null;

  if (userId) {
    if (!wsClients.has(userId)) wsClients.set(userId, new Set());
    wsClients.get(userId).add(ws);
  }

  ws.on('close', () => {
    if (userId && wsClients.has(userId)) {
      wsClients.get(userId).delete(ws);
      if (wsClients.get(userId).size === 0) wsClients.delete(userId);
    }
  });
});

// Clean up stale non-bot live sessions (older than 2 minutes without keepalive)
function cleanupStaleLiveSessions() {
  const cutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  db.prepare(`
    DELETE FROM live_sessions
    WHERE last_ping_at < ?
      AND user_id IN (SELECT id FROM users WHERE is_bot = 0)
  `).run(cutoff);
}

// ==========================================
// HEALTH
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'eclipsa-web-api' });
});

// ==========================================
// AUTH
// ==========================================
app.post('/api/auth/register', (req, res) => {
  const { email, username, displayName, password } = req.body || {};
  if (!email || !username || !password) {
    return res.status(400).json({ error: 'Заполните email, имя пользователя и пароль' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanUser = String(username).trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUser.length < 3) {
    return res.status(400).json({ error: 'Username должен быть минимум 3 символа (латиница, цифры, _)' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Пароль должен быть минимум 6 символов' });
  }

  const exists = db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').get(cleanEmail, cleanUser);
  if (exists) {
    return res.status(409).json({ error: 'Пользователь с таким email или username уже существует' });
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const name = (displayName && String(displayName).trim()) || cleanUser;

  db.prepare(`
    INSERT INTO users (id, email, username, display_name, password_hash, avatar_emoji, avatar_color, daily_goal_minutes, is_bot, created_at)
    VALUES (?, ?, ?, ?, ?, '🌒', '#0EA5E9', 120, 0, ?)
  `).run(id, cleanEmail, cleanUser, name, hashPassword(password), now);

  // Give new user 3 starter subjects so they can start studying in 1 click
  const starters = [
    { name: 'Учёба', emoji: '📚', color: '#38BDF8', target: 10 },
    { name: 'Код / Проекты', emoji: '💻', color: '#818CF8', target: 10 },
    { name: 'Языки', emoji: '🌍', color: '#34D399', target: 5 },
  ];
  const insSub = db.prepare(`
    INSERT INTO subjects (id, user_id, name, emoji, color, target_hours, is_archived, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `);
  for (const s of starters) {
    insSub.run(crypto.randomUUID(), id, s.name, s.emoji, s.color, s.target, now);
  }

  const user = db.prepare('SELECT id, email, username, display_name, avatar_emoji, avatar_color, daily_goal_minutes, created_at FROM users WHERE id = ?').get(id);
  res.status(201).json({ token: signToken(user), user });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Введите email/username и пароль' });
  }
  const q = String(identifier).trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ? OR username = ?').get(q, q);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный логин или пароль' });
  }
  const { password_hash, is_bot, ...safeUser } = user;
  res.json({ token: signToken(safeUser), user: safeUser });
});

app.post('/api/auth/demo', (_req, res) => {
  const user = db.prepare('SELECT id, email, username, display_name, avatar_emoji, avatar_color, daily_goal_minutes, created_at FROM users WHERE id = ?').get('u_demo');
  if (!user) return res.status(404).json({ error: 'Демо-аккаунт не найден' });
  res.json({ token: signToken(user), user });
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

app.patch('/api/auth/me', authMiddleware, (req, res) => {
  const { display_name, avatar_emoji, avatar_color, daily_goal_minutes } = req.body || {};
  db.prepare(`
    UPDATE users
    SET display_name = COALESCE(?, display_name),
        avatar_emoji = COALESCE(?, avatar_emoji),
        avatar_color = COALESCE(?, avatar_color),
        daily_goal_minutes = COALESCE(?, daily_goal_minutes)
    WHERE id = ?
  `).run(
    display_name ?? null,
    avatar_emoji ?? null,
    avatar_color ?? null,
    daily_goal_minutes ? Number(daily_goal_minutes) : null,
    req.user.id
  );
  const updated = db.prepare('SELECT id, email, username, display_name, avatar_emoji, avatar_color, daily_goal_minutes, created_at FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: updated });
});

// ==========================================
// SUBJECTS
// ==========================================
app.get('/api/subjects', authMiddleware, (req, res) => {
  const subjects = db.prepare(`
    SELECT s.*,
      COALESCE((SELECT SUM(duration_seconds) FROM study_sessions WHERE subject_id = s.id), 0) AS total_seconds
    FROM subjects s
    WHERE s.user_id = ? AND s.is_archived = 0
    ORDER BY s.created_at ASC
  `).all(req.user.id);
  res.json({ subjects });
});

app.post('/api/subjects', authMiddleware, (req, res) => {
  const { name, emoji = '📚', color = '#38BDF8', target_hours = 10 } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Введите название предмета' });
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO subjects (id, user_id, name, emoji, color, target_hours, is_archived, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, req.user.id, String(name).trim(), emoji, color, Number(target_hours) || 10, now);

  const subject = db.prepare('SELECT *, 0 AS total_seconds FROM subjects WHERE id = ?').get(id);
  res.status(201).json({ subject });
});

app.patch('/api/subjects/:id', authMiddleware, (req, res) => {
  const { name, emoji, color, target_hours } = req.body || {};
  db.prepare(`
    UPDATE subjects
    SET name = COALESCE(?, name),
        emoji = COALESCE(?, emoji),
        color = COALESCE(?, color),
        target_hours = COALESCE(?, target_hours)
    WHERE id = ? AND user_id = ?
  `).run(name ?? null, emoji ?? null, color ?? null, target_hours ? Number(target_hours) : null, req.params.id, req.user.id);

  const subject = db.prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!subject) return res.status(404).json({ error: 'Предмет не найден' });
  res.json({ subject });
});

app.delete('/api/subjects/:id', authMiddleware, (req, res) => {
  db.prepare('UPDATE subjects SET is_archived = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ==========================================
// STUDY SESSIONS
// ==========================================
app.get('/api/sessions', authMiddleware, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const sessions = db.prepare(`
    SELECT * FROM study_sessions
    WHERE user_id = ?
    ORDER BY started_at DESC
    LIMIT ?
  `).all(req.user.id, limit);
  res.json({ sessions });
});

app.post('/api/sessions', authMiddleware, (req, res) => {
  const { subjectId, subjectName, subjectEmoji, subjectColor, mode = 'pomodoro', startedAt, endedAt, durationSeconds, note = '' } = req.body || {};
  const dur = Math.round(Number(durationSeconds) || 0);
  if (dur < 5) {
    return res.status(400).json({ error: 'Сессия слишком короткая (минимум 5 сек)' });
  }

  let sName = subjectName || 'Учёба';
  let sEmoji = subjectEmoji || '📚';
  let sColor = subjectColor || '#38BDF8';
  let validSubId = null;

  if (subjectId) {
    const sub = db.prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, req.user.id);
    if (sub) {
      validSubId = sub.id;
      sName = sub.name;
      sEmoji = sub.emoji;
      sColor = sub.color;
    }
  }

  const endIso = endedAt || new Date().toISOString();
  const startIso = startedAt || new Date(new Date(endIso).getTime() - dur * 1000).toISOString();
  const id = crypto.randomUUID();

  db.prepare(`
    INSERT INTO study_sessions (id, user_id, subject_id, subject_name, subject_emoji, subject_color, mode, started_at, ended_at, duration_seconds, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user.id, validSubId, sName, sEmoji, sColor, mode, startIso, endIso, dur, String(note || '').slice(0, 300), new Date().toISOString());

  const session = db.prepare('SELECT * FROM study_sessions WHERE id = ?').get(id);
  res.status(201).json({ session });
});

app.delete('/api/sessions/:id', authMiddleware, (req, res) => {
  db.prepare('DELETE FROM study_sessions WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ==========================================
// STATS & STREAKS & DAY TIMELINE
// ==========================================
app.get('/api/stats/summary', authMiddleware, (req, res) => {
  const summary = getUserStatsSummary(req.user.id, req.user.daily_goal_minutes);
  res.json(summary);
});

app.get('/api/stats/day', authMiddleware, (req, res) => {
  const targetDate = String(req.query.date || toLocalDateKey(new Date()));
  const all = db.prepare(`
    SELECT * FROM study_sessions
    WHERE user_id = ?
    ORDER BY started_at ASC
  `).all(req.user.id);

  const daySessions = all.filter((s) => toLocalDateKey(s.started_at) === targetDate);
  const totalSeconds = daySessions.reduce((acc, s) => acc + (Number(s.duration_seconds) || 0), 0);
  res.json({ date: targetDate, totalSeconds, sessions: daySessions });
});

// ==========================================
// FRIENDS & USER SEARCH
// ==========================================
function getFriendIds(userId) {
  const rows = db.prepare(`
    SELECT requester_id, addressee_id FROM friendships
    WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)
  `).all(userId, userId);
  return rows.map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id));
}

app.get('/api/users/search', authMiddleware, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ users: [] });

  const users = db.prepare(`
    SELECT id, username, display_name, avatar_emoji, avatar_color
    FROM users
    WHERE id != ? AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ?)
    LIMIT 15
  `).all(req.user.id, `%${q}%`, `%${q}%`);

  const relations = db.prepare(`
    SELECT requester_id, addressee_id, status FROM friendships
    WHERE requester_id = ? OR addressee_id = ?
  `).all(req.user.id, req.user.id);

  const relMap = {};
  for (const r of relations) {
    const other = r.requester_id === req.user.id ? r.addressee_id : r.requester_id;
    relMap[other] = r.status === 'accepted' ? 'friend' : (r.requester_id === req.user.id ? 'outgoing' : 'incoming');
  }

  res.json({
    users: users.map((u) => ({ ...u, relation: relMap[u.id] || 'none' })),
  });
});

app.get('/api/friends', authMiddleware, (req, res) => {
  cleanupStaleLiveSessions();
  const friendIds = getFriendIds(req.user.id);
  const friends = friendIds.map((fid) => {
    const u = db.prepare('SELECT id, username, display_name, avatar_emoji, avatar_color FROM users WHERE id = ?').get(fid);
    if (!u) return null;
    const metrics = getUserQuickMetrics(fid);
    const live = db.prepare('SELECT subject_name, subject_emoji, subject_color, mode, started_at, room_id FROM live_sessions WHERE user_id = ?').get(fid);
    return { ...u, ...metrics, live: live || null };
  }).filter(Boolean).sort((a, b) => b.weekSeconds - a.weekSeconds);

  const incoming = db.prepare(`
    SELECT f.id as request_id, f.created_at, u.id, u.username, u.display_name, u.avatar_emoji, u.avatar_color
    FROM friendships f
    JOIN users u ON u.id = f.requester_id
    WHERE f.addressee_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(req.user.id);

  const outgoing = db.prepare(`
    SELECT f.id as request_id, f.created_at, u.id, u.username, u.display_name, u.avatar_emoji, u.avatar_color
    FROM friendships f
    JOIN users u ON u.id = f.addressee_id
    WHERE f.requester_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(req.user.id);

  res.json({ friends, incoming, outgoing });
});

app.post('/api/friends/request', authMiddleware, (req, res) => {
  const { userId } = req.body || {};
  if (!userId || userId === req.user.id) {
    return res.status(400).json({ error: 'Некорректный пользователь' });
  }
  const exists = db.prepare(`
    SELECT * FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).get(req.user.id, userId, userId, req.user.id);

  if (exists) {
    if (exists.status === 'pending' && exists.addressee_id === req.user.id) {
      db.prepare("UPDATE friendships SET status = 'accepted' WHERE id = ?").run(exists.id);
      return res.json({ status: 'accepted' });
    }
    return res.status(409).json({ error: 'Запрос уже существует' });
  }

  db.prepare(`
    INSERT INTO friendships (id, requester_id, addressee_id, status, created_at)
    VALUES (?, ?, ?, 'pending', ?)
  `).run(crypto.randomUUID(), req.user.id, userId, new Date().toISOString());

  res.status(201).json({ status: 'pending' });
});

app.post('/api/friends/respond', authMiddleware, (req, res) => {
  const { requestId, action } = req.body || {};
  const row = db.prepare('SELECT * FROM friendships WHERE id = ? AND addressee_id = ?').get(requestId, req.user.id);
  if (!row) return res.status(404).json({ error: 'Запрос не найден' });

  if (action === 'accept') {
    db.prepare("UPDATE friendships SET status = 'accepted' WHERE id = ?").run(requestId);
    res.json({ status: 'accepted' });
  } else {
    db.prepare('DELETE FROM friendships WHERE id = ?').run(requestId);
    res.json({ status: 'declined' });
  }
});

app.delete('/api/friends/:friendId', authMiddleware, (req, res) => {
  db.prepare(`
    DELETE FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).run(req.user.id, req.params.friendId, req.params.friendId, req.user.id);
  res.json({ ok: true });
});

// ==========================================
// LEADERBOARD
// ==========================================
app.get('/api/leaderboard', authMiddleware, (req, res) => {
  const period = String(req.query.period || 'week'); // today | week | all
  const ids = [req.user.id, ...getFriendIds(req.user.id)];

  const entries = ids.map((uid) => {
    const u = db.prepare('SELECT id, username, display_name, avatar_emoji, avatar_color FROM users WHERE id = ?').get(uid);
    if (!u) return null;
    const m = getUserQuickMetrics(uid);
    const live = db.prepare('SELECT subject_name, subject_emoji FROM live_sessions WHERE user_id = ?').get(uid);
    const scoreSeconds = period === 'today' ? m.todaySeconds : period === 'all' ? m.totalSeconds : m.weekSeconds;
    return {
      ...u,
      isMe: uid === req.user.id,
      scoreSeconds,
      todaySeconds: m.todaySeconds,
      weekSeconds: m.weekSeconds,
      totalSeconds: m.totalSeconds,
      currentStreak: m.currentStreak,
      topSubject: m.topSubject,
      isLive: Boolean(live),
    };
  }).filter(Boolean).sort((a, b) => b.scoreSeconds - a.scoreSeconds);

  res.json({ period, entries });
});

// ==========================================
// STUDY GROUPS
// ==========================================
app.get('/api/groups', authMiddleware, (req, res) => {
  const groups = db.prepare(`
    SELECT g.*, gm.role
    FROM study_groups g
    JOIN group_members gm ON gm.group_id = g.id
    WHERE gm.user_id = ?
    ORDER BY g.created_at DESC
  `).all(req.user.id);

  const enriched = groups.map((g) => {
    const membersRaw = db.prepare(`
      SELECT u.id, u.username, u.display_name, u.avatar_emoji, u.avatar_color, gm.role
      FROM group_members gm
      JOIN users u ON u.id = gm.user_id
      WHERE gm.group_id = ?
    `).all(g.id);

    let groupWeekSeconds = 0;
    const members = membersRaw.map((m) => {
      const metrics = getUserQuickMetrics(m.id);
      groupWeekSeconds += metrics.weekSeconds;
      return { ...m, weekSeconds: metrics.weekSeconds, currentStreak: metrics.currentStreak };
    }).sort((a, b) => b.weekSeconds - a.weekSeconds);

    return { ...g, groupWeekSeconds, members };
  });

  res.json({ groups: enriched });
});

app.post('/api/groups', authMiddleware, (req, res) => {
  const { name, description = '', emoji = '🚀', weeklyGoalHours = 25 } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Введите название группы' });
  }
  const id = crypto.randomUUID();
  const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO study_groups (id, name, description, emoji, invite_code, owner_id, weekly_goal_hours, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, String(name).trim(), String(description || '').trim(), emoji, inviteCode, req.user.id, Number(weeklyGoalHours) || 25, now);

  db.prepare(`
    INSERT INTO group_members (group_id, user_id, role, joined_at)
    VALUES (?, ?, 'owner', ?)
  `).run(id, req.user.id, now);

  res.status(201).json({ id, inviteCode });
});

app.post('/api/groups/join', authMiddleware, (req, res) => {
  const code = String(req.body?.inviteCode || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Введите код приглашения' });

  const group = db.prepare('SELECT * FROM study_groups WHERE invite_code = ?').get(code);
  if (!group) return res.status(404).json({ error: 'Группа с таким кодом не найдена' });

  const existing = db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(group.id, req.user.id);
  if (!existing) {
    db.prepare(`
      INSERT INTO group_members (group_id, user_id, role, joined_at)
      VALUES (?, ?, 'member', ?)
    `).run(group.id, req.user.id, new Date().toISOString());
  }
  res.json({ ok: true, group });
});

app.delete('/api/groups/:id/leave', authMiddleware, (req, res) => {
  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ==========================================
// LIVE STUDY & NUDGES
// ==========================================
app.get('/api/live/rooms', authMiddleware, (_req, res) => {
  cleanupStaleLiveSessions();
  const rooms = db.prepare(`
    SELECT r.*,
      (SELECT COUNT(*) FROM live_sessions ls WHERE ls.room_id = r.id) AS active_count
    FROM live_rooms r
    ORDER BY active_count DESC, r.created_at ASC
  `).all();
  res.json({ rooms });
});

app.post('/api/live/rooms', authMiddleware, (req, res) => {
  const { name, emoji = '🎧', description = '' } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Введите название комнаты' });
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO live_rooms (id, name, emoji, description, creator_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, String(name).trim(), emoji, String(description || '').trim(), req.user.id, now);

  const room = db.prepare('SELECT *, 0 AS active_count FROM live_rooms WHERE id = ?').get(id);
  broadcast('live_update', { reason: 'room_created' });
  res.status(201).json({ room });
});

app.get('/api/live/studying', authMiddleware, (req, res) => {
  cleanupStaleLiveSessions();
  const roomId = req.query.roomId ? String(req.query.roomId) : null;
  let rows;
  if (roomId) {
    rows = db.prepare(`
      SELECT ls.*, u.username, u.display_name, u.avatar_emoji, u.avatar_color, r.name AS room_name, r.emoji AS room_emoji
      FROM live_sessions ls
      JOIN users u ON u.id = ls.user_id
      LEFT JOIN live_rooms r ON r.id = ls.room_id
      WHERE ls.room_id = ?
      ORDER BY ls.started_at ASC
    `).all(roomId);
  } else {
    rows = db.prepare(`
      SELECT ls.*, u.username, u.display_name, u.avatar_emoji, u.avatar_color, r.name AS room_name, r.emoji AS room_emoji
      FROM live_sessions ls
      JOIN users u ON u.id = ls.user_id
      LEFT JOIN live_rooms r ON r.id = ls.room_id
      ORDER BY ls.started_at ASC
    `).all();
  }
  res.json({ studying: rows });
});

app.post('/api/live/start', authMiddleware, (req, res) => {
  const { subjectName = 'Учёба', subjectEmoji = '📚', subjectColor = '#38BDF8', mode = 'pomodoro', roomId = null } = req.body || {};
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO live_sessions (user_id, subject_name, subject_emoji, subject_color, mode, room_id, started_at, last_ping_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      subject_name = excluded.subject_name,
      subject_emoji = excluded.subject_emoji,
      subject_color = excluded.subject_color,
      mode = excluded.mode,
      room_id = excluded.room_id,
      last_ping_at = excluded.last_ping_at
  `).run(req.user.id, subjectName, subjectEmoji, subjectColor, mode, roomId, now, now);

  broadcast('live_update', { userId: req.user.id, action: 'start' });
  res.json({ ok: true });
});

app.post('/api/live/keepalive', authMiddleware, (req, res) => {
  db.prepare('UPDATE live_sessions SET last_ping_at = ? WHERE user_id = ?').run(new Date().toISOString(), req.user.id);
  res.json({ ok: true });
});

app.post('/api/live/stop', authMiddleware, (req, res) => {
  db.prepare('DELETE FROM live_sessions WHERE user_id = ?').run(req.user.id);
  broadcast('live_update', { userId: req.user.id, action: 'stop' });
  res.json({ ok: true });
});

app.post('/api/live/nudge', authMiddleware, (req, res) => {
  const { toUserId, message = 'Так держать! Продолжай фокусироваться 🔥' } = req.body || {};
  if (!toUserId) return res.status(400).json({ error: 'Укажите получателя' });

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO nudges (id, from_user_id, to_user_id, message, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, req.user.id, toUserId, String(message).slice(0, 140), now);

  broadcast('nudge', {
    id,
    from: {
      id: req.user.id,
      display_name: req.user.display_name,
      avatar_emoji: req.user.avatar_emoji,
    },
    message,
    created_at: now,
  }, toUserId);

  res.json({ ok: true });
});

// Serve built frontend if present
const distDir = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3001;
server.listen(PORT, () => {
  console.log(`Eclipsa Web API listening on http://localhost:${PORT}`);
});
