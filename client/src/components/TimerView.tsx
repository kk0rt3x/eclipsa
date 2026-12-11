import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Check,
  Plus,
  Volume2,
  VolumeX,
  Radio,
  Flame,
  Clock,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatDuration, formatTimerClock } from '../api';
import { AMBIENT_TRACKS, ambientEngine, playCompletionChime, type AmbientId } from '../ambient';
import type { LiveRoom, StatsSummary, Subject } from '../types';

interface Props {
  subjects: Subject[];
  stats: StatsSummary | null;
  rooms: LiveRoom[];
  onRefreshData: () => void;
  onNotify: (msg: string) => void;
}

type TimerMode = 'pomodoro' | 'stopwatch';
type PomoPhase = 'focus' | 'short' | 'long';

const POMO_PRESETS = [
  { label: '25 / 5', focus: 25, short: 5, long: 15 },
  { label: '50 / 10', focus: 50, short: 10, long: 20 },
  { label: '90 / 20', focus: 90, short: 20, long: 30 },
];

const SUBJECT_EMOJIS = ['💻', '📐', '📚', '🌍', '🎨', '🧬', '⚡', '🎯', '📝', '🧠', '🎵', '🏛️'];
const SUBJECT_COLORS = ['#38BDF8', '#818CF8', '#34D399', '#F472B6', '#FBBF24', '#FB7185', '#A78BFA', '#2DD4BF'];

