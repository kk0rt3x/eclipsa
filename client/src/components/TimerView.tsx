import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  Plus,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  archiveSubject,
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
  onRunningChange: (running: boolean) => void;
  onRefreshData: () => void;
  onNotify: (msg: string) => void;
}

type TimerMode = 'stopwatch' | 'pomodoro';
type PomoPhase = 'focus' | 'break';

const TIMER_STORAGE_KEY = 'eclipsa_active_timer_v1';

interface PersistedTimerState {
  mode: TimerMode;
  focusMins: number;
  breakMins: number;
  phase: PomoPhase;
  selectedSubjectId: string;
  isRunning: boolean;
  accumulatedSec: number;
  segmentStartedAtMs: number | null;
  sessionStartedAt: string | null;
}

function loadPersistedTimer(): PersistedTimerState | null {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedTimerState;
  } catch {
    return null;
  }
}

function savePersistedTimer(state: PersistedTimerState | null) {
  try {
    if (!state) localStorage.removeItem(TIMER_STORAGE_KEY);
    else localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export const TimerView: React.FC<Props> = ({
  user,
  subjects,
  stats,
  rooms,
  onRunningChange,
  onRefreshData,
  onNotify,
}) => {
  const initial = useRef<PersistedTimerState | null>(loadPersistedTimer()).current;

  const [mode, setMode] = useState<TimerMode>(initial?.mode || 'stopwatch');
  const [focusMins, setFocusMins] = useState(initial?.focusMins || 25);
  const [breakMins, setBreakMins] = useState(initial?.breakMins || 5);
  const [phase, setPhase] = useState<PomoPhase>(initial?.phase || 'focus');
  const [breakPending, setBreakPending] = useState(false);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(initial?.selectedSubjectId || '');
  const [isRunning, setIsRunning] = useState<boolean>(initial?.isRunning || false);
  const [accumulatedSec, setAccumulatedSec] = useState<number>(initial?.accumulatedSec || 0);
  const [segmentStartedAtMs, setSegmentStartedAtMs] = useState<number | null>(
    initial?.segmentStartedAtMs ?? null
  );
  const [sessionStartedAt, setSessionStartedAt] = useState<string | null>(
    initial?.sessionStartedAt ?? null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [saving, setSaving] = useState(false);

  // Live Study room
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');

  // Bottom sheets
  const [showSoundSheet, setShowSoundSheet] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [showAddSubject, setShowAddSubject] = useState(false);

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

  const targetSeconds = phase === 'focus' ? focusMins * 60 : breakMins * 60;
  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || null;

  // Wall-clock elapsed seconds — accurate even when PWA is minimized or phone screen is locked!
  const currentSegmentSec =
    isRunning && segmentStartedAtMs !== null
      ? Math.max(0, Math.floor((nowMs - segmentStartedAtMs) / 1000))
      : 0;
  const rawElapsedSec = accumulatedSec + currentSegmentSec;
  const elapsedSec = mode === 'pomodoro' ? Math.min(targetSeconds, rawElapsedSec) : rawElapsedSec;

  // Persist timer state so even if OS suspends/restarts the PWA, timer survives!
  useEffect(() => {
    if (!isRunning && accumulatedSec === 0) {
      savePersistedTimer(null);
    } else {
      savePersistedTimer({
        mode,
        focusMins,
        breakMins,
        phase,
        selectedSubjectId,
        isRunning,
        accumulatedSec,
        segmentStartedAtMs,
        sessionStartedAt,
      });
    }
  }, [mode, focusMins, breakMins, phase, selectedSubjectId, isRunning, accumulatedSec, segmentStartedAtMs, sessionStartedAt]);

  useEffect(() => {
    onRunningChange(isRunning);
  }, [isRunning, onRunningChange]);

  useEffect(() => {
    if (rooms.length > 0 && !rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

  const completingRef = useRef(false);
  const stateRef = useRef({
    isRunning,
    mode,
    phase,
    elapsedSec,
    rawElapsedSec,
    targetSeconds,
    activeSubject,
    sessionStartedAt,
    accumulatedSec,
    segmentStartedAtMs,
  });
  stateRef.current = {
    isRunning,
    mode,
    phase,
    elapsedSec,
    rawElapsedSec,
    targetSeconds,
    activeSubject,
    sessionStartedAt,
    accumulatedSec,
    segmentStartedAtMs,
  };

  // Wall-clock sync on interval AND immediately when PWA returns from background (visibilitychange / focus / pageshow)
  useEffect(() => {
    if (!isRunning) return;

    const syncClock = () => {
      const t = Date.now();
      setNowMs(t);
      const st = stateRef.current;
      if (st.mode === 'pomodoro' && st.segmentStartedAtMs !== null && !completingRef.current) {
        const computed = st.accumulatedSec + Math.max(0, Math.floor((t - st.segmentStartedAtMs) / 1000));
        if (computed >= st.targetSeconds) {
          completingRef.current = true;
          handlePomodoroPhaseComplete(st.targetSeconds).finally(() => {
            completingRef.current = false;
          });
        }
      }
    };

    syncClock();
    const id = window.setInterval(syncClock, 500);
    window.addEventListener('visibilitychange', syncClock);
    window.addEventListener('focus', syncClock);
    window.addEventListener('pageshow', syncClock);

    return () => {
      window.clearInterval(id);
      window.removeEventListener('visibilitychange', syncClock);
      window.removeEventListener('focus', syncClock);
      window.removeEventListener('pageshow', syncClock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning]);

  // Keep screen awake while timer is open in foreground (Wake Lock API, like wakelock_plus in APK)
  useEffect(() => {
    if (!isRunning || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    const requestLock = async () => {
      try {
        lock = await (navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock.request('screen');
      } catch {
        // ignore if unsupported or hidden
      }
    };
    requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      lock?.release().catch(() => {});
    };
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
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || showAddSubject || showSettingsSheet || showSoundSheet) return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggleRun();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAddSubject, showSettingsSheet, showSoundSheet]);

  // Tab title
  useEffect(() => {
    if (isRunning) {
      const display = mode === 'pomodoro' ? Math.max(0, targetSeconds - elapsedSec) : elapsedSec;
      document.title = `${formatTimerClock(display)} • ${activeSubject?.name || 'Eclipsa'}`;
    } else {
      document.title = 'Eclipsa';
    }
    return () => {
      document.title = 'Eclipsa';
    };
  }, [isRunning, elapsedSec, mode, targetSeconds, activeSubject?.name]);

  const toggleRun = () => {
    setBreakPending(false);
    const t = Date.now();
    setNowMs(t);

    if (stateRef.current.isRunning) {
      // Pause: freeze accumulated seconds up to this exact millisecond
      const seg =
        stateRef.current.segmentStartedAtMs !== null
          ? Math.max(0, Math.floor((t - stateRef.current.segmentStartedAtMs) / 1000))
          : 0;
      setAccumulatedSec(stateRef.current.accumulatedSec + seg);
      setSegmentStartedAtMs(null);
      setIsRunning(false);
    } else {
      // Start / Resume
      if (!stateRef.current.sessionStartedAt) {
        setSessionStartedAt(new Date(t).toISOString());
      }
      setSegmentStartedAtMs(t);
      setIsRunning(true);
    }
  };

  const resetLocal = () => {
    setIsRunning(false);
    setAccumulatedSec(0);
    setSegmentStartedAtMs(null);
    setSessionStartedAt(null);
    setBreakPending(false);
    savePersistedTimer(null);
    stopLiveSession().catch(() => {});
  };

  const saveAndStop = async (durationSec: number) => {
    if (durationSec < 5) {
      resetLocal();
      return;
    }
    setSaving(true);
    try {
      const sub = stateRef.current.activeSubject;
      const endIso = new Date().toISOString();
      const startIso =
        stateRef.current.sessionStartedAt || new Date(Date.now() - durationSec * 1000).toISOString();
      await saveStudySession(user.id, {
        subjectId: sub?.id || null,
        subjectName: sub?.name || 'Без предмета',
        subjectEmoji: sub?.emoji || '📚',
        subjectColor: sub?.color || '#0EA5EA',
        mode: stateRef.current.mode,
        startedAt: startIso,
        endedAt: endIso,
        durationSeconds: durationSec,
        note: '',
      });
      playCompletionChime();
      onNotify(`Сохранено: ${formatDuration(durationSec)}`);
      resetLocal();
      onRefreshData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const handlePomodoroPhaseComplete = async (durationSec: number) => {
    setIsRunning(false);
    setSegmentStartedAtMs(null);
    playCompletionChime();
    if (stateRef.current.phase === 'focus') {
      await saveAndStop(durationSec);
      setBreakPending(true);
      onNotify('Учёба окончена! Можно начать перерыв');
    } else {
      setPhase('focus');
      resetLocal();
      onNotify('Перерыв окончен!');
    }
  };

  // Tap Play/Stop directly on a Subject Card
  const handleSubjectCardToggle = async (sub: Subject) => {
    if (isRunning && selectedSubjectId === sub.id) {
      await saveAndStop(elapsedSec);
      return;
    }
    if (isRunning && elapsedSec >= 5) {
      await saveAndStop(elapsedSec);
    } else {
      resetLocal();
    }
    const t = Date.now();
    setNowMs(t);
    setSelectedSubjectId(sub.id);
    setPhase('focus');
    setAccumulatedSec(0);
    setSegmentStartedAtMs(t);
    setSessionStartedAt(new Date(t).toISOString());
    setIsRunning(true);
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubName.trim()) return;
    try {
      const sub = await createSubject(user.id, {
        name: newSubName.trim(),
        emoji: newSubEmoji,
        color: newSubColor,
      });
      setNewSubName('');
      setShowAddSubject(false);
      onRefreshData();
      onNotify(`Предмет «${sub.name}» добавлен`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleDeleteSubject = async (sub: Subject) => {
    try {
      await archiveSubject(sub.id);
      if (selectedSubjectId === sub.id) setSelectedSubjectId('');
      onRefreshData();
      onNotify(`Предмет «${sub.name}» удалён`);
    } catch {
      // ignore
    }
  };

  const handleVolumeChange = (id: AmbientId, val: number) => {
    setVolumes((prev) => ({ ...prev, [id]: val }));
    ambientEngine.setVolume(id, val);
  };

  const anyAmbientOn = Object.values(volumes).some((v) => v > 0);
  const displaySeconds = mode === 'pomodoro' ? Math.max(0, targetSeconds - elapsedSec) : elapsedSec;
  const progress =
    mode === 'pomodoro'
      ? Math.min(1, elapsedSec / Math.max(1, targetSeconds))
      : isRunning
      ? (elapsedSec % 3600) / 3600
      : 0;
  const ringColor = phase === 'break' ? '#10B981' : activeSubject?.color || '#0EA5EA';
  const todaySec = stats?.todaySeconds || 0;

  return (
    <div className="max-w-xl mx-auto space-y-5">
      {/* Top Bar: Brand + StreakBadge + Sound + Timer Settings */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img src="./assets/logo.png" alt="Eclipsa" className="w-8 h-8 rounded-xl" />
          <h1 className="text-xl font-bold tracking-tight">Eclipsa</h1>
        </div>

        <div className="flex items-center gap-2">
          <div
            title="Текущий стрик"
            className="tahoe-card px-3 py-1.5 rounded-full flex items-center gap-1.5 text-xs font-mono-num font-semibold text-amber-400"
          >
            <EmojiIcon emoji="🔥" size={15} />
            <span>{stats?.currentStreak || 0}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowSoundSheet(true)}
            title="Фоновые звуки"
            className={`w-9 h-9 rounded-full tahoe-card flex items-center justify-center transition cursor-pointer ${
              anyAmbientOn ? 'text-[#38BDF8] border-[#0EA5EA]/40' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {anyAmbientOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setShowSettingsSheet(true)}
            title="Настройки таймера"
            className="w-9 h-9 rounded-full tahoe-card flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* _buildGeneralTimer Card with _PomodoroRectRingPainter */}
      <div className="relative w-full rounded-[32px] p-[2.5px]">
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 460 270"
          preserveAspectRatio="none"
        >
          <rect
            x="2"
            y="2"
            width="456"
            height="266"
            rx="30"
            ry="30"
            fill="none"
            stroke="rgba(148, 163, 184, 0.12)"
            strokeWidth="2.5"
          />
          {progress > 0 && (
            <rect
              x="2"
              y="2"
              width="456"
              height="266"
              rx="30"
              ry="30"
              fill="none"
              stroke={ringColor}
              strokeWidth="3"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100"
              strokeDashoffset={100 - progress * 100}
              style={{
                transition: 'stroke-dashoffset 0.5s ease, stroke 0.3s ease',
                filter: `drop-shadow(0 0 8px ${ringColor}88)`,
              }}
            />
          )}
        </svg>

        <div className="tahoe-card rounded-[30px] p-6 flex flex-col items-center text-center">
          <div className="mb-4">
            <TahoeSegmentedControl
              value={mode}
              onChange={(v) => {
                setMode(v);
                setPhase('focus');
                resetLocal();
              }}
              options={[
                { id: 'stopwatch', label: 'Секундомер' },
                { id: 'pomodoro', label: 'Помодоро' },
              ]}
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-1">
            {activeSubject ? (
              <>
                <EmojiIcon emoji={activeSubject.emoji} size={15} />
                <span style={{ color: activeSubject.color }}>{activeSubject.name}</span>
              </>
            ) : (
              <span>{phase === 'break' ? 'Перерыв' : 'Без предмета'}</span>
            )}
          </div>

          <div className="text-[58px] sm:text-[66px] leading-none font-bold font-mono-num tracking-tight my-1.5">
            {formatTimerClock(displaySeconds)}
          </div>

          <div className="text-[11px] text-[var(--text-muted)] font-mono-num mb-5">
            Сегодня: {formatDuration(todaySec)}
          </div>

          {breakPending ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const t = Date.now();
                  setNowMs(t);
                  setBreakPending(false);
                  setPhase('break');
                  setAccumulatedSec(0);
                  setSegmentStartedAtMs(t);
                  setIsRunning(true);
                }}
                className="px-6 py-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white font-semibold text-sm cursor-pointer"
              >
                Начать перерыв ({breakMins}м)
              </button>
              <button
                type="button"
                onClick={() => {
                  setBreakPending(false);
                  setPhase('focus');
                  resetLocal();
                }}
                className="px-4 py-2.5 rounded-full tahoe-card text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Пропустить
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleRun}
                className="h-12 px-9 rounded-full bg-[#0EA5EA] hover:bg-[#38BDF8] text-white font-semibold text-sm flex items-center gap-2 shadow-[0_10px_28px_-8px_rgba(14,165,234,0.65)] transition cursor-pointer active:scale-[0.98]"
              >
                {isRunning ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                {isRunning ? 'Пауза' : elapsedSec > 0 ? 'Продолжить' : 'Начать'}
              </button>

              {(isRunning || elapsedSec > 0) && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveAndStop(elapsedSec)}
                  title="Остановить и сохранить"
                  className="h-12 px-4 rounded-full bg-rose-500/18 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 font-medium text-sm flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Стоп</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Subjects List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Предметы
          </h2>
          <button
            type="button"
            onClick={() => setShowAddSubject(true)}
            className="text-xs font-medium text-[#38BDF8] hover:text-sky-300 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Добавить предмет
          </button>
        </div>

        {subjects.length === 0 ? (
          <div className="tahoe-card rounded-[24px] p-8 text-center">
            <EmojiIcon emoji="📚" size={34} className="mx-auto mb-2" />
            <div className="text-sm font-medium">Нет предметов</div>
            <p className="text-xs text-[var(--text-muted)] mt-1">Добавьте предмет и начните учиться</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {subjects.map((sub) => {
              const isThisRunning = isRunning && selectedSubjectId === sub.id;
              const isSelected = selectedSubjectId === sub.id;
              return (
                <div
                  key={sub.id}
                  onClick={() => !isRunning && setSelectedSubjectId(sub.id)}
                  className={`group tahoe-card rounded-[24px] px-4 py-3.5 flex items-center justify-between gap-3 transition cursor-pointer ${
                    isThisRunning
                      ? 'border-[#0EA5EA]/55 shadow-[0_0_24px_-10px_rgba(14,165,234,0.45)]'
                      : isSelected
                      ? 'border-white/20'
                      : 'hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${sub.color}1F`,
                        border: `1px solid ${sub.color}38`,
                      }}
                    >
                      <EmojiIcon emoji={sub.emoji} size={24} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{sub.name}</div>
                      <div className="text-xs font-mono-num text-[var(--text-muted)]">
                        {isThisRunning
                          ? formatTimerClock(elapsedSec)
                          : formatDuration(sub.total_seconds)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isThisRunning && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSubject(sub);
                        }}
                        title="Удалить предмет"
                        className="opacity-0 group-hover:opacity-100 p-2 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSubjectCardToggle(sub);
                      }}
                      title={isThisRunning ? 'Остановить' : 'Начать'}
                      className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
                        isThisRunning
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                          : 'bg-white/[0.06] hover:bg-[#0EA5EA] text-[var(--text-primary)] hover:text-white'
                      }`}
                    >
                      {isThisRunning ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ====== Ambient Sounds Sheet ====== */}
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

      {/* ====== _PomodoroDurationSliders & Live Study Settings Sheet ====== */}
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
                  onChange={(e) => { setFocusMins(Number(e.target.value)); resetLocal(); }}
                  className="w-full accent-[#0EA5EA]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Перерыв</span>
                  <span className="font-mono-num font-semibold text-emerald-400">{breakMins} мин</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={30}
                  step={1}
                  value={breakMins}
                  onChange={(e) => { setBreakMins(Number(e.target.value)); resetLocal(); }}
                  className="w-full accent-emerald-400"
                />
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Показывать в «Учёба онлайн»</span>
                  <button
                    type="button"
                    onClick={() => setLiveEnabled((v) => !v)}
                    className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer ${
                      liveEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-[var(--text-muted)]'
                    }`}
                  >
                    {liveEnabled ? 'Вкл' : 'Выкл'}
                  </button>
                </div>

                {liveEnabled && rooms.length > 0 && (
                  <select
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-black/25 border border-[var(--border-subtle)] text-xs"
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id} className="bg-slate-900">
                        {r.emoji} {r.name} ({r.active_count})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====== AddSubjectSheet ====== */}
      {showAddSubject && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md tahoe-card-glow rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Новый предмет</h3>
              <button type="button" onClick={() => setShowAddSubject(false)} className="cursor-pointer p-1">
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
              <div className="grid grid-cols-8 gap-1.5">
                {ECLIPSA_SUBJECT_EMOJIS.slice(0, 24).map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setNewSubEmoji(em)}
                    className={`h-10 rounded-xl flex items-center justify-center cursor-pointer ${
                      newSubEmoji === em ? 'bg-[#0EA5EA]/25 ring-1 ring-[#0EA5EA]' : 'bg-black/20 hover:bg-white/10'
                    }`}
                  >
                    <EmojiIcon emoji={em} size={22} />
                  </button>
                ))}
              </div>
              <div className="flex gap-2.5">
                {ECLIPSA_SUBJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewSubColor(c)}
                    className={`w-7 h-7 rounded-full cursor-pointer ${
                      newSubColor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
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
