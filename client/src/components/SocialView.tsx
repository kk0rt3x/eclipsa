import React, { useEffect, useState } from 'react';
import {
  Radio,
  Trophy,
  Users,
  Layers,
  Search,
  UserPlus,
  Check,
  X,
  Flame,
  Sparkles,
  Plus,
  Copy,
  LogOut,
} from 'lucide-react';
import { api, formatDuration, formatHoursDecimal, formatTimerClock } from '../api';
import type {
  FriendItem,
  FriendRequestItem,
  LeaderboardEntry,
  LiveParticipant,
  LiveRoom,
  StudyGroup,
  User,
} from '../types';

interface Props {
  user: User;
  liveRefreshKey: number;
  onNotify: (msg: string) => void;
  onRoomsUpdated: (rooms: LiveRoom[]) => void;
}

type SocialSubTab = 'live' | 'leaderboard' | 'friends' | 'groups';

interface SearchUser {
  id: string;
  username: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  relation: 'none' | 'friend' | 'incoming' | 'outgoing';
}

export const SocialView: React.FC<Props> = ({ user, liveRefreshKey, onNotify, onRoomsUpdated }) => {
  const [subTab, setSubTab] = useState<SocialSubTab>('live');
  const [tickNow, setTickNow] = useState(() => Date.now());

  // Live Study
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [studying, setStudying] = useState<LiveParticipant[]>([]);
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomEmoji, setRoomEmoji] = useState('🎧');
  const [roomDesc, setRoomDesc] = useState('');

  // Leaderboard
  const [lbPeriod, setLbPeriod] = useState<'today' | 'week' | 'all'>('week');
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);

  // Friends
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestItem[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUser[]>([]);

  // Groups
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupEmoji, setGroupEmoji] = useState('🚀');
  const [groupGoal, setGroupGoal] = useState(25);
  const [joinCode, setJoinCode] = useState('');

  // Live ticking clock for active participants
  useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadLive = async () => {
    try {
      const [rRes, sRes] = await Promise.all([
        api<{ rooms: LiveRoom[] }>('/api/live/rooms'),
        api<{ studying: LiveParticipant[] }>(
          activeRoomId ? `/api/live/studying?roomId=${activeRoomId}` : '/api/live/studying'
        ),
      ]);
      setRooms(rRes.rooms);
      onRoomsUpdated(rRes.rooms);
      setStudying(sRes.studying);
    } catch {
      // ignore
    }
  };

  const loadLeaderboard = async () => {
    try {
      const res = await api<{ entries: LeaderboardEntry[] }>(`/api/leaderboard?period=${lbPeriod}`);
      setLbEntries(res.entries);
    } catch {
      // ignore
    }
  };

  const loadFriends = async () => {
    try {
      const res = await api<{ friends: FriendItem[]; incoming: FriendRequestItem[] }>('/api/friends');
      setFriends(res.friends);
      setIncoming(res.incoming);
    } catch {
      // ignore
    }
  };

  const loadGroups = async () => {
    try {
      const res = await api<{ groups: StudyGroup[] }>('/api/groups');
      setGroups(res.groups);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomId, liveRefreshKey]);

  useEffect(() => {
    if (subTab === 'leaderboard') loadLeaderboard();
    if (subTab === 'friends') loadFriends();
    if (subTab === 'groups') loadGroups();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, lbPeriod]);

  // Search users
  useEffect(() => {
    if (!searchQ.trim()) {
      setSearchResults([]);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await api<{ users: SearchUser[] }>(`/api/users/search?q=${encodeURIComponent(searchQ)}`);
        setSearchResults(res.users);
      } catch {
        // ignore
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchQ]);

  const handleNudge = async (toUserId: string, name: string) => {
    try {
      await api('/api/live/nudge', {
        method: 'POST',
        body: JSON.stringify({ toUserId, message: 'Так держать! Отличный фокус 🔥' }),
      });
      onNotify(`Вы подбодрили ${name} 👋`);
    } catch {
      onNotify('Не удалось отправить');
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    try {
      await api('/api/live/rooms', {
        method: 'POST',
        body: JSON.stringify({ name: roomName.trim(), emoji: roomEmoji, description: roomDesc.trim() }),
      });
      setRoomName('');
      setRoomDesc('');
      setShowNewRoom(false);
      onNotify('Комната Live Study создана');
      loadLive();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleSendFriendRequest = async (userId: string) => {
    try {
      await api('/api/friends/request', { method: 'POST', body: JSON.stringify({ userId }) });
      onNotify('Запрос в друзья отправлен');
      setSearchResults((prev) => prev.map((u) => (u.id === userId ? { ...u, relation: 'outgoing' } : u)));
      loadFriends();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleRespondRequest = async (requestId: string, action: 'accept' | 'decline') => {
    try {
      await api('/api/friends/respond', { method: 'POST', body: JSON.stringify({ requestId, action }) });
      onNotify(action === 'accept' ? 'Друг добавлен!' : 'Запрос отклонён');
      loadFriends();
      loadLeaderboard();
    } catch {
      // ignore
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    try {
      await api('/api/groups', {
        method: 'POST',
        body: JSON.stringify({ name: groupName.trim(), emoji: groupEmoji, weeklyGoalHours: groupGoal }),
      });
      setGroupName('');
      setShowNewGroup(false);
      onNotify('Учебная группа создана!');
      loadGroups();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      await api('/api/groups/join', { method: 'POST', body: JSON.stringify({ inviteCode: joinCode.trim() }) });
      setJoinCode('');
      onNotify('Вы вступили в группу!');
      loadGroups();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Код не найден');
    }
  };

  const handleLeaveGroup = async (groupId: string) => {
    try {
      await api(`/api/groups/${groupId}/leave`, { method: 'DELETE' });
      onNotify('Вы покинули группу');
      loadGroups();
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-tab Navigation */}
      <div className="flex flex-wrap items-center gap-2">
        {([
          { id: 'live', label: 'Live Study', icon: Radio, badge: studying.length },
          { id: 'leaderboard', label: 'Лидерборд', icon: Trophy },
          { id: 'friends', label: 'Друзья', icon: Users, badge: incoming.length || undefined },
          { id: 'groups', label: 'Группы', icon: Layers },
        ] as const).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-4 py-2 rounded-2xl text-sm font-medium flex items-center gap-2 transition cursor-pointer border ${
                active
                  ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                  : 'glass-card text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className={`w-4 h-4 ${t.id === 'live' && active ? 'text-emerald-400' : ''}`} />
              {t.label}
              {'badge' in t && t.badge ? (
                <span className="px-1.5 py-0.5 text-[10px] font-mono-num rounded-full bg-sky-500/25 text-sky-200">
                  {t.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ================= LIVE STUDY ================= */}
      {subTab === 'live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Rooms */}
          <div className="lg:col-span-4 glass-card rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Комнаты фокуса</h2>
              <button
                type="button"
                onClick={() => setShowNewRoom(true)}
                className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Создать
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveRoomId(null)}
              className={`w-full text-left px-3.5 py-2.5 rounded-2xl border transition cursor-pointer flex items-center justify-between ${
                activeRoomId === null
                  ? 'bg-sky-500/15 border-sky-400/40'
                  : 'bg-black/15 border-[var(--border-subtle)] hover:bg-white/5'
              }`}
            >
              <span className="text-sm font-medium">🌍 Все комнаты</span>
              <span className="text-xs font-mono-num text-emerald-400">
                {rooms.reduce((a, b) => a + b.active_count, 0)} онлайн
              </span>
            </button>

            {rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setActiveRoomId(r.id)}
                className={`w-full text-left px-3.5 py-3 rounded-2xl border transition cursor-pointer ${
                  activeRoomId === r.id
                    ? 'bg-sky-500/15 border-sky-400/40'
                    : 'bg-black/15 border-[var(--border-subtle)] hover:bg-white/5'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">
                    {r.emoji} {r.name}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-mono-num text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {r.active_count}
                  </span>
                </div>
                {r.description && (
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">{r.description}</p>
                )}
              </button>
            ))}
          </div>

          {/* Currently Studying Feed */}
          <div className="lg:col-span-8 glass-card rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  Сейчас учатся ({studying.length})
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Запустите таймер на вкладке «Таймер», чтобы появиться здесь в реальном времени
                </p>
              </div>
            </div>

            {studying.length === 0 ? (
              <div className="py-12 text-center text-sm text-[var(--text-muted)]">
                В этой комнате пока никого нет — станьте первым!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {studying.map((p) => {
                  const elapsed = Math.max(0, Math.floor((tickNow - new Date(p.started_at).getTime()) / 1000));
                  const isMe = p.user_id === user.id;
                  return (
                    <div
                      key={p.user_id}
                      className="p-4 rounded-2xl bg-black/20 border border-[var(--border-subtle)] flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 relative"
                            style={{ backgroundColor: `${p.avatar_color}25`, border: `1px solid ${p.avatar_color}50` }}
                          >
                            {p.avatar_emoji}
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0f1524] absolute -bottom-0.5 -right-0.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">
                              {p.display_name} {isMe && <span className="text-xs text-sky-400">(Вы)</span>}
                            </div>
                            <div className="text-xs text-[var(--text-muted)] truncate">
                              @{p.username} {p.room_name ? `• ${p.room_emoji} ${p.room_name}` : ''}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-num text-sm font-semibold text-emerald-400 shrink-0">
                          {formatTimerClock(elapsed)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium"
                          style={{
                            backgroundColor: `${p.subject_color}18`,
                            color: p.subject_color,
                          }}
                        >
                          {p.subject_emoji} {p.subject_name}
                        </span>

                        {!isMe && (
                          <button
                            type="button"
                            onClick={() => handleNudge(p.user_id, p.display_name)}
                            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-sky-500/20 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-sky-300 transition cursor-pointer flex items-center gap-1"
                          >
                            <Sparkles className="w-3 h-3" /> Подбодрить
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= LEADERBOARD ================= */}
      {subTab === 'leaderboard' && (
        <div className="glass-card rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold">Рейтинг среди друзей</h2>
              <p className="text-xs text-[var(--text-muted)]">Соревнуйтесь по времени чистого фокуса</p>
            </div>
            <div className="inline-flex p-1 rounded-xl bg-black/25 border border-[var(--border-subtle)] text-xs">
              {([
                { id: 'today', label: 'Сегодня' },
                { id: 'week', label: 'Неделя' },
                { id: 'all', label: 'Всё время' },
              ] as const).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setLbPeriod(p.id)}
                  className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                    lbPeriod === p.id ? 'bg-sky-500/20 text-sky-300' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {lbEntries.map((entry, idx) => {
              const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
              return (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border transition ${
                    entry.isMe
                      ? 'bg-sky-500/12 border-sky-400/40'
                      : 'bg-black/20 border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 text-center font-mono-num font-bold text-sm shrink-0">{medal}</div>
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 relative"
                      style={{ backgroundColor: `${entry.avatar_color}25` }}
                    >
                      {entry.avatar_emoji}
                      {entry.isLive && (
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0f1524] absolute -bottom-0.5 -right-0.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {entry.display_name} {entry.isMe && <span className="text-xs text-sky-400">(Вы)</span>}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] truncate">
                        @{entry.username} {entry.topSubject ? `• ${entry.topSubject}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="hidden sm:flex items-center gap-1 text-xs text-amber-400 font-mono-num">
                      <Flame className="w-3.5 h-3.5" />
                      {entry.currentStreak}д
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold font-mono-num text-sky-300">
                        {formatDuration(entry.scoreSeconds)}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] font-mono-num">
                        {formatHoursDecimal(entry.scoreSeconds)} ч
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= FRIENDS ================= */}
      {subTab === 'friends' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Search & Requests */}
          <div className="lg:col-span-5 space-y-5">
            <div className="glass-card rounded-3xl p-5">
              <h2 className="text-sm font-semibold mb-3">Найти друзей</h2>
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Поиск по @username или имени…"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-black/25 border border-[var(--border-subtle)] focus:border-sky-400/50 focus:outline-none text-sm"
                />
              </div>

              {searchResults.length > 0 && (
                <div className="mt-3 space-y-2">
                  {searchResults.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/20 border border-[var(--border-subtle)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-sm"
                          style={{ backgroundColor: `${u.avatar_color}25` }}
                        >
                          {u.avatar_emoji}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{u.display_name}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">@{u.username}</div>
                        </div>
                      </div>
                      {u.relation === 'none' ? (
                        <button
                          type="button"
                          onClick={() => handleSendFriendRequest(u.id)}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Добавить
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {u.relation === 'friend' ? 'В друзьях' : u.relation === 'outgoing' ? 'Отправлено' : 'Входящий'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {incoming.length > 0 && (
              <div className="glass-card-glow rounded-3xl p-5">
                <h2 className="text-sm font-semibold mb-3">Входящие запросы ({incoming.length})</h2>
                <div className="space-y-2.5">
                  {incoming.map((req) => (
                    <div
                      key={req.request_id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-black/20 border border-[var(--border-subtle)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-base"
                          style={{ backgroundColor: `${req.avatar_color}25` }}
                        >
                          {req.avatar_emoji}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{req.display_name}</div>
                          <div className="text-xs text-[var(--text-muted)]">@{req.username}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRespondRequest(req.request_id, 'accept')}
                          className="p-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 cursor-pointer"
                          title="Принять"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondRequest(req.request_id, 'decline')}
                          className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                          title="Отклонить"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Friends List */}
          <div className="lg:col-span-7 glass-card rounded-3xl p-6">
            <h2 className="text-sm font-semibold mb-4">Мои друзья ({friends.length})</h2>
            {friends.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                Пока нет друзей. Найдите по @username слева!
              </div>
            ) : (
              <div className="space-y-2.5">
                {friends.map((f) => (
                  <div
                    key={f.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-black/20 border border-[var(--border-subtle)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-lg relative shrink-0"
                        style={{ backgroundColor: `${f.avatar_color}25` }}
                      >
                        {f.avatar_emoji}
                        {f.live && (
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0f1524] absolute -bottom-0.5 -right-0.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{f.display_name}</div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {f.live
                            ? `🟢 Учит: ${f.live.subject_emoji} ${f.live.subject_name}`
                            : `За неделю: ${formatDuration(f.weekSeconds)} • 🔥 ${f.currentStreak} дн.`}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleNudge(f.id, f.display_name)}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-sky-500/20 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-sky-300 transition cursor-pointer"
                    >
                      👋 Подбодрить
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= GROUPS ================= */}
      {subTab === 'groups' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <form onSubmit={handleJoinGroup} className="flex items-center gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Код группы (напр. ECLIPS26)"
                className="px-3.5 py-2 rounded-xl bg-black/25 border border-[var(--border-subtle)] focus:border-sky-400/50 focus:outline-none text-sm font-mono-num uppercase w-56"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-[var(--border-subtle)] text-sm font-medium cursor-pointer"
              >
                Вступить
              </button>
            </form>

            <button
              type="button"
              onClick={() => setShowNewGroup(true)}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Создать группу
            </button>
          </div>

          {groups.length === 0 ? (
            <div className="glass-card rounded-3xl p-10 text-center text-sm text-[var(--text-muted)]">
              У вас пока нет учебных групп. Создайте свою или вступите по коду!
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {groups.map((g) => {
                const goalSec = g.weekly_goal_hours * 3600;
                const pct = Math.min(100, Math.round((g.groupWeekSeconds / Math.max(1, goalSec)) * 100));
                return (
                  <div key={g.id} className="glass-card rounded-3xl p-6 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-2xl">
                          {g.emoji}
                        </div>
                        <div>
                          <h3 className="text-base font-semibold">{g.name}</h3>
                          <p className="text-xs text-[var(--text-muted)]">{g.description || `${g.members.length} участников`}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(g.invite_code);
                            onNotify(`Код ${g.invite_code} скопирован`);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-black/25 border border-[var(--border-subtle)] text-xs font-mono-num text-sky-300 flex items-center gap-1 hover:bg-white/10 cursor-pointer"
                          title="Скопировать код приглашения"
                        >
                          {g.invite_code} <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLeaveGroup(g.id)}
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                          title="Покинуть группу"
                        >
                          <LogOut className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Weekly group goal progress */}
                    <div>
                      <div className="flex justify-between text-xs mb-1.5">
                        <span className="text-[var(--text-secondary)]">Общая цель недели ({g.weekly_goal_hours} ч)</span>
                        <span className="font-mono-num text-sky-300 font-medium">
                          {formatHoursDecimal(g.groupWeekSeconds)} ч ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Members */}
                    <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                      {g.members.map((m, idx) => (
                        <div key={m.id} className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="w-5 font-mono-num text-[var(--text-muted)]">#{idx + 1}</span>
                            <span>{m.avatar_emoji}</span>
                            <span className="font-medium">{m.display_name}</span>
                          </div>
                          <div className="flex items-center gap-3 font-mono-num">
                            <span className="text-amber-400">🔥 {m.currentStreak}д</span>
                            <span className="text-sky-300 font-semibold">{formatDuration(m.weekSeconds)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* New Room Modal */}
      {showNewRoom && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm glass-card-glow rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Новая комната Live Study</h3>
              <button type="button" onClick={() => setShowNewRoom(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRoom} className="space-y-3.5">
              <input
                type="text"
                required
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Название комнаты"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-[var(--border-subtle)] text-sm"
              />
              <input
                type="text"
                value={roomDesc}
                onChange={(e) => setRoomDesc(e.target.value)}
                placeholder="Описание (например: 50/10 тихий фокус)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-[var(--border-subtle)] text-sm"
              />
              <div className="flex gap-2">
                {['🎧', '🏛️', '💻', '🎯', '🌙', '☕'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setRoomEmoji(em)}
                    className={`w-9 h-9 rounded-xl cursor-pointer ${roomEmoji === em ? 'bg-sky-500/25 ring-1 ring-sky-400' : 'bg-black/20'}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold text-sm cursor-pointer">
                Создать
              </button>
            </form>
          </div>
        </div>
      )}

      {/* New Group Modal */}
      {showNewGroup && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm glass-card-glow rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Новая учебная группа</h3>
              <button type="button" onClick={() => setShowNewGroup(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="space-y-3.5">
              <input
                type="text"
                required
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Название группы"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-[var(--border-subtle)] text-sm"
              />
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Цель часов в неделю: <span className="font-mono-num text-sky-300">{groupGoal} ч</span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={groupGoal}
                  onChange={(e) => setGroupGoal(Number(e.target.value))}
                  className="w-full accent-sky-400"
                />
              </div>
              <div className="flex gap-2">
                {['🚀', '🌒', '🔥', '📚', '💻', '🏆'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setGroupEmoji(em)}
                    className={`w-9 h-9 rounded-xl cursor-pointer ${groupEmoji === em ? 'bg-sky-500/25 ring-1 ring-sky-400' : 'bg-black/20'}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold text-sm cursor-pointer">
                Создать группу
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