export const TimerView: React.FC<Props> = ({
  subjects,
  stats,
  rooms,
  onRefreshData,
  onNotify,
}) => {
  const [mode, setMode] = useState<TimerMode>('pomodoro');
  const [presetIdx, setPresetIdx] = useState(0);
  const [phase, setPhase] = useState<PomoPhase>('focus');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sessionStartedAt, setSessionStartedAt] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [completedCycles, setCompletedCycles] = useState(0);

  // Live study broadcast
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('room_library');

  // Ambient mixer state
  const [volumes, setVolumes] = useState<Record<AmbientId, number>>({
    rain: 0,
    brown: 0,
    cafe: 0,
    fire: 0,
    binaural: 0,
  });

  // New subject modal
  const [showNewSubject, setShowNewSubject] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [newSubEmoji, setNewSubEmoji] = useState('📚');
  const [newSubColor, setNewSubColor] = useState('#38BDF8');

  const preset = POMO_PRESETS[presetIdx];
  const targetSeconds =
    phase === 'focus' ? preset.focus * 60 : phase === 'short' ? preset.short * 60 : preset.long * 60;

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || null;

  useEffect(() => {
    if (!selectedSubjectId && subjects.length > 0) {
      setSelectedSubjectId(subjects[0].id);
    }
  }, [subjects, selectedSubjectId]);

  useEffect(() => {
    if (rooms.length > 0 && !rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

  // Ref for latest values inside interval / keyboard handler
  const stateRef = useRef({
    isRunning,
    mode,
    phase,
    elapsedSec,
    targetSeconds,
    activeSubject,
    sessionStartedAt,
    note,
  });
  stateRef.current = {
    isRunning,
    mode,
    phase,
    elapsedSec,
    targetSeconds,
    activeSubject,
    sessionStartedAt,
    note,
  };

  // Timer tick
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (stateRef.current.mode === 'pomodoro' && next >= stateRef.current.targetSeconds) {
          window.clearInterval(id);
          handleAutoComplete(next);
          return stateRef.current.targetSeconds;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning]);

  // Live Study start / keepalive / stop
  useEffect(() => {
    if (!isRunning || !liveEnabled || (mode === 'pomodoro' && phase !== 'focus')) {
      api('/api/live/stop', { method: 'POST' }).catch(() => {});
      return;
    }
    const sub = activeSubject;
    api('/api/live/start', {
      method: 'POST',
      body: JSON.stringify({
        subjectName: sub?.name || 'Учёба',
        subjectEmoji: sub?.emoji || '📚',
        subjectColor: sub?.color || '#38BDF8',
        mode,
        roomId: selectedRoomId || null,
      }),
    }).catch(() => {});

    const ping = window.setInterval(() => {
      api('/api/live/keepalive', { method: 'POST' }).catch(() => {});
    }, 30000);

    return () => {
      window.clearInterval(ping);
    };
  }, [isRunning, liveEnabled, mode, phase, activeSubject?.id, selectedRoomId]);

  // Keyboard shortcuts (Space to toggle, R to reset when not typing in input)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || showNewSubject) return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggleRun();
      } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        e.preventDefault();
        resetTimer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNewSubject]);

  // Document title shows live timer when running
  useEffect(() => {
    if (isRunning) {
      const display = mode === 'pomodoro' ? Math.max(0, targetSeconds - elapsedSec) : elapsedSec;
      document.title = `${formatTimerClock(display)} • ${activeSubject?.name || 'Eclipsa'}`;
    } else {
      document.title = 'Eclipsa — Фокус и учёба';
    }
    return () => {
      document.title = 'Eclipsa — Фокус и учёба';
    };
  }, [isRunning, elapsedSec, mode, targetSeconds, activeSubject?.name]);

  const toggleRun = () => {
    setIsRunning((prev) => {
      if (!prev && !stateRef.current.sessionStartedAt) {
        setSessionStartedAt(new Date().toISOString());
      }
      return !prev;
    });
  };

  const resetTimer = () => {
    setIsRunning(false);
    setElapsedSec(0);
    setSessionStartedAt(null);
    api('/api/live/stop', { method: 'POST' }).catch(() => {});
  };

  const saveSession = async (durationSec: number) => {
    if (durationSec < 5) {
      onNotify('Сессия должна длиться минимум 5 секунд');
      return;
    }
    setSaving(true);
    try {
      const sub = stateRef.current.activeSubject;
      await api('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: sub?.id || null,
          subjectName: sub?.name || 'Учёба',
          subjectEmoji: sub?.emoji || '📚',
          subjectColor: sub?.color || '#38BDF8',
          mode: stateRef.current.mode,
          startedAt: stateRef.current.sessionStartedAt || new Date(Date.now() - durationSec * 1000).toISOString(),
          endedAt: new Date().toISOString(),
          durationSeconds: durationSec,
          note: stateRef.current.note,
        }),
      });
      playCompletionChime();
      onNotify(`Сессия сохранена: ${formatDuration(durationSec)} (${sub?.name || 'Учёба'})`);
      setNote('');
      resetTimer();
      onRefreshData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoComplete = async (durationSec: number) => {
    setIsRunning(false);
    playCompletionChime();
    if (stateRef.current.phase === 'focus') {
      await saveSession(durationSec);
      setCompletedCycles((c) => {
        const next = c + 1;
        setPhase(next % 4 === 0 ? 'long' : 'short');
        return next;
      });
    } else {
      onNotify('Перерыв завершён! Пора в фокус 🌒');
      setPhase('focus');
      setElapsedSec(0);
      setSessionStartedAt(null);
    }
  };

  const handleVolumeChange = (id: AmbientId, val: number) => {
    setVolumes((prev) => ({ ...prev, [id]: val }));
    ambientEngine.setVolume(id, val);
  };

  const toggleAmbientTrack = (id: AmbientId) => {
    const next = volumes[id] > 0 ? 0 : 0.55;
    handleVolumeChange(id, next);
  };

  const anyAmbientOn = Object.values(volumes).some((v) => v > 0);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubName.trim()) return;
    try {
      const res = await api<{ subject: Subject }>('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({
          name: newSubName.trim(),
          emoji: newSubEmoji,
          color: newSubColor,
        }),
      });
      setSelectedSubjectId(res.subject.id);
      setNewSubName('');
      setShowNewSubject(false);
      onRefreshData();
      onNotify(`Предмет «${res.subject.name}» добавлен`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleDeleteSubject = async (id: string, name: string) => {
    try {
      await api(`/api/subjects/${id}`, { method: 'DELETE' });
      if (selectedSubjectId === id) setSelectedSubjectId('');
      onRefreshData();
      onNotify(`Предмет «${name}» скрыт`);
    } catch {
      // ignore
    }
  };

  // Ring math
  const displaySeconds = mode === 'pomodoro' ? Math.max(0, targetSeconds - elapsedSec) : elapsedSec;
  const progress =
    mode === 'pomodoro'
      ? Math.min(1, elapsedSec / Math.max(1, targetSeconds))
      : (elapsedSec % 3600) / 3600;
  const radius = 126;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const ringColor = phase === 'focus' || mode === 'stopwatch' ? activeSubject?.color || '#38BDF8' : '#34D399';

  const todaySec = stats?.todaySeconds || 0;
  const goalSec = (stats?.dailyGoalMinutes || 120) * 60;
  const goalPct = Math.min(100, Math.round((todaySec / Math.max(1, goalSec)) * 100));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left / Center Main Timer Card */}
      <div className="lg:col-span-8 glass-card-glow rounded-3xl p-6 sm:p-8 flex flex-col items-center">
        {/* Top Mode Switcher */}
        <div className="w-full flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="inline-flex p-1 rounded-xl bg-black/25 border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => { setMode('pomodoro'); resetTimer(); }}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                mode === 'pomodoro'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Pomodoro
            </button>
            <button
              type="button"
              onClick={() => { setMode('stopwatch'); setPhase('focus'); resetTimer(); }}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                mode === 'stopwatch'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Секундомер
            </button>
          </div>

          {mode === 'pomodoro' && (
            <div className="flex items-center gap-1.5">
              {POMO_PRESETS.map((p, idx) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => { setPresetIdx(idx); resetTimer(); }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono-num transition cursor-pointer border ${
                    presetIdx === idx
                      ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Pomodoro Phase Pills */}
        {mode === 'pomodoro' && (
          <div className="flex items-center gap-2 mb-5">
            {([
              { id: 'focus', label: 'Фокус' },
              { id: 'short', label: 'Короткий перерыв' },
              { id: 'long', label: 'Длинный перерыв' },
            ] as const).map((ph) => (
              <button
                key={ph.id}
                type="button"
                onClick={() => { setPhase(ph.id); resetTimer(); }}
                className={`px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                  phase === ph.id
                    ? ph.id === 'focus'
                      ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40'
                      : 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {ph.label}
              </button>
            ))}
          </div>
        )}

        {/* Glowing Eclipse Timer Ring */}
        <div className="relative flex items-center justify-center my-2">
          <svg width="290" height="290" className="-rotate-90">
            <circle
              cx="145"
              cy="145"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.12)"
              strokeWidth="10"
            />
            <circle
              cx="145"
              cy="145"
              r={radius}
              fill="none"
              stroke={ringColor}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{
                transition: 'stroke-dashoffset 0.5s ease, stroke 0.3s ease',
                filter: `drop-shadow(0 0 12px ${ringColor}80)`,
              }}
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            {activeSubject && (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium mb-2 border"
                style={{
                  backgroundColor: `${activeSubject.color}18`,
                  borderColor: `${activeSubject.color}40`,
                  color: activeSubject.color,
                }}
              >
                <span>{activeSubject.emoji}</span>
                {activeSubject.name}
              </span>
            )}
            <div className="text-5xl sm:text-6xl font-semibold font-mono-num tracking-tight">
              {formatTimerClock(displaySeconds)}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-2 flex items-center gap-2">
              <span>{isRunning ? 'В фокусе…' : elapsedSec > 0 ? 'Пауза' : 'Готов к старту'}</span>
              {mode === 'pomodoro' && completedCycles > 0 && (
                <span>• Циклов: {completedCycles}</span>
              )}
            </div>
          </div>
        </div>

        {/* Primary Controls */}
        <div className="flex items-center gap-3 mt-6">
          <button
            type="button"
            onClick={resetTimer}
            title="Сброс (R)"
            className="w-12 h-12 rounded-2xl glass-card hover:bg-white/10 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={toggleRun}
            className="h-14 px-10 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-base flex items-center gap-2.5 shadow-xl shadow-sky-500/30 transition cursor-pointer active:scale-[0.98]"
          >
            {isRunning ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
            {isRunning ? 'Пауза' : elapsedSec > 0 ? 'Продолжить' : 'Старт'}
          </button>

          <button
            type="button"
            disabled={elapsedSec < 5 || saving || (mode === 'pomodoro' && phase !== 'focus')}
            onClick={() => saveSession(elapsedSec)}
            title="Завершить и сохранить сессию"
            className="h-12 px-4 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-300 font-medium text-sm flex items-center gap-1.5 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Check className="w-4 h-4" />
            <span className="hidden sm:inline">Сохранить</span>
          </button>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] mt-3">
          Горячие клавиши: <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono-num">Space</kbd> старт/пауза •{' '}
          <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono-num">R</kbd> сброс
        </p>

        {/* Session Note Input */}
        <div className="w-full max-w-md mt-5">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Над чем работаете? (заметка к сессии, необязательно)"
            className="w-full px-4 py-2.5 rounded-xl bg-black/20 border border-[var(--border-subtle)] focus:border-sky-400/50 focus:outline-none text-sm text-center"
          />
        </div>

        {/* Today's Progress Strip */}
        <div className="w-full mt-6 pt-5 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-black/20 border border-[var(--border-subtle)]">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Сегодня</div>
              <div className="text-sm font-semibold font-mono-num">{formatDuration(todaySec)}</div>
            </div>
          </div>

          <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-black/20 border border-[var(--border-subtle)]">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Flame className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Текущий стрик</div>
              <div className="text-sm font-semibold font-mono-num">{stats?.currentStreak || 0} дн.</div>
            </div>
          </div>

          <div className="px-3.5 py-2.5 rounded-2xl bg-black/20 border border-[var(--border-subtle)] flex flex-col justify-center">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="text-[var(--text-muted)]">Цель дня ({stats?.dailyGoalMinutes || 120}м)</span>
              <span className="font-mono-num text-sky-400 font-medium">{goalPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-500"
                style={{ width: `${goalPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Subjects + Ambient Sounds + Live Study Toggle */}
      <div className="lg:col-span-4 space-y-5">
        {/* Subject Picker Card */}
        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-semibold">Предмет</h2>
            <button
              type="button"
              onClick={() => setShowNewSubject(true)}
              className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Добавить
            </button>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {subjects.map((sub) => {
              const selected = activeSubject?.id === sub.id;
              return (
                <div
                  key={sub.id}
                  onClick={() => setSelectedSubjectId(sub.id)}
                  className={`group flex items-center justify-between px-3 py-2.5 rounded-xl border transition cursor-pointer ${
                    selected
                      ? 'bg-sky-500/12 border-sky-400/40'
                      : 'bg-black/15 border-[var(--border-subtle)] hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0"
                      style={{ backgroundColor: `${sub.color}20` }}
                    >
                      {sub.emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{sub.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                        {formatDuration(sub.total_seconds)} всего
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: sub.color }} />
                    {subjects.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleDeleteSubject(sub.id, sub.name); }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
                        title="Скрыть предмет"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Ambient Sound Mixer */}
        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              {anyAmbientOn ? <Volume2 className="w-4 h-4 text-sky-400" /> : <VolumeX className="w-4 h-4 text-[var(--text-muted)]" />}
              Фоновые звуки
            </h2>
            {anyAmbientOn && (
              <button
                type="button"
                onClick={() => {
                  ambientEngine.stopAll();
                  setVolumes({ rain: 0, brown: 0, cafe: 0, fire: 0, binaural: 0 });
                }}
                className="text-xs text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
              >
                Выключить всё
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {AMBIENT_TRACKS.map((track) => {
              const vol = volumes[track.id];
              const active = vol > 0;
              return (
                <div
                  key={track.id}
                  className={`px-3 py-2 rounded-xl border transition ${
                    active
                      ? 'bg-sky-500/10 border-sky-400/30'
                      : 'bg-black/15 border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleAmbientTrack(track.id)}
                      className="flex items-center gap-2 text-xs font-medium cursor-pointer"
                    >
                      <span>{track.emoji}</span>
                      <span className={active ? 'text-sky-300' : 'text-[var(--text-secondary)]'}>
                        {track.name}
                      </span>
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vol}
                      onChange={(e) => handleVolumeChange(track.id, parseFloat(e.target.value))}
                      className="w-24 accent-sky-400 cursor-pointer"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Study Broadcast Card */}
        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Radio className={`w-4 h-4 ${isRunning && liveEnabled ? 'text-emerald-400 animate-pulse' : 'text-[var(--text-muted)]'}`} />
              Live Study
            </h2>
            <button
              type="button"
              onClick={() => setLiveEnabled((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                liveEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  : 'bg-white/5 text-[var(--text-muted)] border border-[var(--border-subtle)]'
              }`}
            >
              {liveEnabled ? 'Включено' : 'Скрыто'}
            </button>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mb-3">
            Когда таймер запущен, друзья видят ваш предмет и могут подбодрить.
          </p>
          {rooms.length > 0 && (
            <select
              value={selectedRoomId}
              onChange={(e) => setSelectedRoomId(e.target.value)}
              disabled={!liveEnabled}
              className="w-full px-3 py-2 rounded-xl bg-black/25 border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-sky-400/50 disabled:opacity-50"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id} className="bg-slate-900">
                  {r.emoji} {r.name} ({r.active_count} онлайн)
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* New Subject Modal */}
      {showNewSubject && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm glass-card-glow rounded-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Новый предмет</h3>
              <button
                type="button"
                onClick={() => setShowNewSubject(false)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubject} className="space-y-4">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Название</label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="Например: Физика"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-[var(--border-subtle)] focus:border-sky-400/60 focus:outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Иконка</label>
                <div className="flex flex-wrap gap-1.5">
                  {SUBJECT_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setNewSubEmoji(em)}
                      className={`w-9 h-9 rounded-xl text-base flex items-center justify-center transition cursor-pointer ${
                        newSubEmoji === em ? 'bg-sky-500/25 ring-1 ring-sky-400' : 'bg-black/20 hover:bg-white/10'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Цвет</label>
                <div className="flex flex-wrap gap-2">
                  {SUBJECT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewSubColor(c)}
                      className={`w-7 h-7 rounded-full transition cursor-pointer ${
                        newSubColor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold text-sm transition cursor-pointer"
              >
                Создать предмет
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
