import { useCallback, useEffect, useState } from 'react';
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
import { ProfileView } from './components/ProfileView';
import { EclipseBackdrop, LiquidGlassTabBar, type MainTab } from './components/TahoePrimitives';
import type { LiveRoom, StatsSummary, Subject, User } from './types';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<MainTab>('timer');
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (localStorage.getItem('eclipsa_theme') as 'dark' | 'light') || 'dark'
  );

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [timerRunning, setTimerRunning] = useState(false);
  const [stats, setStats] = useState<StatsSummary | null>(null);
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [liveRefreshKey, setLiveRefreshKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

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

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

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

  // Keyboard tab shortcuts (1..4)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '1') setTab('timer');
      else if (e.key === '2') setTab('stats');
      else if (e.key === '3') setTab('friends');
      else if (e.key === '4') setTab('profile');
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
      <div className="min-h-screen flex items-center justify-center relative">
        <EclipseBackdrop />
        <img src="./assets/logo.png" alt="Eclipsa" className="w-16 h-16 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <EclipseBackdrop />
        <AuthScreen onAuth={setUser} />
      </>
    );
  }

  const totalLiveOnline = rooms.reduce((a, b) => a + b.active_count, 0);

  return (
    <div
      className="min-h-screen relative"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 112px)',
      }}
    >
      <EclipseBackdrop />

      <main className="max-w-5xl mx-auto px-4 sm:px-6">
        {/* Keep TimerView mounted so timer & ambient audio never stop across tabs */}
        <div className={tab === 'timer' ? 'block' : 'hidden'}>
          <TimerView
            user={user}
            subjects={subjects}
            stats={stats}
            rooms={rooms}
            onRunningChange={setTimerRunning}
            onRefreshData={refreshData}
            onNotify={notify}
          />
        </div>

        {tab === 'stats' && (
          <StatsView user={user} stats={stats} onRefreshData={refreshData} onNotify={notify} />
        )}

        {tab === 'friends' && (
          <SocialView
            user={user}
            liveRefreshKey={liveRefreshKey}
            onNotify={notify}
            onRoomsUpdated={setRooms}
          />
        )}

        {tab === 'profile' && (
          <ProfileView
            user={user}
            stats={stats}
            theme={theme}
            onThemeChange={setTheme}
            onUserUpdated={setUser}
            canInstallPwa={Boolean(installPrompt)}
            onInstallPwa={handleInstallPwa}
            onLogout={handleLogout}
            onNotify={notify}
          />
        )}
      </main>

      {/* Floating Liquid Glass Dock (_LiquidGlassTabBar — 4 exact tabs) */}
      <LiquidGlassTabBar
        activeTab={tab}
        onSelect={setTab}
        timerRunning={timerRunning}
        liveCount={totalLiveOnline}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-50 island-pill px-4 py-2.5 rounded-full text-xs sm:text-sm font-medium text-[#38BDF8] shadow-2xl"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
