import { supabase } from './supabase';
import type {
  DayTimelineData,
  FriendItem,
  FriendRequestItem,
  LeaderboardEntry,
  LiveParticipant,
  LiveRoom,
  StatsSummary,
  StudyGroup,
  StudySession,
  Subject,
  User,
} from './types';

// ==========================================
// FORMATTING HELPERS
// ==========================================
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}м`;
  return `${s}с`;
}

export function formatTimerClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(sec)}`;
  return `${pad(m)}:${pad(sec)}`;
}

export function formatHoursDecimal(seconds: number): string {
  return (seconds / 3600).toFixed(1);
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeStreaks(daySecondsMap: Record<string, number>) {
  const activeDates = Object.entries(daySecondsMap)
    .filter(([, sec]) => sec >= 60)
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

  let currentStreak = 0;
  const cursor = new Date(today);
  if (!studiedToday && dateSet.has(yesterdayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dateSet.has(toLocalDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  let bestStreak = 0;
  let run = 0;
  let prevTime: number | null = null;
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

  return { currentStreak, bestStreak, activeDays: activeDates.length, studiedToday };
}

function summarizeSessions(sessions: Pick<StudySession, 'subject_name' | 'subject_emoji' | 'started_at' | 'duration_seconds'>[]) {
  const heatmap: Record<string, number> = {};
  let todaySeconds = 0;
  let weekSeconds = 0;
  let totalSeconds = 0;
  const subTotals: Record<string, number> = {};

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

// ==========================================
// PROFILE BOOTSTRAP & AUTH
// ==========================================
async function ensureProfile(authUser: { id: string; email?: string; user_metadata?: Record<string, unknown> }): Promise<User> {
  const { data: existing } = await supabase
    .from('eclipsa_profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  if (existing) {
    return {
      ...existing,
      email: authUser.email || '',
    } as User;
  }

  const meta = authUser.user_metadata || {};
  const rawBase = String(meta.username || (authUser.email || 'user').split('@')[0])
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18) || 'student';
  const username = `${rawBase}_${authUser.id.slice(0, 4)}`;
  const displayName = String(meta.display_name || rawBase);

  const { data: created, error } = await supabase
    .from('eclipsa_profiles')
    .insert({
      id: authUser.id,
      username,
      display_name: displayName,
      avatar_emoji: '🌒',
      avatar_color: '#0EA5E9',
      daily_goal_minutes: 120,
    })
    .select()
    .single();

  if (error) throw new Error(error.message);

  // Create 3 starter subjects for the new user
  await supabase.from('eclipsa_subjects').insert([
    { user_id: authUser.id, name: 'Алгоритмы и код', emoji: '💻', color: '#38BDF8', target_hours: 15 },
    { user_id: authUser.id, name: 'Математика', emoji: '📐', color: '#818CF8', target_hours: 12 },
    { user_id: authUser.id, name: 'Английский язык', emoji: '🌍', color: '#34D399', target_hours: 8 },
  ]);

  return {
    ...created,
    email: authUser.email || '',
  } as User;
}

export async function getCurrentUser(): Promise<User | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) return null;
  return ensureProfile(session.user);
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error || !data.user) {
    throw new Error(error?.message || 'Неверный email или пароль');
  }
  return ensureProfile(data.user);
}

export async function registerWithEmail(params: {
  email: string;
  username: string;
  displayName: string;
  password: string;
}): Promise<User> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanUser = params.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUser.length < 3) {
    throw new Error('Username должен быть минимум 3 символа (латиница, цифры, _)');
  }

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: {
      data: {
        username: cleanUser,
        display_name: params.displayName.trim() || cleanUser,
      },
    },
  });

  if (error) throw new Error(error.message);
  if (!data.session || !data.user) {
    throw new Error('Проверьте почту и подтвердите email, чтобы войти');
  }
  return ensureProfile(data.user);
}

