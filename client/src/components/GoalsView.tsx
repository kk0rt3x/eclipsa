import React, { useState } from 'react';
import { Plus, Play, Trash2, Clock, X } from 'lucide-react';
import { archiveSubject, createSubject, formatDuration, formatHoursDecimal, saveStudySession } from '../api';
import {
  ECLIPSA_SUBJECT_COLORS,
  ECLIPSA_SUBJECT_EMOJIS,
  EmojiIcon,
  TahoePageHeader,
} from './TahoePrimitives';
import type { Subject, User } from '../types';

interface Props {
  user: User;
  subjects: Subject[];
  onStartSubject: (subjectId: string) => void;
  onRefreshData: () => void;
  onNotify: (msg: string) => void;
}

export const GoalsView: React.FC<Props> = ({
  user,
  subjects,
  onStartSubject,
  onRefreshData,
  onNotify,
}) => {
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [showAddTime, setShowAddTime] = useState(false);

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('📚');
  const [color, setColor] = useState('#0EA5EA');

  // Manual time entry (AddStudyTimeSheet)
  const [manualSubId, setManualSubId] = useState<string>('');
  const [manualMinutes, setManualMinutes] = useState(30);
  const [manualNote, setManualNote] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await createSubject(user.id, { name: name.trim(), emoji, color });
      setName('');
      setShowAddSubject(false);
      onRefreshData();
      onNotify('Предмет создан');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleAddManualTime = async (e: React.FormEvent) => {
    e.preventDefault();
    const sub = subjects.find((s) => s.id === (manualSubId || subjects[0]?.id));
    if (!sub) return;
    const dur = Math.max(60, manualMinutes * 60);
    const end = new Date();
    const start = new Date(end.getTime() - dur * 1000);
    try {
      await saveStudySession(user.id, {
        subjectId: sub.id,
        subjectName: sub.name,
        subjectEmoji: sub.emoji,
        subjectColor: sub.color,
        mode: 'stopwatch',
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
        durationSeconds: dur,
        note: manualNote.trim(),
      });
      setManualNote('');
      setShowAddTime(false);
      onRefreshData();
      onNotify(`Добавлено ${manualMinutes} мин (${sub.name})`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка');
    }
  };

  const handleArchive = async (sub: Subject) => {
    try {
      await archiveSubject(sub.id);
      onRefreshData();
      onNotify(`Предмет «${sub.name}» удалён`);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      <TahoePageHeader
        title="Цели"
        subtitle="Ваши предметы и прогресс обучения"
        trailing={
          <>
            <button
              type="button"
              onClick={() => {
                setManualSubId(subjects[0]?.id || '');
                setShowAddTime(true);
              }}
              className="px-3 py-2 rounded-2xl tahoe-card text-xs font-medium flex items-center gap-1.5 hover:bg-white/10 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span className="hidden sm:inline">+ Время</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddSubject(true)}
              className="px-3.5 py-2 rounded-2xl bg-[#0EA5EA] hover:bg-[#38BDF8] text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-sky-500/25 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Предмет</span>
            </button>
          </>
        }
      />

      {subjects.length === 0 ? (
        <div className="tahoe-card rounded-[28px] p-10 text-center">
          <EmojiIcon emoji="🎯" size={40} className="mx-auto mb-3" />
          <div className="text-sm font-semibold">Нет предметов</div>
          <p className="text-xs text-[var(--text-muted)] mt-1">Добавьте предмет и начните учиться</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {subjects.map((sub) => {
            const targetSec = Math.max(3600, (sub.target_hours || 10) * 3600);
            const pct = Math.min(100, Math.round((sub.total_seconds / targetSec) * 100));
            return (
              <div
                key={sub.id}
                className="group tahoe-card rounded-[28px] p-5 flex flex-col justify-between gap-4 hover:border-[#0EA5EA]/35 transition"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${sub.color}1F`,
                        border: `1px solid ${sub.color}40`,
                      }}
                    >
                      <EmojiIcon emoji={sub.emoji} size={26} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold truncate">{sub.name}</h3>
                      <div className="text-xs text-[var(--text-muted)] font-mono-num">
                        {formatDuration(sub.total_seconds)} из {sub.target_hours} ч
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onStartSubject(sub.id)}
                      title="Начать фокус"
                      className="w-9 h-9 rounded-full bg-[#0EA5EA]/18 hover:bg-[#0EA5EA] text-[#38BDF8] hover:text-white flex items-center justify-center transition cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                    </button>
                    {subjects.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleArchive(sub)}
                        title="Удалить предмет"
                        className="opacity-60 group-hover:opacity-100 p-2 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="text-[var(--text-muted)] font-mono-num">
                      {formatHoursDecimal(sub.total_seconds)} ч выполнено
                    </span>
                    <span className="font-mono-num font-semibold" style={{ color: sub.color }}>
                      {pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, backgroundColor: sub.color }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* AddSubjectSheet */}
      {showAddSubject && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md tahoe-card-glow rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Новый предмет</h3>
              <button type="button" onClick={() => setShowAddSubject(false)} className="cursor-pointer p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <input
                type="text"
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Название предмета"
                className="w-full px-4 py-3 rounded-2xl bg-black/25 border border-[var(--border-subtle)] text-sm"
              />
              <div className="grid grid-cols-8 gap-1.5">
                {ECLIPSA_SUBJECT_EMOJIS.slice(0, 24).map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`h-10 rounded-xl flex items-center justify-center cursor-pointer ${
                      emoji === em ? 'bg-[#0EA5EA]/25 ring-1 ring-[#0EA5EA]' : 'bg-black/20 hover:bg-white/10'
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
                    onClick={() => setColor(c)}
                    className={`w-7 h-7 rounded-full cursor-pointer ${
                      color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-[#0EA5EA] hover:bg-[#38BDF8] text-white font-semibold text-sm cursor-pointer"
              >
                Создать предмет
              </button>
            </form>
          </div>
        </div>
      )}

      {/* AddStudyTimeSheet */}
      {showAddTime && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md tahoe-card-glow rounded-t-[32px] sm:rounded-[32px] p-6 pb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Добавить время учёбы</h3>
              <button type="button" onClick={() => setShowAddTime(false)} className="cursor-pointer p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddManualTime} className="space-y-4">
              <select
                value={manualSubId}
                onChange={(e) => setManualSubId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-black/25 border border-[var(--border-subtle)] text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id} className="bg-slate-900">
                    {s.emoji} {s.name}
                  </option>
                ))}
              </select>
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Длительность</span>
                  <span className="font-mono-num font-semibold text-[#38BDF8]">{manualMinutes} мин</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={240}
                  step={5}
                  value={manualMinutes}
                  onChange={(e) => setManualMinutes(Number(e.target.value))}
                  className="w-full accent-[#0EA5EA]"
                />
              </div>
              <input
                type="text"
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                placeholder="Заметка (необязательно)"
                className="w-full px-4 py-2.5 rounded-2xl bg-black/25 border border-[var(--border-subtle)] text-sm"
              />
              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-[#0EA5EA] hover:bg-[#38BDF8] text-white font-semibold text-sm cursor-pointer"
              >
                Сохранить сессию
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
