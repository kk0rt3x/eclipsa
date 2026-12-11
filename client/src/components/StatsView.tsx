import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { deleteStudySession, fetchDayTimeline, formatDuration, formatHoursDecimal } from '../api';
import { EmojiIcon, TahoePageHeader, TahoeSegmentedControl } from './TahoePrimitives';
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
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // 18-week heatmap calendar
  const heatmapWeeks = useMemo(() => {
    const map = stats?.heatmap || {};
    const today = new Date();
    const totalWeeks = 18;
    const dayOfWeek = (today.getDay() + 6) % 7;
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
        col.push({ date: key, seconds: map[key] || 0, isFuture: key > todayKey });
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
    if (mins < 30) return 'bg-[#0EA5EA]/25 border border-[#0EA5EA]/25';
    if (mins < 60) return 'bg-[#0EA5EA]/50 border border-[#0EA5EA]/35';
    if (mins < 120) return 'bg-[#0EA5EA]/75 border border-[#38BDF8]/50';
    return 'bg-[#0EA5EA] border border-sky-200/70 shadow-[0_0_8px_rgba(14,165,234,0.5)]';
  };

  if (!stats) {
    return (
      <div className="tahoe-card rounded-[28px] p-10 text-center text-sm text-[var(--text-secondary)]">
        Загрузка статистики…
      </div>
    );
  }

  const chartDays = chartRange === '7d' ? stats.last30Days.slice(-7) : stats.last30Days;
  const maxDaySec = Math.max(1800, ...chartDays.map((d) => d.seconds));
  const totalBreakdownSec = Math.max(1, stats.subjectBreakdown.reduce((a, b) => a + b.seconds, 0));

  // _InteractiveLineChart SVG coordinates
  const W = 520;
  const H = 165;
  const padX = 14;
  const padY = 18;
  const points = chartDays.map((d, i) => {
    const x = padX + (i / Math.max(1, chartDays.length - 1)) * (W - padX * 2);
    const y = H - padY - (d.seconds / maxDaySec) * (H - padY * 2);
    return { x, y, ...d };
  });
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${H - padY} L ${points[0].x.toFixed(1)} ${H - padY} Z`
      : '';

  // _SubjectsDonutChart SVG segments
  const donutR = 54;
  const donutCirc = 2 * Math.PI * donutR;
  let accOffset = 0;
  const donutSegments = stats.subjectBreakdown.map((sub) => {
    const frac = sub.seconds / totalBreakdownSec;
    const len = frac * donutCirc;
    const seg = { ...sub, len, offset: accOffset, pct: Math.round(frac * 100) };
    accOffset += len;
    return seg;
  });

  const todayKey = toDateKey(new Date());
  const formattedSelectedDate = new Date(`${selectedDate}T12:00:00`).toLocaleDateString('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });

  const activeHover = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="space-y-5">
      <TahoePageHeader title="Статистика" subtitle="Ваш прогресс, стрики и время учёбы" />

      {/* StreakSummaryCard + KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="tahoe-card-glow rounded-[26px] p-4 sm:p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">Текущий стрик</span>
            <EmojiIcon emoji="🔥" size={20} />
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono-num text-amber-400">
            {stats.currentStreak} <span className="text-sm font-normal text-[var(--text-secondary)]">дн.</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            Макс. стрик: {stats.bestStreak} дн.
          </div>
        </div>

        <div className="tahoe-card rounded-[26px] p-4 sm:p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">Сегодня</span>
            <EmojiIcon emoji="⏰" size={20} />
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono-num">{formatDuration(stats.todaySeconds)}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            Цель: {stats.dailyGoalMinutes} мин
          </div>
        </div>

        <div className="tahoe-card rounded-[26px] p-4 sm:p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">За 7 дней</span>
            <EmojiIcon emoji="📈" size={20} />
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono-num">
            {formatHoursDecimal(stats.weekSeconds)} <span className="text-sm font-normal text-[var(--text-secondary)]">ч</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            ~{formatDuration(Math.round(stats.weekSeconds / 7))} / день
          </div>
        </div>

        <div className="tahoe-card rounded-[26px] p-4 sm:p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[var(--text-secondary)]">Всего</span>
            <EmojiIcon emoji="🏆" size={20} />
          </div>
          <div className="text-2xl sm:text-3xl font-bold font-mono-num">
            {formatHoursDecimal(stats.totalSeconds)} <span className="text-sm font-normal text-[var(--text-secondary)]">ч</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {stats.sessionsCount} сессий • {stats.activeDays} дн.
          </div>
        </div>
      </div>

      {/* _InteractiveLineChart + _SubjectsDonutChart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 tahoe-card rounded-[28px] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold">Время учёбы</h2>
              <p className="text-xs text-[var(--text-muted)] font-mono-num">
                {activeHover
                  ? `${activeHover.label}: ${formatDuration(activeHover.seconds)}`
                  : chartRange === '7d'
                  ? 'Последние 7 дней'
                  : 'Последние 30 дней'}
              </p>
            </div>
            <TahoeSegmentedControl
              value={chartRange}
              onChange={(v) => { setChartRange(v); setHoverIdx(null); }}
              options={[
                { id: '7d', label: '7 дней' },
                { id: '30d', label: '30 дней' },
              ]}
            />
          </div>

          <div className="w-full overflow-hidden">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44">
              <defs>
                <linearGradient id="eclipsaAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0EA5EA" stopOpacity="0.38" />
                  <stop offset="100%" stopColor="#0EA5EA" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              {/* Horizontal subtle guide lines */}
              {[0.25, 0.5, 0.75].map((f) => (
                <line
                  key={f}
                  x1={padX}
                  x2={W - padX}
                  y1={padY + f * (H - padY * 2)}
                  y2={padY + f * (H - padY * 2)}
                  stroke="rgba(148,163,184,0.1)"
                  strokeDasharray="3 4"
                />
              ))}
              {areaPath && <path d={areaPath} fill="url(#eclipsaAreaGrad)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#0EA5EA"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {points.map((p, idx) => (
                <g
                  key={p.date}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onClick={() => setSelectedDate(p.date)}
                >
                  <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={hoverIdx === idx ? 5 : chartRange === '7d' ? 3.5 : 2.2}
                    fill={hoverIdx === idx ? '#38BDF8' : '#0EA5EA'}
                    stroke="#06080d"
                    strokeWidth="1.5"
                  />
                </g>
              ))}
            </svg>
            {chartRange === '7d' && (
              <div className="flex justify-between text-[11px] text-[var(--text-muted)] px-2 -mt-2 capitalize">
                {chartDays.map((d) => (
                  <span key={d.date}>{d.weekday}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* _SubjectsDonutChart */}
        <div className="lg:col-span-5 tahoe-card rounded-[28px] p-5 sm:p-6">
          <h2 className="text-sm font-semibold mb-4">Предметы по времени</h2>
          {stats.subjectBreakdown.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-10 text-center">
              Завершите первую сессию, чтобы увидеть диаграмму
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5">
              <div className="relative w-36 h-36 shrink-0">
                <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                  <circle cx="70" cy="70" r={donutR} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="14" />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.id}
                      cx="70"
                      cy="70"
                      r={donutR}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${seg.len} ${donutCirc - seg.len}`}
                      strokeDashoffset={-seg.offset}
                      strokeLinecap="butt"
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-lg font-bold font-mono-num">{formatHoursDecimal(stats.totalSeconds)}ч</span>
                  <span className="text-[10px] text-[var(--text-muted)]">всего</span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2.5 max-h-40 overflow-y-auto pr-1">
                {donutSegments.map((seg) => (
                  <div key={seg.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                      <EmojiIcon emoji={seg.emoji} size={15} />
                      <span className="truncate font-medium">{seg.name}</span>
                    </div>
                    <span className="font-mono-num text-[var(--text-secondary)] shrink-0">
                      {formatDuration(seg.seconds)} · {seg.pct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* _StudyHeatmapCalendar + _DayTimeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 tahoe-card rounded-[28px] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold">Календарь активности</h2>
              <p className="text-xs text-[var(--text-muted)]">Нажмите на день, чтобы открыть его таймлайн</p>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
              <span className="w-3 h-3 rounded-[4px] bg-white/[0.06]" />
              <span className="w-3 h-3 rounded-[4px] bg-[#0EA5EA]/25" />
              <span className="w-3 h-3 rounded-[4px] bg-[#0EA5EA]/50" />
              <span className="w-3 h-3 rounded-[4px] bg-[#0EA5EA]/75" />
              <span className="w-3 h-3 rounded-[4px] bg-[#0EA5EA]" />
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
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
                        className={`w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-[5px] transition cursor-pointer disabled:cursor-default ${getHeatColor(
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

        {/* _DayTimeline */}
        <div className="lg:col-span-5 tahoe-card rounded-[28px] p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <h2 className="text-sm font-semibold">Таймлайн дня</h2>
              <p className="text-xs text-[var(--text-muted)] capitalize">{formattedSelectedDate}</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftDay(-1)}
                className="p-1.5 rounded-xl bg-black/20 hover:bg-white/10 border border-[var(--border-subtle)] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="px-2.5 py-1 rounded-xl bg-black/20 hover:bg-white/10 border border-[var(--border-subtle)] text-xs cursor-pointer"
              >
                Сегодня
              </button>
              <button
                type="button"
                disabled={selectedDate >= todayKey}
                onClick={() => shiftDay(1)}
                className="p-1.5 rounded-xl bg-black/20 hover:bg-white/10 border border-[var(--border-subtle)] cursor-pointer disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mb-4">
            <div className="relative h-7 rounded-xl bg-black/25 border border-[var(--border-subtle)] overflow-hidden">
              {(dayData?.sessions || []).map((s) => {
                const start = new Date(s.started_at);
                const startMins = start.getHours() * 60 + start.getMinutes();
                const leftPct = (startMins / 1440) * 100;
                const widthPct = Math.max(1.4, (s.duration_seconds / 86400) * 100);
                return (
                  <div
                    key={s.id}
                    title={`${s.subject_name} (${formatTimeHM(s.started_at)} — ${formatDuration(s.duration_seconds)})`}
                    className="absolute top-1 bottom-1 rounded-md opacity-90"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: s.subject_color || '#0EA5EA',
                    }}
                  />
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] font-mono-num text-[var(--text-muted)] mt-1">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>24:00</span>
            </div>
          </div>

          <div className="flex-1 space-y-2 max-h-52 overflow-y-auto pr-1">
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
                  className="group flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-black/20 border border-[var(--border-subtle)]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${s.subject_color}22` }}
                    >
                      <EmojiIcon emoji={s.subject_emoji} size={18} />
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
                    <span className="text-xs font-mono-num font-semibold text-[#38BDF8]">
                      {formatDuration(s.duration_seconds)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(s.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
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
    </div>
  );
};
