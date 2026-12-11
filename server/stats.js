import db from './db.js';

export function toLocalDateKey(isoOrDate) {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeStreaks(daySecondsMap) {
  const activeDates = Object.entries(daySecondsMap)
    .filter(([, sec]) => sec >= 60) // at least 1 minute counts for a study day
    .map(([date]) => date)
    .sort();

  if (activeDates.length === 0) {
    return { currentStreak: 0, bestStreak: 0, activeDays: 0, studiedToday: false };
  }

  const dateSet = new Set(activeDates);
  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  const studiedToday = dateSet.has(todayKey);

  // Current streak: count backwards from today (or yesterday if not yet studied today)
  let currentStreak = 0;
  let cursor = new Date(today);
  if (!studiedToday && dateSet.has(yesterdayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dateSet.has(toLocalDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Best streak across all active dates
  let bestStreak = 0;
  let run = 0;
  let prevTime = null;
  for (const ds of activeDates) {
    const [y, m, d] = ds.split('-').map(Number);
    const t = new Date(y, m - 1, d).getTime();
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      run++;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prevTime = t;
  }

  return {
    currentStreak,
    bestStreak,
    activeDays: activeDates.length,
    studiedToday,
  };
}

export function getUserStatsSummary(userId, dailyGoalMinutes = 120) {
  const sessions = db.prepare(`
    SELECT id, subject_id, subject_name, subject_emoji, subject_color, mode, started_at, ended_at, duration_seconds, note
    FROM study_sessions
    WHERE user_id = ?
    ORDER BY started_at DESC
  `).all(userId);

  const heatmap = {};
  const subjectMap = {};
  let totalSeconds = 0;
  let todaySeconds = 0;
  let weekSeconds = 0;

  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const weekCutoff = new Date(now);
  weekCutoff.setDate(weekCutoff.getDate() - 6);
  weekCutoff.setHours(0, 0, 0, 0);

  for (const s of sessions) {
    const dur = Number(s.duration_seconds) || 0;
    totalSeconds += dur;
    const key = toLocalDateKey(s.started_at);
    heatmap[key] = (heatmap[key] || 0) + dur;

    if (key === todayKey) {
      todaySeconds += dur;
    }
    if (new Date(s.started_at) >= weekCutoff) {
      weekSeconds += dur;
    }

    const subKey = s.subject_id || s.subject_name;
    if (!subjectMap[subKey]) {
      subjectMap[subKey] = {
        id: s.subject_id || subKey,
        name: s.subject_name,
        emoji: s.subject_emoji || '📚',
        color: s.subject_color || '#38BDF8',
        seconds: 0,
        sessionsCount: 0,
      };
    }
    subjectMap[subKey].seconds += dur;
    subjectMap[subKey].sessionsCount += 1;
  }

  // Last 30 days array for bar chart
  const last30Days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = toLocalDateKey(d);
    last30Days.push({
      date: key,
      label: d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
      weekday: d.toLocaleDateString('ru-RU', { weekday: 'short' }),
      seconds: heatmap[key] || 0,
    });
  }

  const streaks = computeStreaks(heatmap);
  const subjectBreakdown = Object.values(subjectMap).sort((a, b) => b.seconds - a.seconds);

  return {
    todaySeconds,
    weekSeconds,
    totalSeconds,
    sessionsCount: sessions.length,
    dailyGoalMinutes,
    ...streaks,
    heatmap,
    last30Days,
    subjectBreakdown,
    recentSessions: sessions.slice(0, 20),
  };
}

export function getUserQuickMetrics(userId) {
  const sessions = db.prepare(`
    SELECT subject_name, subject_emoji, started_at, duration_seconds
    FROM study_sessions
    WHERE user_id = ?
  `).all(userId);

  const heatmap = {};
  let todaySeconds = 0;
  let weekSeconds = 0;
  let totalSeconds = 0;
  const subTotals = {};

  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const weekCutoff = new Date(now);
  weekCutoff.setDate(weekCutoff.getDate() - 6);
  weekCutoff.setHours(0, 0, 0, 0);

  for (const s of sessions) {
    const dur = Number(s.duration_seconds) || 0;
    totalSeconds += dur;
    const key = toLocalDateKey(s.started_at);
    heatmap[key] = (heatmap[key] || 0) + dur;
    if (key === todayKey) todaySeconds += dur;
    if (new Date(s.started_at) >= weekCutoff) weekSeconds += dur;
    const subKey = `${s.subject_emoji || '📚'} ${s.subject_name}`;
    subTotals[subKey] = (subTotals[subKey] || 0) + dur;
  }

  const topSubject = Object.entries(subTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const { currentStreak } = computeStreaks(heatmap);

  return { todaySeconds, weekSeconds, totalSeconds, currentStreak, topSubject };
}
