import React, { useState } from 'react';
import { Timer, Target, BarChart3, Users, User as UserIcon } from 'lucide-react';

// Convert Unicode emoji string to hex filename matching Eclipsa's Apple-style PNG assets
function emojiToHexFile(emoji: string): string | null {
  if (!emoji) return null;
  const codepoints: string[] = [];
  for (const ch of Array.from(emoji)) {
    const cp = ch.codePointAt(0);
    if (!cp || cp === 0xfe0f || cp === 0x200d) continue;
    codepoints.push(cp.toString(16));
  }
  if (codepoints.length === 0) return null;
  return `./assets/emojis/${codepoints.join('-')}.png`;
}

export const EmojiIcon: React.FC<{ emoji: string; size?: number; className?: string }> = ({
  emoji,
  size = 20,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const src = emojiToHexFile(emoji);

  if (!src || failed) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none select-none ${className}`}
        style={{ fontSize: size * 0.9, width: size, height: size }}
      >
        {emoji}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={emoji}
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className={`inline-block object-contain select-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
};

// Exact curated emoji set from Eclipsa APK assets/emojis/
export const ECLIPSA_SUBJECT_EMOJIS = [
  '💻', '📐', '📚', '🌍', '🎨', '🧬', '🔬', '🧪',
  '🧠', '🧮', '📊', '📝', '✏️', '🎯', '💡', '📖',
  '🎵', '🎸', '🎹', '📷', '💼', '💰', '📈', '🏛️',
  '🎓', '⏰', '🔥', '🏆', '🤖', '🪐', '🏃', '🧘',
];

export const ECLIPSA_SUBJECT_COLORS = [
  '#0EA5EA', '#6366F1', '#10B981', '#F472B6',
  '#F59E0B', '#EF4444', '#8B5CF6', '#14B8A6',
];

// Subtle solar eclipse halo behind the top of the app (_EclipseBackdropPainter)
export const EclipseBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 overflow-hidden -z-10">
    <div
      className="absolute -top-44 left-1/2 -translate-x-1/2 w-[720px] h-[420px] rounded-full opacity-35 dark:opacity-45 blur-3xl"
      style={{
        background:
          'radial-gradient(ellipse at center, rgba(14,165,234,0.45) 0%, rgba(37,99,235,0.22) 45%, transparent 72%)',
      }}
    />
    <div
      className="absolute top-[18%] -right-32 w-[380px] h-[380px] rounded-full opacity-15 blur-3xl"
      style={{
        background: 'radial-gradient(circle, rgba(99,102,241,0.45) 0%, transparent 70%)',
      }}
    />
  </div>
);

export const TahoePageHeader: React.FC<{
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}> = ({ title, subtitle, trailing }) => (
  <div className="flex items-center justify-between gap-3 mb-5">
    <div>
      <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight leading-tight">{title}</h1>
      {subtitle && <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">{subtitle}</p>}
    </div>
    {trailing && <div className="flex items-center gap-2 shrink-0">{trailing}</div>}
  </div>
);

export function TahoeSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  fullWidth = false,
}: {
  options: { id: T; label: string; badge?: number }[];
  value: T;
  onChange: (val: T) => void;
  fullWidth?: boolean;
}) {
  return (
    <div
      className={`inline-flex items-center p-1 rounded-2xl bg-black/25 dark:bg-black/35 border border-[var(--border-subtle)] ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`${
              fullWidth ? 'flex-1' : ''
            } px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              active
                ? 'bg-[#0EA5EA]/20 text-[#38BDF8] border border-[#0EA5EA]/35 shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <span>{opt.label}</span>
            {opt.badge ? (
              <span className="px-1.5 py-0.5 text-[10px] font-mono-num rounded-full bg-[#0EA5EA]/25 text-sky-200">
                {opt.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export type MainTab = 'timer' | 'goals' | 'stats' | 'friends' | 'profile';

export const LiquidGlassTabBar: React.FC<{
  activeTab: MainTab;
  onSelect: (tab: MainTab) => void;
  timerRunning?: boolean;
  liveCount?: number;
}> = ({ activeTab, onSelect, timerRunning, liveCount }) => {
  const items: { id: MainTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'timer', label: 'Таймер', icon: Timer },
    { id: 'goals', label: 'Цели', icon: Target },
    { id: 'stats', label: 'Статистика', icon: BarChart3 },
    { id: 'friends', label: 'Друзья', icon: Users },
    { id: 'profile', label: 'Профиль', icon: UserIcon },
  ];

  return (
    <div className="fixed bottom-4 sm:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-[460px] pb-[env(safe-area-inset-bottom)]">
      <nav className="liquid-dock rounded-[28px] p-1.5 flex items-center justify-between gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`relative flex-1 py-2 px-1.5 rounded-[22px] flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                active
                  ? 'bg-[#0EA5EA]/18 text-[#38BDF8] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <div className="relative">
                <Icon className="w-[20px] h-[20px]" />
                {item.id === 'timer' && timerRunning && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse absolute -top-0.5 -right-1" />
                )}
                {item.id === 'friends' && liveCount && liveCount > 0 ? (
                  <span className="w-2 h-2 rounded-full bg-[#0EA5EA] absolute -top-0.5 -right-1" />
                ) : null}
              </div>
              <span className="text-[10px] font-medium leading-none tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
