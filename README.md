# Eclipsa Web

Быстрая веб-версия трекера учёбы **Eclipsa** на **React + TypeScript + Tailwind CSS** с облачным бэкендом на **Supabase** (Auth, PostgreSQL + RLS, Realtime).

## Возможности
- **Таймер учёбы**: Pomodoro (`25/5`, `50/10`, `90/20`) и секундомер, предметы с цветами и эмодзи, горячие клавиши (`Space`, `R`, `1/2/3`), микшер фоновых звуков на Web Audio API.
- **Статистика и стрики**: текущий и лучший стрик, цель дня, тепловая карта активности (Heatmap), таймлайн дня (24ч), графики за 7/30 дней и разбивка по предметам.
- **Сообщество и Live Study**: комнаты фокуса в реальном времени через Supabase Realtime, кнопка «Подбодрить», лидерборд друзей, поиск и заявки в друзья, учебные группы с инвайт-кодами.

## База данных (Supabase)
Все таблицы имеют префикс `eclipsa_` и защищены Row Level Security (RLS):
- `eclipsa_profiles`, `eclipsa_subjects`, `eclipsa_sessions`
- `eclipsa_friendships`, `eclipsa_groups`, `eclipsa_group_members`
- `eclipsa_live_rooms`, `eclipsa_live_sessions`, `eclipsa_nudges`

## Запуск локально

```bash
npm --prefix client install
npm run dev
```

Сборка для деплоя (Vercel / Netlify / GitHub Pages):
```bash
npm run build
```
