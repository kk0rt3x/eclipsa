import { useCallback, useEffect, useState } from 'react';
import { Timer, BarChart3, Users, Sun, Moon, LogOut, Flame, Download } from 'lucide-react';
import {
  fetchLiveRooms,
  fetchStatsSummary,
  fetchSubjects,
  getCurrentUser,
  signOutUser,
} from './api';
import { supabase } from './supabase';
import { ambientEngine } from './ambient';
import { AuthScreen } from './components/AuthScreen';
import { TimerView } from './components/TimerView';
import { StatsView } from './components/StatsView';
import { SocialView } from './components/SocialView';
import type { LiveRoom, StatsSummary, Subject, User } from './types';

type MainTab = 'timer' | 'stats' | 'social';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<MainTab>('timer');
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (localStorage.getItem('eclipsa_theme') as 'dark' | 'light') || 'dark'
  );

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [liveRefreshKey, setLiveRefreshKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Apply theme class
  useEffect(() => {
    const html = document.documentElement;
    if (theme === 'light') {
      html.classList.add('light');
      html.classList.remove('dark');
    } else {
      html.classList.add('dark');
      html.classList.remove('light');
    }
    localStorage.setItem('eclipsa_theme', theme);
  }, [theme]);

  // Check existing Supabase session
  useEffect(() => {
    getCurrentUser()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  const refreshData = useCallback(async () => {
    if (!user) return;
    try {
      const [subs, statRes, roomRes] = await Promise.all([
        fetchSubjects(user.id),
        fetchStatsSummary(user.id, user.daily_goal_minutes),
        fetchLiveRooms(),
      ]);
      setSubjects(subs);
      setStats(statRes);
      setRooms(roomRes);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    if (user) refreshData();
  }, [user, refreshData]);

  // Supabase Realtime for Live Study & Nudges
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('eclipsa-live-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'eclipsa_live_sessions' },
        () => setLiveRefreshKey((k) => k + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'eclipsa_live_rooms' },
        () => setLiveRefreshKey((k) => k + 1)
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'eclipsa_nudges',
          filter: `to_user_id=eq.${user.id}`,
        },
        (payload) => {
          const msg = (payload.new as { message?: string })?.message || 'Так держать! 🔥';
          notify(`👋 Вас подбодрили: ${msg}`);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, notify]);

  // Keyboard tab shortcuts (1, 2, 3)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '1') setTab('timer');
      else if (e.key === '2') setTab('stats');
      else if (e.key === '3') setTab('social');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleLogout = async () => {
    ambientEngine.stopAll();
    await signOutUser();
    setUser(null);
  };

  if (booting) {
    return (
      <div className="min-h-screen eclipse-bg flex items-center justify-center">
        <img src="./assets/logo.png" alt="Eclipsa" className="w-14 h-14 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuth={setUser} />;
  }

  return (
    <div className="min-h-screen eclipse-bg pb-12">
      {/* Top Glass Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <img src="./assets/logo.png" alt="Eclipsa" className="w-8 h-8 rounded-xl shadow-md shadow-sky-500/20" />
            <span className="font-bold text-base tracking-tight hidden sm:inline">Eclipsa</span>
          </div>

          {/* Main Navigation */}
          <nav className="flex items-center gap-1 p-1 rounded-2xl bg-black/20 border border-[var(--border-subtle)]">
            {([
              { id: 'timer', label: 'Таймер', icon: Timer },
              { id: 'stats', label: 'Статистика', icon: BarChart3 },
              { id: 'social', label: 'Сообщество', icon: Users },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3.5 sm:px-4 py-1.5 rounded-xl text-sm font-medium flex items-center gap-2 transition cursor-pointer ${
                    active
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30 shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="hidden xs:inline sm:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-300 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                title="Установить на главный экран"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Установить</span>
              </button>
            )}
            {stats && stats.currentStreak > 0 && (
              <div
                title="Текущий стрик"
                className="hidden md:flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-400 text-xs font-mono-num font-semibold"
              >
                <Flame className="w-3.5 h-3.5" />
                {stats.currentStreak}
              </div>
            )}

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="p-2 rounded-xl hover:bg-white/10 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
              title="Сменить тему"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[var(--border-subtle)]">
              <span
                className="w-8 h-8 rounded-xl flex items-center justify-center text-sm"
                style={{ backgroundColor: `${user.avatar_color}25` }}
              >
                {user.avatar_emoji}
              </span>
              <span className="text-xs font-medium max-w-28 truncate">{user.display_name}</span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-xl hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400 transition cursor-pointer"
              title="Выйти"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <div className={tab === 'timer' ? 'block' : 'hidden'}>
          <TimerView
            user={user}
            subjects={subjects}
            stats={stats}
            rooms={rooms}
            onRefreshData={refreshData}
            onNotify={notify}
          />
        </div>

        {tab === 'stats' && (
          <StatsView user={user} stats={stats} onRefreshData={refreshData} onNotify={notify} />
        )}

        {tab === 'social' && (
          <SocialView
            user={user}
            liveRefreshKey={liveRefreshKey}
            onNotify={notify}
            onRoomsUpdated={setRooms}
          />
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 glass-card-glow px-4 py-3 rounded-2xl text-sm font-medium text-sky-200 shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
