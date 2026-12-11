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
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  createSubject,
  formatDuration,
  formatTimerClock,
  keepaliveLiveSession,
  saveStudySession,
  startLiveSession,
  stopLiveSession,
} from '../api';
import { AMBIENT_TRACKS, ambientEngine, playCompletionChime, type AmbientId } from '../ambient';
import {
  ECLIPSA_SUBJECT_COLORS,
  ECLIPSA_SUBJECT_EMOJIS,
  EmojiIcon,
  TahoeSegmentedControl,
} from './TahoePrimitives';
import type { LiveRoom, StatsSummary, Subject, User } from '../types';

interface Props {
  user: User;
  subjects: Subject[];
  stats: StatsSummary | null;
  rooms: LiveRoom[];
  selectedSubjectId: string;
  onSelectSubject: (id: string) => void;
  onRunningChange: (running: boolean) => void;
  onRefreshData: () => void;
  onNotify: (msg: string) => void;
}

type TimerMode = 'pomodoro' | 'stopwatch';
type PomoPhase = 'focus' | 'short' | 'long';

export const TimerView: React.FC<Props> = ({
  user,
  subjects,
  stats,
  rooms,
  selectedSubjectId,
  onSelectSubject,
  onRunningChange,
  onRefreshData,
  onNotify,
}) => {
  const [mode, setMode] = useState<TimerMode>('pomodoro');
  const [focusMins, setFocusMins] = useState(25);
  const [shortBreakMins, setShortBreakMins] = useState(5);
  const [longBreakMins, setLongBreakMins] = useState(15);
  const [phase, setPhase] = useState<PomoPhase>('focus');

  const [isRunning, setIsRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sessionStartedAt, setSessionStartedAt] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [completedCycles, setCompletedCycles] = useState(0);

  // Live Study broadcast
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');

  // Sheets (matching Eclipsa SpringBottomSheet)
  const [showSoundSheet, setShowSoundSheet] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [showNewSubject, setShowNewSubject] = useState(false);

  // Ambient mixer state
  const [volumes, setVolumes] = useState<Record<AmbientId, number>>({
    rain: 0,
    brown: 0,
    cafe: 0,
    fire: 0,
    binaural: 0,
  });

  // New subject form
  const [newSubName, setNewSubName] = useState('');
  const [newSubEmoji, setNewSubEmoji] = useState('💻');
  const [newSubColor, setNewSubColor] = useState('#0EA5EA');

  const targetSeconds =
    phase === 'focus'
      ? focusMins * 60
      : phase === 'short'
      ? shortBreakMins * 60
      : longBreakMins * 60;

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || null;

  useEffect(() => {
    onRunningChange(isRunning);
  }, [isRunning, onRunningChange]);

  useEffect(() => {
    if (!selectedSubjectId && subjects.length > 0) {
      onSelectSubject(subjects[0].id);
    }
  }, [subjects, selectedSubjectId, onSelectSubject]);

  useEffect(() => {
    if (rooms.length > 0 && !rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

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

  // Live Study presence sync
  useEffect(() => {
    if (!isRunning || !liveEnabled || (mode === 'pomodoro' && phase !== 'focus')) {
      stopLiveSession().catch(() => {});
      return;
    }
    const sub = activeSubject;
    startLiveSession(user.id, {
      subjectName: sub?.name || 'Учёба',
      subjectEmoji: sub?.emoji || '📚',
      subjectColor: sub?.color || '#0EA5EA',
      mode,
      roomId: selectedRoomId || null,
    }).catch(() => {});

    const ping = window.setInterval(() => {
      keepaliveLiveSession(user.id).catch(() => {});
    }, 30000);

    return () => window.clearInterval(ping);
  }, [isRunning, liveEnabled, mode, phase, activeSubject?.id, selectedRoomId, user.id]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || showNewSubject || showSettingsSheet || showSoundSheet) return;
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
  }, [showNewSubject, showSettingsSheet, showSoundSheet]);

  // Document title live clock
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
    stopLiveSession().catch(() => {});
  };

  const saveSession = async (durationSec: number) => {
    if (durationSec < 5) {
      onNotify('Сессия должна длиться минимум 5 секунд');
      return;
    }
    setSaving(true);
    try {
      const sub = stateRef.current.activeSubject;
      await saveStudySession(user.id, {
        subjectId: sub?.id || null,
        subjectName: sub?.name || 'Учёба',
        subjectEmoji: sub?.emoji || '📚',
        subjectColor: sub?.color || '#0EA5EA',
        mode: stateRef.current.mode,
        startedAt: stateRef.current.sessionStartedAt || new Date(Date.now() - durationSec * 1000).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: durationSec,
        note: stateRef.current.note,
      });
      playCompletionChime();
      onNotify(`Сессия сохранена: ${formatDuration(durationSec)}`);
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
      onNotify('Перерыв окончен! Пора в фокус 🌒');
      setPhase('focus');
      setElapsedSec(0);
      setSessionStartedAt(null);
    }
  };

  const handleVolumeChange = (id: AmbientId, val: number) => {
    setVolumes((prev) => ({ ...prev, [id]: val }));
    ambientEngine.setVolume(id, val);
  };

  const anyAmbientOn = Object.values(volumes).some((v) => v > 0);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubName.trim()) return;
    try {
      const sub = await createSubject(user.id, {
        name: newSubName.trim(),
        emoji: newSubEmoji,
        color: newSubColor,
      });
      onSelectSubject(sub.id);
      setNewSubName('');
      setShowNewSubject(false);
      onRefreshData();
      onNotify(`Предмет «${sub.name}» добавлен`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const displaySeconds = mode === 'pomodoro' ? Math.max(0, targetSeconds - elapsedSec) : elapsedSec;
  const progress =
    mode === 'pomodoro'
      ? Math.min(1, elapsedSec / Math.max(1, targetSeconds))
      : (elapsedSec % 3600) / 3600;

  const ringColor = phase === 'focus' || mode === 'stopwatch' ? activeSubject?.color || '#0EA5EA' : '#10B981';
  const todaySec = stats?.todaySeconds || 0;
  const goalSec = (stats?.dailyGoalMinutes || 120) * 60;
  const goalPct = Math.min(100, Math.round((todaySec / Math.max(1, goalSec)) * 100));

  // _PomodoroRectRingPainter geometry (rounded rectangle SVG pathLength=100)
  return (
    <div className="max-w-xl mx-auto flex flex-col items-center">
      {/* Top Dynamic Island Status Pill (_IslandPill) */}
      <div className="island-pill rounded-full px-3.5 py-2 flex items-center gap-3 mb-6">
        <div className="flex items-center gap-1.5 text-xs font-semibold font-mono-num text-amber-400">
          <EmojiIcon emoji="🔥" size={16} />
          <span>{stats?.currentStreak || 0}</span>
        </div>
        <div className="w-px h-3.5 bg-white/15" />
        <button
          type="button"
          onClick={() => setLiveEnabled((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-medium cursor-pointer"
          title="Трансляция в Live Study"
        >
          <Radio
            className={`w-3.5 h-3.5 ${
              liveEnabled
                ? isRunning
                  ? 'text-emerald-400 animate-pulse'
                  : 'text-[#0EA5EA]'
                : 'text-[var(--text-muted)]'
            }`}
          />
          <span className={liveEnabled ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>
            {liveEnabled ? 'Онлайн' : 'Скрыт'}
          </span>
        </button>
        <div className="w-px h-3.5 bg-white/15" />
        <button
          type="button"
          onClick={() => setShowSoundSheet(true)}
          className={`flex items-center gap-1 text-xs font-medium cursor-pointer ${
            anyAmbientOn ? 'text-[#38BDF8]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
          title="Фоновые звуки"
        >
          {anyAmbientOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span className="hidden xs:inline sm:inline">Звуки</span>
        </button>
        <div className="w-px h-3.5 bg-white/15" />
        <button
          type="button"
          onClick={() => setShowSettingsSheet(true)}
          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          title="Настройки таймера"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Mode Switcher (TahoeSegmentedControl) */}
      <div className="mb-5">
        <TahoeSegmentedControl
          value={mode}
          onChange={(v) => {
            setMode(v);
            setPhase('focus');
            resetTimer();
          }}
          options={[
            { id: 'pomodoro', label: 'Помодоро' },
            { id: 'stopwatch', label: 'Секундомер' },
          ]}
        />
      </div>

      {/* Main Squircle Timer Card with _PomodoroRectRingPainter */}
      <div className="relative w-full max-w-[440px] rounded-[38px] p-[3px] mb-5">
        {/* SVG Rounded-Rectangle Progress Border */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 440 310"
          preserveAspectRatio="none"
        >
          <rect
            x="2"
            y="2"
            width="436"
            height="306"
            rx="36"
            ry="36"
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="3"
          />
          <rect
            x="2"
            y="2"
            width="436"
            height="306"
            rx="36"
            ry="36"
            fill="none"
            stroke={ringColor}
            strokeWidth="3.5"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="100"
            strokeDashoffset={100 - progress * 100}
            style={{
              transition: 'stroke-dashoffset 0.5s ease, stroke 0.3s ease',
              filter: `drop-shadow(0 0 10px ${ringColor}99)`,
            }}
          />
        </svg>

        <div className="tahoe-card rounded-[35px] px-6 py-8 sm:py-9 flex flex-col items-center text-center">
          {/* Phase Pills for Pomodoro */}
          {mode === 'pomodoro' && (
            <div className="flex items-center gap-1.5 mb-4">
              {([
                { id: 'focus', label: 'Учёба' },
                { id: 'short', label: 'Короткий' },
                { id: 'long', label: 'Длинный' },
              ] as const).map((ph) => (
                <button
                  key={ph.id}
                  type="button"
                  onClick={() => {
                    setPhase(ph.id);
                    resetTimer();
                  }}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                    phase === ph.id
                      ? ph.id === 'focus'
                        ? 'bg-[#0EA5EA]/20 text-[#38BDF8]'
                        : 'bg-emerald-500/20 text-emerald-300'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  {ph.label}
                </button>
              ))}
            </div>
          )}

          {/* Active Subject Pill */}
          {activeSubject && (
            <div
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold mb-3 border"
              style={{
                backgroundColor: `${activeSubject.color}18`,
                borderColor: `${activeSubject.color}40`,
                color: activeSubject.color,
              }}
            >
              <EmojiIcon emoji={activeSubject.emoji} size={16} />
              <span>{activeSubject.name}</span>
            </div>
          )}

          {/* Big Tabular Clock */}
          <div className="text-[64px] sm:text-[74px] leading-none font-bold font-mono-num tracking-tight my-1">
            {formatTimerClock(displaySeconds)}
          </div>

          <div className="text-xs text-[var(--text-muted)] mt-2.5 flex items-center gap-2">
            <span>{isRunning ? 'В фокусе…' : elapsedSec > 0 ? 'На паузе' : 'Готов к учёбе'}</span>
            {mode === 'pomodoro' && completedCycles > 0 && <span>• Помодоро: {completedCycles}</span>}
          </div>

          {/* _TimeStatusRow */}
          <div className="w-full mt-6 pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-4 text-xs">
            <div className="text-left">
              <span className="text-[var(--text-muted)]">Сегодня: </span>
              <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                {formatDuration(todaySec)}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-1 max-w-[170px]">
              <div className="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0EA5EA] transition-all duration-500"
                  style={{ width: `${goalPct}%` }}
                />
              </div>
              <span className="font-mono-num text-[11px] text-[#38BDF8]">{goalPct}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* _TimerButtonRow */}
      <div className="flex items-center gap-3 mb-6">
        <button
          type="button"
          onClick={resetTimer}
          title="Сброс (R)"
          className="w-12 h-12 rounded-full tahoe-card hover:bg-white/10 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
        >
          <RotateCcw className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={toggleRun}
          className="h-14 px-11 rounded-full bg-[#0EA5EA] hover:bg-[#38BDF8] text-white font-semibold text-base flex items-center gap-2.5 shadow-[0_12px_32px_-8px_rgba(14,165,234,0.65)] transition cursor-pointer active:scale-[0.97]"
        >
          {isRunning ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
          {isRunning ? 'Пауза' : elapsedSec > 0 ? 'Продолжить' : 'Начать'}
        </button>

        <button
          type="button"
          disabled={elapsedSec < 5 || saving || (mode === 'pomodoro' && phase !== 'focus')}
          onClick={() => saveSession(elapsedSec)}
          title="Завершить и сохранить"
          className="w-12 h-12 rounded-full bg-emerald-500/18 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-300 flex items-center justify-center transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <Check className="w-5 h-5" />
        </button>
      </div>

      {/* _SubjectChipsRow */}
      <div className="w-full mb-4">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 px-1">
          {subjects.map((sub) => {
            const active = activeSubject?.id === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => onSelectSubject(sub.id)}
                className={`shrink-0 px-3.5 py-2 rounded-2xl text-xs font-medium flex items-center gap-2 border transition cursor-pointer ${
                  active
                    ? 'bg-[#0EA5EA]/18 border-[#0EA5EA]/45 text-[var(--text-primary)] shadow-sm'
                    : 'tahoe-card text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <EmojiIcon emoji={sub.emoji} size={16} />
                <span>{sub.name}</span>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sub.color }} />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowNewSubject(true)}
            className="shrink-0 px-3.5 py-2 rounded-2xl text-xs font-medium flex items-center gap-1.5 tahoe-card text-[#38BDF8] hover:bg-[#0EA5EA]/15 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Предмет</span>
          </button>
        </div>
      </div>

      {/* Session Note */}
      <input
        type="text"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Заметка к сессии (необязательно)…"
        className="w-full max-w-[440px] px-4 py-2.5 rounded-2xl tahoe-card focus:border-[#0EA5EA]/50 focus:outline-none text-xs text-center"
      />

      {/* ====== Ambient Sounds Bottom Sheet ====== */}
      {showSoundSheet && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md tahoe-card-glow rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Фоновые звуки</h3>
              <div className="flex items-center gap-3">
                {anyAmbientOn && (
                  <button
                    type="button"
                    onClick={() => {
                      ambientEngine.stopAll();
                      setVolumes({ rain: 0, brown: 0, cafe: 0, fire: 0, binaural: 0 });
                    }}
                    className="text-xs text-rose-400 cursor-pointer"
                  >
                    Выкл. всё
                  </button>
                )}
                <button type="button" onClick={() => setShowSoundSheet(false)} className="cursor-pointer p-1">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="space-y-3">
              {AMBIENT_TRACKS.map((track) => {
                const vol = volumes[track.id];
                return (
                  <div
                    key={track.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-black/20 border border-[var(--border-subtle)]"
                  >
                    <button
                      type="button"
                      onClick={() => handleVolumeChange(track.id, vol > 0 ? 0 : 0.55)}
                      className="flex items-center gap-2.5 text-sm font-medium cursor-pointer"
                    >
                      <span>{track.emoji}</span>
                      <span className={vol > 0 ? 'text-[#38BDF8]' : ''}>{track.name}</span>
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vol}
                      onChange={(e) => handleVolumeChange(track.id, parseFloat(e.target.value))}
                      className="w-32 accent-[#0EA5EA] cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ====== Pomodoro Duration Sliders & Live Room Sheet ====== */}
      {showSettingsSheet && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md tahoe-card-glow rounded-t-[32px] sm:rounded-[32px] p-6 pb-8 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Настройки таймера</h3>
              <button type="button" onClick={() => setShowSettingsSheet(false)} className="cursor-pointer p-1">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Длительность учёбы</span>
                  <span className="font-mono-num font-semibold text-[#38BDF8]">{focusMins} мин</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={120}
                  step={5}
                  value={focusMins}
                  onChange={(e) => { setFocusMins(Number(e.target.value)); resetTimer(); }}
                  className="w-full accent-[#0EA5EA]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Короткий перерыв</span>
                  <span className="font-mono-num font-semibold text-emerald-400">{shortBreakMins} мин</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={30}
                  step={1}
                  value={shortBreakMins}
                  onChange={(e) => { setShortBreakMins(Number(e.target.value)); resetTimer(); }}
                  className="w-full accent-emerald-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Длинный перерыв</span>
                  <span className="font-mono-num font-semibold text-emerald-400">{longBreakMins} мин</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={45}
                  step={5}
                  value={longBreakMins}
                  onChange={(e) => { setLongBreakMins(Number(e.target.value)); resetTimer(); }}
                  className="w-full accent-emerald-400"
                />
              </div>

              {rooms.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-subtle)]">
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                    Комната Live Study
                  </label>
                  <select
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-black/25 border border-[var(--border-subtle)] text-xs"
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id} className="bg-slate-900">
                        {r.emoji} {r.name} ({r.active_count} онлайн)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====== AddSubjectSheet ====== */}
      {showNewSubject && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md tahoe-card-glow rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Новый предмет</h3>
              <button type="button" onClick={() => setShowNewSubject(false)} className="cursor-pointer p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubject} className="space-y-4">
              <input
                type="text"
                autoFocus
                required
                value={newSubName}
                onChange={(e) => setNewSubName(e.target.value)}
                placeholder="Название предмета"
                className="w-full px-4 py-3 rounded-2xl bg-black/25 border border-[var(--border-subtle)] focus:border-[#0EA5EA]/60 focus:outline-none text-sm"
              />
              <div>
                <div className="text-xs text-[var(--text-secondary)] mb-2">Иконка</div>
                <div className="grid grid-cols-8 gap-1.5">
                  {ECLIPSA_SUBJECT_EMOJIS.slice(0, 16).map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setNewSubEmoji(em)}
                      className={`h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
                        newSubEmoji === em ? 'bg-[#0EA5EA]/25 ring-1 ring-[#0EA5EA]' : 'bg-black/20 hover:bg-white/10'
                      }`}
                    >
                      <EmojiIcon emoji={em} size={22} />
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-secondary)] mb-2">Цвет</div>
                <div className="flex gap-2.5">
                  {ECLIPSA_SUBJECT_COLORS.map((c) => (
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
                className="w-full py-3 rounded-2xl bg-[#0EA5EA] hover:bg-[#38BDF8] text-white font-semibold text-sm cursor-pointer"
              >
                Добавить предмет
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
