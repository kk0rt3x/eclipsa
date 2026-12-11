import React, { useEffect, useMemo, useState } from 'react';
import {
  Flame,
  Clock,
  Calendar,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  Trash2,
  BarChart3,
} from 'lucide-react';
import { deleteStudySession, fetchDayTimeline, formatDuration, formatHoursDecimal } from '../api';
import type { DayTimelineData, StatsSummary, User } from '../types';

interface Props {
  user: User;
  stats: StatsSummary | null;
  onRefreshData: () => void;
  onNotify: (msg: string) => void;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTimeHM(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export const StatsView: React.FC<Props> = ({ user, stats, onRefreshData, onNotify }) => {
  const [chartRange, setChartRange] = useState<'7d' | '30d'>('7d');
  const [selectedDate, setSelectedDate] = useState<string>(() => toDateKey(new Date()));
  const [dayData, setDayData] = useState<DayTimelineData | null>(null);
  const [loadingDay, setLoadingDay] = useState(false);

  const loadDay = async (date: string) => {
    setLoadingDay(true);
    try {
      const res = await fetchDayTimeline(user.id, date);
      setDayData(res);
    } catch {
      // ignore
    } finally {
      setLoadingDay(false);
    }
  };

  useEffect(() => {
    loadDay(selectedDate);
  }, [selectedDate, stats?.sessionsCount]);

  const shiftDay = (delta: number) => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    setSelectedDate(toDateKey(dt));
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await deleteStudySession(id);
      onNotify('Сессия удалена');
      onRefreshData();
      loadDay(selectedDate);
    } catch {
      onNotify('Не удалось удалить сессию');
    }
  };