export async function signOutUser(): Promise<void> {
  await stopLiveSession().catch(() => {});
  await supabase.auth.signOut();
}

export async function updateUserProfile(
  userId: string,
  payload: { display_name?: string; avatar_emoji?: string; avatar_color?: string; daily_goal_minutes?: number }
): Promise<User> {
  const { data, error } = await supabase
    .from('eclipsa_profiles')
    .update(payload)
    .eq('id', userId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  const { data: { session } } = await supabase.auth.getSession();
  return { ...data, email: session?.user?.email || '' } as User;
}

// ==========================================
// SUBJECTS
// ==========================================
export async function fetchSubjects(userId: string): Promise<Subject[]> {
  const [{ data: subs, error }, { data: sess }] = await Promise.all([
    supabase
      .from('eclipsa_subjects')
      .select('*')
      .eq('user_id', userId)
      .eq('is_archived', false)
      .order('created_at', { ascending: true }),
    supabase
      .from('eclipsa_sessions')
      .select('subject_id, duration_seconds')
      .eq('user_id', userId),
  ]);

  if (error) throw new Error(error.message);

  const totals: Record<string, number> = {};
  for (const s of sess || []) {
    if (s.subject_id) {
      totals[s.subject_id] = (totals[s.subject_id] || 0) + (Number(s.duration_seconds) || 0);
    }
  }

  return (subs || []).map((s) => ({
    ...s,
    target_hours: Number(s.target_hours) || 10,
    total_seconds: totals[s.id] || 0,
  })) as Subject[];
}

export async function createSubject(userId: string, payload: { name: string; emoji: string; color: string }): Promise<Subject> {
  const { data, error } = await supabase
    .from('eclipsa_subjects')
    .insert({
      user_id: userId,
      name: payload.name.trim(),
      emoji: payload.emoji,
      color: payload.color,
      target_hours: 10,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return { ...data, target_hours: Number(data.target_hours) || 10, total_seconds: 0 } as Subject;
}

export async function archiveSubject(subjectId: string): Promise<void> {
  const { error } = await supabase
    .from('eclipsa_subjects')
    .update({ is_archived: true })
    .eq('id', subjectId);
  if (error) throw new Error(error.message);
}

// ==========================================
// SESSIONS & STATS
// ==========================================
export async function saveStudySession(
  userId: string,
  payload: {
    subjectId: string | null;
    subjectName: string;
    subjectEmoji: string;
    subjectColor: string;
    mode: 'pomodoro' | 'stopwatch';
    startedAt: string;
    endedAt: string;
    durationSeconds: number;
    note: string;
  }
): Promise<StudySession> {
  const { data, error } = await supabase
    .from('eclipsa_sessions')
    .insert({
      user_id: userId,
      subject_id: payload.subjectId,
      subject_name: payload.subjectName,
      subject_emoji: payload.subjectEmoji,
      subject_color: payload.subjectColor,
      mode: payload.mode,
      started_at: payload.startedAt,
      ended_at: payload.endedAt,
      duration_seconds: Math.round(payload.durationSeconds),
      note: payload.note.slice(0, 300),
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as StudySession;
}

export async function deleteStudySession(sessionId: string): Promise<void> {
  const { error } = await supabase.from('eclipsa_sessions').delete().eq('id', sessionId);
  if (error) throw new Error(error.message);
}

export async function fetchStatsSummary(userId: string, dailyGoalMinutes = 120): Promise<StatsSummary> {
  const { data, error } = await supabase
    .from('eclipsa_sessions')
    .select('*')
    .eq('user_id', userId)
    .order('started_at', { ascending: false });

  if (error) throw new Error(error.message);
  const sessions = (data || []) as StudySession[];

  const heatmap: Record<string, number> = {};
  const subjectMap: Record<string, { id: string; name: string; emoji: string; color: string; seconds: number; sessionsCount: number }> = {};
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
    if (key === todayKey) todaySeconds += dur;
    if (new Date(s.started_at) >= weekCutoff) weekSeconds += dur;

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

export async function fetchDayTimeline(userId: string, targetDate: string): Promise<DayTimelineData> {
  const [y, m, d] = targetDate.split('-').map(Number);
  const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0);
  const dayEnd = new Date(y, m - 1, d, 23, 59, 59, 999);

  const { data, error } = await supabase
    .from('eclipsa_sessions')
    .select('*')
    .eq('user_id', userId)
    .gte('started_at', dayStart.toISOString())
    .lte('started_at', dayEnd.toISOString())
    .order('started_at', { ascending: true });

  if (error) throw new Error(error.message);
  const sessions = (data || []) as StudySession[];
  const totalSeconds = sessions.reduce((acc, s) => acc + (Number(s.duration_seconds) || 0), 0);
  return { date: targetDate, totalSeconds, sessions };
}

// ==========================================
// FRIENDS & LEADERBOARD
// ==========================================
async function getFriendships(userId: string) {
  const { data, error } = await supabase
    .from('eclipsa_friendships')
    .select('*')
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);
  if (error) throw new Error(error.message);
  return data || [];
}

export async function searchUsers(userId: string, q: string) {
  const clean = q.trim();
  if (!clean) return [];

  const [{ data: users }, rels] = await Promise.all([
    supabase
      .from('eclipsa_profiles')
      .select('id, username, display_name, avatar_emoji, avatar_color')
      .neq('id', userId)
      .or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`)
      .limit(15),
    getFriendships(userId),
  ]);

  const relMap: Record<string, 'friend' | 'outgoing' | 'incoming'> = {};
  for (const r of rels) {
    const other = r.requester_id === userId ? r.addressee_id : r.requester_id;
    relMap[other] = r.status === 'accepted' ? 'friend' : r.requester_id === userId ? 'outgoing' : 'incoming';
  }

  return (users || []).map((u) => ({
    ...u,
    relation: (relMap[u.id] || 'none') as 'none' | 'friend' | 'outgoing' | 'incoming',
  }));
}

export async function fetchFriendsData(userId: string): Promise<{
  friends: FriendItem[];
  incoming: FriendRequestItem[];
}> {
  const rels = await getFriendships(userId);
  const friendIds = rels
    .filter((r) => r.status === 'accepted')
    .map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id));

  const incomingRows = rels.filter((r) => r.status === 'pending' && r.addressee_id === userId);
  const incomingIds = incomingRows.map((r) => r.requester_id);

  const allProfileIds = Array.from(new Set([...friendIds, ...incomingIds]));
  if (allProfileIds.length === 0) return { friends: [], incoming: [] };

  const staleCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const [{ data: profiles }, { data: sessions }, { data: lives }] = await Promise.all([
    supabase.from('eclipsa_profiles').select('*').in('id', allProfileIds),
    friendIds.length
      ? supabase
          .from('eclipsa_sessions')
          .select('user_id, subject_name, subject_emoji, started_at, duration_seconds')
          .in('user_id', friendIds)
      : Promise.resolve({ data: [] }),
    friendIds.length
      ? supabase
          .from('eclipsa_live_sessions')
          .select('*')
          .in('user_id', friendIds)
          .gte('last_ping_at', staleCutoff)
      : Promise.resolve({ data: [] }),
  ]);

  const profMap = new Map((profiles || []).map((p) => [p.id, p]));
  const liveMap = new Map((lives || []).map((l) => [l.user_id, l]));
  const sessByUser = new Map<string, typeof sessions>();
  for (const s of sessions || []) {
    const arr = sessByUser.get(s.user_id) || [];
    arr.push(s);
    sessByUser.set(s.user_id, arr);
  }

  const friends: FriendItem[] = friendIds
    .map((fid) => {
      const p = profMap.get(fid);
      if (!p) return null;
      const metrics = summarizeSessions(sessByUser.get(fid) || []);
      const live = liveMap.get(fid) || null;
      return {
        id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_emoji: p.avatar_emoji,
        avatar_color: p.avatar_color,
        ...metrics,
        live,
      };
    })
    .filter(Boolean) as FriendItem[];

  friends.sort((a, b) => b.weekSeconds - a.weekSeconds);

  const incoming: FriendRequestItem[] = incomingRows
    .map((r) => {
      const p = profMap.get(r.requester_id);
      if (!p) return null;
      return {
        request_id: r.id,
        id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_emoji: p.avatar_emoji,
        avatar_color: p.avatar_color,
        created_at: r.created_at,
      };
    })
    .filter(Boolean) as FriendRequestItem[];

  return { friends, incoming };
}

export async function sendFriendRequest(userId: string, targetUserId: string): Promise<void> {
  const { error } = await supabase.from('eclipsa_friendships').insert({
    requester_id: userId,
    addressee_id: targetUserId,
    status: 'pending',
  });
  if (error) throw new Error(error.message);
}

export async function respondFriendRequest(requestId: string, action: 'accept' | 'decline'): Promise<void> {
  if (action === 'accept') {
    const { error } = await supabase
      .from('eclipsa_friendships')
      .update({ status: 'accepted' })
      .eq('id', requestId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from('eclipsa_friendships').delete().eq('id', requestId);
    if (error) throw new Error(error.message);
  }
}

export async function fetchLeaderboard(userId: string, period: 'today' | 'week' | 'all'): Promise<LeaderboardEntry[]> {
  const rels = await getFriendships(userId);
  const friendIds = rels
    .filter((r) => r.status === 'accepted')
    .map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id));
  const ids = [userId, ...friendIds];
  const staleCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();

  const [{ data: profiles }, { data: sessions }, { data: lives }] = await Promise.all([
    supabase.from('eclipsa_profiles').select('*').in('id', ids),
    supabase
      .from('eclipsa_sessions')
      .select('user_id, subject_name, subject_emoji, started_at, duration_seconds')
      .in('user_id', ids),
    supabase
      .from('eclipsa_live_sessions')
      .select('user_id')
      .in('user_id', ids)
      .gte('last_ping_at', staleCutoff),
  ]);

  const liveSet = new Set((lives || []).map((l) => l.user_id));
  const sessByUser = new Map<string, NonNullable<typeof sessions>>();
  for (const s of sessions || []) {
    const arr = sessByUser.get(s.user_id) || [];
    arr.push(s);
    sessByUser.set(s.user_id, arr);
  }

  return (profiles || [])
    .map((p) => {
      const m = summarizeSessions(sessByUser.get(p.id) || []);
      const scoreSeconds = period === 'today' ? m.todaySeconds : period === 'all' ? m.totalSeconds : m.weekSeconds;
      return {
        id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_emoji: p.avatar_emoji,
        avatar_color: p.avatar_color,
        isMe: p.id === userId,
        scoreSeconds,
        todaySeconds: m.todaySeconds,
        weekSeconds: m.weekSeconds,
        totalSeconds: m.totalSeconds,
        currentStreak: m.currentStreak,
        topSubject: m.topSubject,
        isLive: liveSet.has(p.id),
      };
    })
    .sort((a, b) => b.scoreSeconds - a.scoreSeconds);
}

// ==========================================
// GROUPS
// ==========================================
export async function fetchGroups(userId: string): Promise<StudyGroup[]> {
  const { data: myMemberships, error } = await supabase
    .from('eclipsa_group_members')
    .select('group_id, role')
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
  if (!myMemberships || myMemberships.length === 0) return [];

  const groupIds = myMemberships.map((m) => m.group_id);
  const myRoleMap = new Map(myMemberships.map((m) => [m.group_id, m.role]));

  const [{ data: groups }, { data: allMembers }] = await Promise.all([
    supabase.from('eclipsa_groups').select('*').in('id', groupIds).order('created_at', { ascending: false }),
    supabase.from('eclipsa_group_members').select('*').in('group_id', groupIds),
  ]);

  const memberUserIds = Array.from(new Set((allMembers || []).map((m) => m.user_id)));
  const [{ data: profiles }, { data: sessions }] = await Promise.all([
    supabase.from('eclipsa_profiles').select('*').in('id', memberUserIds),
    supabase
      .from('eclipsa_sessions')
      .select('user_id, subject_name, subject_emoji, started_at, duration_seconds')
      .in('user_id', memberUserIds),
  ]);

  const profMap = new Map((profiles || []).map((p) => [p.id, p]));
  const sessByUser = new Map<string, NonNullable<typeof sessions>>();
  for (const s of sessions || []) {
    const arr = sessByUser.get(s.user_id) || [];
    arr.push(s);
    sessByUser.set(s.user_id, arr);
  }

  return (groups || []).map((g) => {
    const gMembers = (allMembers || []).filter((m) => m.group_id === g.id);
    let groupWeekSeconds = 0;
    const members = gMembers
      .map((m) => {
        const p = profMap.get(m.user_id);
        if (!p) return null;
        const metrics = summarizeSessions(sessByUser.get(m.user_id) || []);
        groupWeekSeconds += metrics.weekSeconds;
        return {
          id: p.id,
          username: p.username,
          display_name: p.display_name,
          avatar_emoji: p.avatar_emoji,
          avatar_color: p.avatar_color,
          role: m.role,
          weekSeconds: metrics.weekSeconds,
          currentStreak: metrics.currentStreak,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b!.weekSeconds - a!.weekSeconds) as StudyGroup['members'];

    return {
      ...g,
      weekly_goal_hours: Number(g.weekly_goal_hours) || 25,
      role: myRoleMap.get(g.id) || 'member',
      groupWeekSeconds,
      members,
    };
  });
}

export async function createGroup(
  userId: string,
  payload: { name: string; emoji: string; weeklyGoalHours: number }
): Promise<void> {
  const inviteCode = Math.random().toString(36).slice(2, 10).toUpperCase();
  const { data: group, error } = await supabase
    .from('eclipsa_groups')
    .insert({
      name: payload.name.trim(),
      emoji: payload.emoji,
      invite_code: inviteCode,
      owner_id: userId,
      weekly_goal_hours: payload.weeklyGoalHours,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  const { error: memErr } = await supabase.from('eclipsa_group_members').insert({
    group_id: group.id,
    user_id: userId,
    role: 'owner',
  });
  if (memErr) throw new Error(memErr.message);
}

export async function joinGroupByCode(userId: string, code: string): Promise<void> {
  const clean = code.trim().toUpperCase();
  const { data: group, error } = await supabase
    .from('eclipsa_groups')
    .select('id')
    .eq('invite_code', clean)
    .maybeSingle();

  if (error || !group) throw new Error('Группа с таким кодом не найдена');

  const { error: joinErr } = await supabase
    .from('eclipsa_group_members')
    .upsert({ group_id: group.id, user_id: userId, role: 'member' }, { onConflict: 'group_id,user_id' });
  if (joinErr) throw new Error(joinErr.message);
}

export async function leaveGroup(userId: string, groupId: string): Promise<void> {
  const { error } = await supabase
    .from('eclipsa_group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

// ==========================================
// LIVE STUDY & NUDGES
// ==========================================
export async function fetchLiveRooms(): Promise<LiveRoom[]> {
  const staleCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const [{ data: rooms, error }, { data: lives }] = await Promise.all([
    supabase.from('eclipsa_live_rooms').select('*').order('created_at', { ascending: true }),
    supabase.from('eclipsa_live_sessions').select('room_id').gte('last_ping_at', staleCutoff),
  ]);
  if (error) throw new Error(error.message);

  const counts: Record<string, number> = {};
  for (const l of lives || []) {
    if (l.room_id) counts[l.room_id] = (counts[l.room_id] || 0) + 1;
  }

  return (rooms || [])
    .map((r) => ({ ...r, active_count: counts[r.id] || 0 }))
    .sort((a, b) => b.active_count - a.active_count);
}

export async function createLiveRoom(
  userId: string,
  payload: { name: string; emoji: string; description: string }
): Promise<void> {
  const { error } = await supabase.from('eclipsa_live_rooms').insert({
    name: payload.name.trim(),
    emoji: payload.emoji,
    description: payload.description.trim(),
    creator_id: userId,
  });
  if (error) throw new Error(error.message);
}

export async function fetchLiveStudying(roomId: string | null): Promise<LiveParticipant[]> {
  const staleCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  let query = supabase
    .from('eclipsa_live_sessions')
    .select('*')
    .gte('last_ping_at', staleCutoff)
    .order('started_at', { ascending: true });

  if (roomId) query = query.eq('room_id', roomId);

  const { data: lives, error } = await query;
  if (error) throw new Error(error.message);
  if (!lives || lives.length === 0) return [];

  const userIds = lives.map((l) => l.user_id);
  const roomIds = Array.from(new Set(lives.map((l) => l.room_id).filter(Boolean))) as string[];

  const [{ data: profiles }, { data: rooms }] = await Promise.all([
    supabase.from('eclipsa_profiles').select('*').in('id', userIds),
    roomIds.length
      ? supabase.from('eclipsa_live_rooms').select('id, name, emoji').in('id', roomIds)
      : Promise.resolve({ data: [] }),
  ]);

  const profMap = new Map((profiles || []).map((p) => [p.id, p]));
  const roomMap = new Map((rooms || []).map((r) => [r.id, r]));

  return lives
    .map((l) => {
      const p = profMap.get(l.user_id);
      if (!p) return null;
      const r = l.room_id ? roomMap.get(l.room_id) : null;
      return {
        user_id: l.user_id,
        username: p.username,
        display_name: p.display_name,
        avatar_emoji: p.avatar_emoji,
        avatar_color: p.avatar_color,
        subject_name: l.subject_name,
        subject_emoji: l.subject_emoji,
        subject_color: l.subject_color,
        mode: l.mode,
        room_id: l.room_id,
        room_name: r?.name || null,
        room_emoji: r?.emoji || null,
        started_at: l.started_at,
      };
    })
    .filter(Boolean) as LiveParticipant[];
}

export async function startLiveSession(
  userId: string,
  payload: { subjectName: string; subjectEmoji: string; subjectColor: string; mode: string; roomId: string | null }
): Promise<void> {
  const now = new Date().toISOString();
  await supabase.from('eclipsa_live_sessions').upsert(
    {
      user_id: userId,
      subject_name: payload.subjectName,
      subject_emoji: payload.subjectEmoji,
      subject_color: payload.subjectColor,
      mode: payload.mode,
      room_id: payload.roomId,
      started_at: now,
      last_ping_at: now,
    },
    { onConflict: 'user_id' }
  );
}

export async function keepaliveLiveSession(userId: string): Promise<void> {
  await supabase
    .from('eclipsa_live_sessions')
    .update({ last_ping_at: new Date().toISOString() })
    .eq('user_id', userId);
}

export async function stopLiveSession(): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) return;
  await supabase.from('eclipsa_live_sessions').delete().eq('user_id', session.user.id);
}

export async function sendNudge(fromUserId: string, toUserId: string, message: string): Promise<void> {
  const { error } = await supabase.from('eclipsa_nudges').insert({
    from_user_id: fromUserId,
    to_user_id: toUserId,
    message: message.slice(0, 140),
  });
  if (error) throw new Error(error.message);
}
