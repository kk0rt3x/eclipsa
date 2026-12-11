export interface User {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  daily_goal_minutes: number;
  created_at: string;
}

export interface Subject {
  id: string;
  user_id: string;
  name: string;
  emoji: string;
  color: string;
  target_hours: number;
  total_seconds: number;
}

export interface StudySession {
  id: string;
  user_id: string;
  subject_id: string | null;
  subject_name: string;
  subject_emoji: string;
  subject_color: string;
  mode: 'pomodoro' | 'stopwatch';
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  note: string;
}

export interface StatsSummary {
  todaySeconds: number;
  weekSeconds: number;
  totalSeconds: number;
  sessionsCount: number;
  dailyGoalMinutes: number;
  currentStreak: number;
  bestStreak: number;
  activeDays: number;
  studiedToday: boolean;
  heatmap: Record<string, number>;
  last30Days: {
    date: string;
    label: string;
    weekday: string;
    seconds: number;
  }[];
  subjectBreakdown: {
    id: string;
    name: string;
    emoji: string;
    color: string;
    seconds: number;
    sessionsCount: number;
  }[];
  recentSessions: StudySession[];
}

export interface DayTimelineData {
  date: string;
  totalSeconds: number;
  sessions: StudySession[];
}

export interface FriendItem {
  id: string;
  username: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  todaySeconds: number;
  weekSeconds: number;
  totalSeconds: number;
  currentStreak: number;
  topSubject: string | null;
  live: {
    subject_name: string;
    subject_emoji: string;
    subject_color: string;
    mode: string;
    started_at: string;
    room_id: string | null;
  } | null;
}

export interface FriendRequestItem {
  request_id: string;
  id: string;
  username: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  created_at: string;
}

export interface LeaderboardEntry {
  id: string;
  username: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  isMe: boolean;
  scoreSeconds: number;
  todaySeconds: number;
  weekSeconds: number;
  totalSeconds: number;
  currentStreak: number;
  topSubject: string | null;
  isLive: boolean;
}

export interface StudyGroup {
  id: string;
  name: string;
  description: string;
  emoji: string;
  invite_code: string;
  owner_id: string;
  weekly_goal_hours: number;
  role: string;
  groupWeekSeconds: number;
  members: {
    id: string;
    username: string;
    display_name: string;
    avatar_emoji: string;
    avatar_color: string;
    role: string;
    weekSeconds: number;
    currentStreak: number;
  }[];
}

export interface LiveRoom {
  id: string;
  name: string;
  emoji: string;
  description: string;
  active_count: number;
}

export interface LiveParticipant {
  user_id: string;
  username: string;
  display_name: string;
  avatar_emoji: string;
  avatar_color: string;
  subject_name: string;
  subject_emoji: string;
  subject_color: string;
  mode: string;
  room_id: string | null;
  room_name: string | null;
  room_emoji: string | null;
  started_at: string;
}