  // Build 18-week heatmap grid (columns = weeks, rows = Mon..Sun)
  const heatmapWeeks = useMemo(() => {
    const map = stats?.heatmap || {};
    const today = new Date();
    const totalWeeks = 18;
    // Find Monday of (totalWeeks - 1) weeks ago
    const dayOfWeek = (today.getDay() + 6) % 7; // 0=Mon..6=Sun
    const endSunday = new Date(today);
    endSunday.setDate(today.getDate() + (6 - dayOfWeek));

    const startMonday = new Date(endSunday);
    startMonday.setDate(endSunday.getDate() - totalWeeks * 7 + 1);

    const weeks: { date: string; seconds: number; isFuture: boolean }[][] = [];
    const todayKey = toDateKey(today);

    const cursor = new Date(startMonday);
    for (let w = 0; w < totalWeeks; w++) {
      const col: { date: string; seconds: number; isFuture: boolean }[] = [];
      for (let r = 0; r < 7; r++) {
        const key = toDateKey(cursor);
        col.push({
          date: key,
          seconds: map[key] || 0,
          isFuture: key > todayKey,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      weeks.push(col);
    }
    return weeks;
  }, [stats?.heatmap]);

  const getHeatColor = (sec: number, isFuture: boolean) => {
    if (isFuture) return 'bg-transparent border border-dashed border-white/5';
    if (sec <= 0) return 'bg-white/[0.05] border border-white/[0.04]';
    const mins = sec / 60;
    if (mins < 30) return 'bg-sky-500/25 border border-sky-400/20';
    if (mins < 60) return 'bg-sky-500/45 border border-sky-400/30';
    if (mins < 120) return 'bg-sky-400/70 border border-sky-300/40';
    return 'bg-sky-400 border border-sky-200/60 shadow-[0_0_8px_rgba(56,189,248,0.45)]';
  };

  if (!stats) {
    return (
      <div className="glass-card rounded-3xl p-10 text-center text-sm text-[var(--text-secondary)]">
        Загрузка статистики…
      </div>
    );
  }

  const chartDays = chartRange === '7d' ? stats.last30Days.slice(-7) : stats.last30Days;
  const maxDaySec = Math.max(3600, ...chartDays.map((d) => d.seconds));
  const totalBreakdownSec = Math.max(1, stats.subjectBreakdown.reduce((a, b) => a + b.seconds, 0));

  const todayKey = toDateKey(new Date());
  const formattedSelectedDate = new Date(`${selectedDate}T12:00:00`).toLocaleDateString('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });

  return (
    <div className="space-y-5">
      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card-glow rounded-3xl p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">Текущий стрик</span>
            <Flame className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-3xl font-bold font-mono-num text-amber-400">
            {stats.currentStreak} <span className="text-base font-normal text-[var(--text-secondary)]">дн.</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            Рекорд: {stats.bestStreak} дн. • {stats.studiedToday ? 'Сегодня выполнен ✓' : 'Учитесь сегодня!'}
          </div>
        </div>

        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">Сегодня</span>
            <Clock className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-3xl font-bold font-mono-num">{formatDuration(stats.todaySeconds)}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            Цель: {stats.dailyGoalMinutes} мин ({Math.min(100, Math.round((stats.todaySeconds / (stats.dailyGoalMinutes * 60)) * 100))}%)
          </div>
        </div>

        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">За 7 дней</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-bold font-mono-num">{formatHoursDecimal(stats.weekSeconds)} <span className="text-base font-normal text-[var(--text-secondary)]">ч</span></div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            В среднем {formatDuration(Math.round(stats.weekSeconds / 7))} / день
          </div>
        </div>

        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">Всего времени</span>
            <Calendar className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-3xl font-bold font-mono-num">{formatHoursDecimal(stats.totalSeconds)} <span className="text-base font-normal text-[var(--text-secondary)]">ч</span></div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {stats.sessionsCount} сессий • {stats.activeDays} активных дней
          </div>
        </div>
      </div>

      {/* Heatmap + Day Timeline Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Study Heatmap Calendar */}
        <div className="lg:col-span-7 glass-card rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold">Тепловая карта активности</h2>
              <p className="text-xs text-[var(--text-muted)]">Нажмите на любой день, чтобы открыть его таймлайн</p>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span>Меньше</span>
              <span className="w-3 h-3 rounded-sm bg-white/[0.06]" />
              <span className="w-3 h-3 rounded-sm bg-sky-500/25" />
              <span className="w-3 h-3 rounded-sm bg-sky-500/50" />
              <span className="w-3 h-3 rounded-sm bg-sky-400/75" />
              <span className="w-3 h-3 rounded-sm bg-sky-400" />
              <span>Больше</span>
            </div>
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="inline-flex gap-1.5">
              <div className="flex flex-col justify-between text-[10px] text-[var(--text-muted)] pr-1 py-0.5">
                <span>Пн</span>
                <span>Ср</span>
                <span>Пт</span>
                <span>Вс</span>
              </div>
              {heatmapWeeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-1.5">
                  {week.map((cell) => {
                    const isSelected = cell.date === selectedDate;
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        disabled={cell.isFuture}
                        onClick={() => setSelectedDate(cell.date)}
                        title={`${cell.date}: ${formatDuration(cell.seconds)}`}
                        className={`w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-[4px] transition cursor-pointer disabled:cursor-default ${getHeatColor(
                          cell.seconds,
                          cell.isFuture
                        )} ${isSelected ? 'ring-2 ring-white scale-110' : 'hover:scale-110'}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Day Timeline */}
        <div className="lg:col-span-5 glass-card rounded-3xl p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold">Таймлайн дня</h2>
              <p className="text-xs text-[var(--text-muted)] capitalize">{formattedSelectedDate}</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftDay(-1)}
                className="p-1.5 rounded-lg bg-black/20 hover:bg-white/10 border border-[var(--border-subtle)] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="px-2.5 py-1 rounded-lg bg-black/20 hover:bg-white/10 border border-[var(--border-subtle)] text-xs cursor-pointer"
              >
                Сегодня
              </button>
              <button
                type="button"
                disabled={selectedDate >= todayKey}
                onClick={() => shiftDay(1)}
                className="p-1.5 rounded-lg bg-black/20 hover:bg-white/10 border border-[var(--border-subtle)] cursor-pointer disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 24h Visual Strip */}
          <div className="mb-4">
            <div className="relative h-8 rounded-xl bg-black/25 border border-[var(--border-subtle)] overflow-hidden">
              {(dayData?.sessions || []).map((s) => {
                const start = new Date(s.started_at);
                const startMins = start.getHours() * 60 + start.getMinutes();
                const leftPct = (startMins / 1440) * 100;
                const widthPct = Math.max(1.2, (s.duration_seconds / 86400) * 100);
                return (
                  <div
                    key={s.id}
                    title={`${s.subject_emoji} ${s.subject_name} (${formatTimeHM(s.started_at)} — ${formatDuration(s.duration_seconds)})`}
                    className="absolute top-1 bottom-1 rounded-md opacity-90 hover:opacity-100 transition"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: s.subject_color || '#38BDF8',
                    }}
                  />
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] font-mono-num text-[var(--text-muted)] mt-1 px-0.5">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>24:00</span>
            </div>
          </div>

          {/* Session list for selected day */}
          <div className="flex-1 space-y-2 max-h-56 overflow-y-auto pr-1">
            {loadingDay ? (
              <div className="text-xs text-[var(--text-muted)] py-6 text-center">Загрузка…</div>
            ) : !dayData || dayData.sessions.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-8 text-center">
                В этот день сессий не было
              </div>
            ) : (
              dayData.sessions.map((s) => (
                <div
                  key={s.id}
                  className="group flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/20 border border-[var(--border-subtle)]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-sm shrink-0"
                      style={{ backgroundColor: `${s.subject_color}22` }}
                    >
                      {s.subject_emoji}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{s.subject_name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                        {formatTimeHM(s.started_at)} – {formatTimeHM(s.ended_at)}
                        {s.note ? ` • ${s.note}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono-num font-semibold text-sky-300">
                      {formatDuration(s.duration_seconds)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(s.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
                      title="Удалить сессию"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bar Chart + Subject Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Bar Chart */}
        <div className="lg:col-span-7 glass-card rounded-3xl p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-sky-400" />
              Динамика учёбы
            </h2>
            <div className="inline-flex p-0.5 rounded-lg bg-black/25 border border-[var(--border-subtle)] text-xs">
              <button
                type="button"
                onClick={() => setChartRange('7d')}
                className={`px-3 py-1 rounded-md transition cursor-pointer ${
                  chartRange === '7d' ? 'bg-sky-500/20 text-sky-300' : 'text-[var(--text-muted)]'
                }`}
              >
                7 дней
              </button>
              <button
                type="button"
                onClick={() => setChartRange('30d')}
                className={`px-3 py-1 rounded-md transition cursor-pointer ${
                  chartRange === '30d' ? 'bg-sky-500/20 text-sky-300' : 'text-[var(--text-muted)]'
                }`}
              >
                30 дней
              </button>
            </div>
          </div>

          <div className="h-52 flex items-end gap-1.5 sm:gap-2 pt-4">
            {chartDays.map((d) => {
              const pct = Math.max(d.seconds > 0 ? 5 : 1, Math.round((d.seconds / maxDaySec) * 100));
              const isSelected = d.date === selectedDate;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setSelectedDate(d.date)}
                  title={`${d.label}: ${formatDuration(d.seconds)}`}
                  className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                >
                  <div className="text-[10px] font-mono-num text-sky-300 opacity-0 group-hover:opacity-100 transition mb-1 whitespace-nowrap">
                    {d.seconds > 0 ? formatDuration(d.seconds) : '0м'}
                  </div>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-lg transition-all duration-300 ${
                        d.seconds > 0
                          ? isSelected
                            ? 'bg-gradient-to-t from-blue-500 to-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.45)]'
                            : 'bg-gradient-to-t from-blue-600/80 to-sky-400/90 group-hover:from-blue-500 group-hover:to-sky-300'
                          : 'bg-white/[0.06]'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  {chartRange === '7d' && (
                    <span className="text-[11px] text-[var(--text-muted)] mt-2 capitalize">
                      {d.weekday}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Subject Breakdown */}
        <div className="lg:col-span-5 glass-card rounded-3xl p-6">
          <h2 className="text-sm font-semibold mb-4">По предметам</h2>
          {stats.subjectBreakdown.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-10 text-center">
              Завершите первую сессию, чтобы увидеть распределение
            </div>
          ) : (
            <div className="space-y-3.5">
              {stats.subjectBreakdown.map((sub) => {
                const pct = Math.round((sub.seconds / totalBreakdownSec) * 100);
                return (
                  <div key={sub.id}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium flex items-center gap-1.5 truncate">
                        <span>{sub.emoji}</span>
                        <span className="truncate">{sub.name}</span>
                      </span>
                      <span className="font-mono-num text-[var(--text-secondary)] shrink-0 ml-2">
                        {formatDuration(sub.seconds)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: sub.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
