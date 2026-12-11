import React, { useState } from 'react';
import { Download, LogOut, Check } from 'lucide-react';
import { formatHoursDecimal, updateUserProfile } from '../api';
import {
  ECLIPSA_SUBJECT_COLORS,
  ECLIPSA_SUBJECT_EMOJIS,
  EmojiIcon,
  TahoePageHeader,
  TahoeSegmentedControl,
} from './TahoePrimitives';
import type { StatsSummary, User } from '../types';

interface Props {
  user: User;
  stats: StatsSummary | null;
  theme: 'dark' | 'light';
  onThemeChange: (t: 'dark' | 'light') => void;
  onUserUpdated: (u: User) => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}

export const ProfileView: React.FC<Props> = ({
  user,
  stats,
  theme,
  onThemeChange,
  onUserUpdated,
  canInstallPwa,
  onInstallPwa,
  onLogout,
  onNotify,
}) => {
  const [displayName, setDisplayName] = useState(user.display_name);
  const [avatarEmoji, setAvatarEmoji] = useState(user.avatar_emoji);
  const [avatarColor, setAvatarColor] = useState(user.avatar_color);
  const [dailyGoal, setDailyGoal] = useState(user.daily_goal_minutes || 120);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateUserProfile(user.id, {
        display_name: displayName.trim() || user.username,
        avatar_emoji: avatarEmoji,
        avatar_color: avatarColor,
        daily_goal_minutes: dailyGoal,
      });
      onUserUpdated(updated);
      onNotify('Профиль обновлён');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <TahoePageHeader title="Профиль" subtitle={`@${user.username} • ${user.email}`} />

      {/* Profile Hero Card */}
      <div className="tahoe-card-glow rounded-[30px] p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${avatarColor}25`, border: `1.5px solid ${avatarColor}60` }}
          >
            <EmojiIcon emoji={avatarEmoji} size={34} />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold truncate">{user.display_name}</h2>
            <p className="text-xs text-[var(--text-muted)]">@{user.username}</p>
            <div className="flex items-center gap-3 mt-1.5 text-xs font-mono-num">
              <span className="text-amber-400 flex items-center gap-1">
                <EmojiIcon emoji="🔥" size={14} /> {stats?.currentStreak || 0} дн.
              </span>
              <span className="text-[#38BDF8]">
                {formatHoursDecimal(stats?.totalSeconds || 0)} ч всего
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Edit Profile & Goal */}
      <form onSubmit={handleSave} className="tahoe-card rounded-[28px] p-6 space-y-5">
        <h3 className="text-sm font-semibold">Редактировать профиль</h3>

        <div>
          <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Имя</label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-4 py-2.5 rounded-2xl bg-black/25 border border-[var(--border-subtle)] focus:border-[#0EA5EA]/60 focus:outline-none text-sm"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-[var(--text-secondary)]">Цель учёбы на день</span>
            <span className="font-mono-num font-semibold text-[#38BDF8]">{dailyGoal} мин</span>
          </div>
          <input
            type="range"
            min={15}
            max={480}
            step={15}
            value={dailyGoal}
            onChange={(e) => setDailyGoal(Number(e.target.value))}
            className="w-full accent-[#0EA5EA]"
          />
        </div>

        <div>
          <label className="block text-xs text-[var(--text-secondary)] mb-2">Аватар</label>
          <div className="grid grid-cols-8 gap-1.5">
            {ECLIPSA_SUBJECT_EMOJIS.slice(0, 16).map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setAvatarEmoji(em)}
                className={`h-9 rounded-xl flex items-center justify-center cursor-pointer ${
                  avatarEmoji === em ? 'bg-[#0EA5EA]/25 ring-1 ring-[#0EA5EA]' : 'bg-black/20 hover:bg-white/10'
                }`}
              >
                <EmojiIcon emoji={em} size={20} />
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-[var(--text-secondary)] mb-2">Цвет акцента</label>
          <div className="flex gap-2.5">
            {ECLIPSA_SUBJECT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setAvatarColor(c)}
                className={`w-7 h-7 rounded-full cursor-pointer ${
                  avatarColor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 rounded-2xl bg-[#0EA5EA] hover:bg-[#38BDF8] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Check className="w-4 h-4" />
          {saving ? 'Сохранение…' : 'Сохранить изменения'}
        </button>
      </form>

      {/* Theme, PWA Install & Logout */}
      <div className="tahoe-card rounded-[28px] p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">Оформление</div>
            <div className="text-xs text-[var(--text-muted)]">Тёмная или светлая тема</div>
          </div>
          <TahoeSegmentedControl
            value={theme}
            onChange={onThemeChange}
            options={[
              { id: 'dark', label: 'Тёмная' },
              { id: 'light', label: 'Светлая' },
            ]}
          />
        </div>

        {canInstallPwa && (
          <button
            type="button"
            onClick={onInstallPwa}
            className="w-full py-3 rounded-2xl bg-[#0EA5EA]/15 hover:bg-[#0EA5EA]/25 border border-[#0EA5EA]/35 text-[#38BDF8] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Установить на главный экран (PWA)
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="w-full py-3 rounded-2xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/25 text-rose-400 font-medium text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Выйти из аккаунта
        </button>
      </div>
    </div>
  );
};
