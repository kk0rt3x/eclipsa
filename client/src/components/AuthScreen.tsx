import React, { useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { loginWithEmail, registerWithEmail } from '../api';
import type { User } from '../types';

interface Props {
  onAuth: (user: User) => void;
}

export const AuthScreen: React.FC<Props> = ({ onAuth }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user =
        mode === 'login'
          ? await loginWithEmail(email, password)
          : await registerWithEmail({ email, username, displayName, password });
      onAuth(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
      }}
    >
      <div className="w-full max-w-md tahoe-card-glow rounded-[34px] p-7 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <img
            src="./assets/logo.png"
            alt="Eclipsa"
            className="w-16 h-16 rounded-2xl shadow-lg shadow-sky-500/20 mb-3"
          />
          <h1 className="text-2xl font-bold tracking-tight">Eclipsa Web</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Быстрый трекер фокуса, статистики и учёбы с друзьями
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/20 border border-[var(--border-subtle)] mb-5">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); }}
            className={`py-2 text-sm font-medium rounded-lg transition cursor-pointer ${
              mode === 'login'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Вход
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); }}
            className={`py-2 text-sm font-medium rounded-lg transition cursor-pointer ${
              mode === 'register'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/20 border border-[var(--border-subtle)] focus:border-sky-400/60 focus:outline-none text-sm"
            />
          </div>

          {mode === 'register' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alex_study"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/20 border border-[var(--border-subtle)] focus:border-sky-400/60 focus:outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Имя
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Алексей"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/20 border border-[var(--border-subtle)] focus:border-sky-400/60 focus:outline-none text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Пароль
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Минимум 6 символов"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/20 border border-[var(--border-subtle)] focus:border-sky-400/60 focus:outline-none text-sm"
            />
          </div>

          {error && (
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-sky-500/25 transition cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
