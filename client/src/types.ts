export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
  createdAt?: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  strikeRate: number;
}

export interface BowlerStat {
  name: string;
  runs: number;
  legalBalls: number;
  wickets: number;
  overs: string;
  economy: number;
}

export interface RecentBallChip {
  seq: number;
  label: string;
  totalRuns: number;
  isWicket: boolean;
  runsOffBat: number;
  extraType: string | null;
}

export interface BallEvent {
  type?: 'ball';
  id: number;
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
  legalBall: boolean;
  batter: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  extraType: string | null;
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary: string;
  createdAt: string;
  scoreboard?: ScoreboardData;
  match?: Partial<MatchSnapshot>;
}

export interface ScoreboardData {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  requiredRunRate: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  fours: number;
  sixes: number;
  extras: number;
  currentOver: number;
  nextPredictableOver: number | null;
  recentBalls: RecentBallChip[];
  batters: BatterStat[];
  bowlers: BowlerStat[];
  lastBall: BallEvent | null;
}

export interface InningsSummaryBrief {
  team: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
}

export interface InningsHighlight {
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  highlights: string[];
  createdAt: string;
}

export interface MatchSnapshot {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversLimit: number;
  status: 'live' | 'completed';
  battingTeam: string;
  bowlingTeam: string;
  innings: number;
  target: number | null;
  cycle: number;
  resultText: string | null;
  isDemo: boolean;
  lastSeq: number;
  scoreboard: ScoreboardData;
  innings1: InningsSummaryBrief;
  innings2: InningsSummaryBrief;
  summaries: InningsHighlight[];
  updatedAt: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  id: number;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  points: number | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  scoredCount: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
}

export interface ChatMessage {
  type?: 'chat';
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}
