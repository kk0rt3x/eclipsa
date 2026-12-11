import crypto from 'node:crypto';
import db from './db.js';
import { hashPassword } from './auth.js';

function daysAgoIso(daysAgo, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function seedIfEmpty() {
  const existing = db.prepare('SELECT COUNT(*) as c FROM users').get();
  if (existing.c > 0) return;

  const now = new Date().toISOString();
  const demoPass = hashPassword('demo1234');

  const users = [
    { id: 'u_demo', email: 'demo@eclipsa.app', username: 'eclipsa_demo', display_name: 'Алексей (Демо)', avatar_emoji: '🌒', avatar_color: '#0EA5E9', daily_goal_minutes: 120, is_bot: 0 },
    { id: 'u_alex', email: 'alex@eclipsa.app', username: 'alex_dev', display_name: 'Артём Код', avatar_emoji: '💻', avatar_color: '#6366F1', daily_goal_minutes: 180, is_bot: 1 },
    { id: 'u_maria', email: 'maria@eclipsa.app', username: 'maria_med', display_name: 'Мария Соколова', avatar_emoji: '🧬', avatar_color: '#10B981', daily_goal_minutes: 150, is_bot: 1 },
    { id: 'u_dmitry', email: 'dmitry@eclipsa.app', username: 'dmitry_math', display_name: 'Дмитрий Волков', avatar_emoji: '📐', avatar_color: '#F59E0B', daily_goal_minutes: 120, is_bot: 1 },
    { id: 'u_sofia', email: 'sofia@eclipsa.app', username: 'sofia_design', display_name: 'София Ким', avatar_emoji: '🎨', avatar_color: '#EC4899', daily_goal_minutes: 90, is_bot: 1 },
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (id, email, username, display_name, password_hash, avatar_emoji, avatar_color, daily_goal_minutes, is_bot, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const u of users) {
    insertUser.run(u.id, u.email, u.username, u.display_name, demoPass, u.avatar_emoji, u.avatar_color, u.daily_goal_minutes, u.is_bot, now);
  }

  // Subjects for demo user
  const demoSubjects = [
    { id: 'sub_1', name: 'Алгоритмы и код', emoji: '💻', color: '#38BDF8', target_hours: 15 },
    { id: 'sub_2', name: 'Математика', emoji: '📐', color: '#818CF8', target_hours: 12 },
    { id: 'sub_3', name: 'Английский язык', emoji: '🌍', color: '#34D399', target_hours: 8 },
    { id: 'sub_4', name: 'Дизайн систем', emoji: '🎨', color: '#F472B6', target_hours: 6 },
    { id: 'sub_5', name: 'Чтение и заметки', emoji: '📖', color: '#FBBF24', target_hours: 5 },
  ];

  const insertSub = db.prepare(`
    INSERT INTO subjects (id, user_id, name, emoji, color, target_hours, is_archived, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `);

  for (const s of demoSubjects) {
    insertSub.run(s.id, 'u_demo', s.name, s.emoji, s.color, s.target_hours, now);
  }

  // Sessions for demo user over the past 35 days (including a 7-day active streak!)
  const insertSession = db.prepare(`
    INSERT INTO study_sessions (id, user_id, subject_id, subject_name, subject_emoji, subject_color, mode, started_at, ended_at, duration_seconds, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const patterns = [
    { daysAgo: 0, hour: 9, min: 30, dur: 50 * 60, sub: demoSubjects[0], mode: 'pomodoro', note: 'Графы и BFS/DFS' },
    { daysAgo: 0, hour: 11, min: 15, dur: 45 * 60, sub: demoSubjects[1], mode: 'stopwatch', note: 'Линейная алгебра' },
    { daysAgo: 0, hour: 14, min: 0, dur: 25 * 60, sub: demoSubjects[2], mode: 'pomodoro', note: 'Повторение лексики' },
    { daysAgo: 1, hour: 10, min: 0, dur: 75 * 60, sub: demoSubjects[0], mode: 'pomodoro', note: 'Рефакторинг API' },
    { daysAgo: 1, hour: 16, min: 30, dur: 50 * 60, sub: demoSubjects[3], mode: 'stopwatch', note: 'Компоненты UI' },
    { daysAgo: 2, hour: 11, min: 0, dur: 60 * 60, sub: demoSubjects[1], mode: 'pomodoro', note: 'Интегралы' },
    { daysAgo: 2, hour: 19, min: 0, dur: 40 * 60, sub: demoSubjects[4], mode: 'stopwatch', note: 'Глава 4' },
    { daysAgo: 3, hour: 9, min: 0, dur: 90 * 60, sub: demoSubjects[0], mode: 'pomodoro', note: 'TypeScript Generics' },
    { daysAgo: 4, hour: 13, min: 0, dur: 50 * 60, sub: demoSubjects[2], mode: 'pomodoro', note: 'Listening practice' },
    { daysAgo: 4, hour: 18, min: 0, dur: 45 * 60, sub: demoSubjects[1], mode: 'stopwatch', note: 'Теория вероятностей' },
    { daysAgo: 5, hour: 10, min: 30, dur: 80 * 60, sub: demoSubjects[0], mode: 'pomodoro', note: 'SQLite оптимизация' },
    { daysAgo: 6, hour: 15, min: 0, dur: 55 * 60, sub: demoSubjects[3], mode: 'stopwatch', note: 'Типографика' },
  ];

  // Add older sessions for a rich heatmap
  for (let d = 8; d <= 45; d++) {
    if (d % 4 === 0) continue; // occasional rest days
    const sub = demoSubjects[d % demoSubjects.length];
    const dur = (25 + (d * 17) % 95) * 60;
    const hour = 9 + (d * 3) % 10;
    patterns.push({ daysAgo: d, hour, min: 0, dur, sub, mode: d % 2 === 0 ? 'pomodoro' : 'stopwatch', note: '' });
  }

  for (const p of patterns) {
    const start = new Date(daysAgoIso(p.daysAgo, p.hour, p.min));
    const end = new Date(start.getTime() + p.dur * 1000);
    insertSession.run(
      crypto.randomUUID(),
      'u_demo',
      p.sub.id,
      p.sub.name,
      p.sub.emoji,
      p.sub.color,
      p.mode,
      start.toISOString(),
      end.toISOString(),
      p.dur,
      p.note,
      start.toISOString()
    );
  }

  // Sessions for friends so leaderboard & group progress look real
  const friendConfigs = [
    { userId: 'u_alex', subName: 'System Design', emoji: '💻', color: '#6366F1', dailyMins: [140, 110, 95, 130, 85, 120, 60] },
    { userId: 'u_maria', subName: 'Анатомия', emoji: '🧬', color: '#10B981', dailyMins: [165, 145, 120, 150, 90, 110, 100] },
    { userId: 'u_dmitry', subName: 'Матанализ', emoji: '📐', color: '#F59E0B', dailyMins: [80, 95, 60, 70, 50, 0, 90] },
    { userId: 'u_sofia', subName: 'UI/UX', emoji: '🎨', color: '#EC4899', dailyMins: [60, 45, 90, 50, 75, 40, 30] },
  ];

  for (const fc of friendConfigs) {
    fc.dailyMins.forEach((mins, idx) => {
      if (mins <= 0) return;
      const start = new Date(daysAgoIso(idx, 10 + (idx % 6), 0));
      const end = new Date(start.getTime() + mins * 60 * 1000);
      insertSession.run(
        crypto.randomUUID(),
        fc.userId,
        null,
        fc.subName,
        fc.emoji,
        fc.color,
        'pomodoro',
        start.toISOString(),
        end.toISOString(),
        mins * 60,
        '',
        start.toISOString()
      );
    });
  }

  // Friendships for demo user
  const insertFriend = db.prepare(`
    INSERT INTO friendships (id, requester_id, addressee_id, status, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertFriend.run(crypto.randomUUID(), 'u_demo', 'u_alex', 'accepted', now);
  insertFriend.run(crypto.randomUUID(), 'u_demo', 'u_maria', 'accepted', now);
  insertFriend.run(crypto.randomUUID(), 'u_demo', 'u_dmitry', 'accepted', now);
  insertFriend.run(crypto.randomUUID(), 'u_sofia', 'u_demo', 'pending', now); // incoming request!

  // Study group
  const groupId = 'grp_eclipsa_club';
  db.prepare(`
    INSERT INTO study_groups (id, name, description, emoji, invite_code, owner_id, weekly_goal_hours, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(groupId, 'Ночной фокус', 'Учимся каждый день без отвлечений', '🌒', 'ECLIPS26', 'u_demo', 35, now);

  const insertMember = db.prepare(`
    INSERT INTO group_members (group_id, user_id, role, joined_at)
    VALUES (?, ?, ?, ?)
  `);
  insertMember.run(groupId, 'u_demo', 'owner', now);
  insertMember.run(groupId, 'u_alex', 'member', now);
  insertMember.run(groupId, 'u_maria', 'member', now);

  // Live Study Rooms
  const insertRoom = db.prepare(`
    INSERT INTO live_rooms (id, name, emoji, description, creator_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertRoom.run('room_library', 'Тихая библиотека', '🏛️', 'Глубокий фокус в тишине, 50/10', 'u_maria', now);
  insertRoom.run('room_coding', 'Ночной кодинг', '💻', 'Код, алгоритмы и пет-проекты', 'u_alex', now);
  insertRoom.run('room_exams', 'Подготовка к экзаменам', '🎯', 'Помодоро 25/5, держим темп', 'u_dmitry', now);

  // Active live sessions for bots so Live Study feels alive immediately
  const insertLive = db.prepare(`
    INSERT INTO live_sessions (user_id, subject_name, subject_emoji, subject_color, mode, room_id, started_at, last_ping_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const minsAgo = (m) => new Date(Date.now() - m * 60 * 1000).toISOString();
  insertLive.run('u_alex', 'System Design', '💻', '#6366F1', 'pomodoro', 'room_coding', minsAgo(23), now);
  insertLive.run('u_maria', 'Анатомия', '🧬', '#10B981', 'stopwatch', 'room_library', minsAgo(41), now);
  insertLive.run('u_dmitry', 'Матанализ', '📐', '#F59E0B', 'pomodoro', 'room_exams', minsAgo(12), now);
}
