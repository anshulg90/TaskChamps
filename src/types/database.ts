export type UserRole = 'parent' | 'child';

export type TaskStatus = 'pending' | 'completed' | 'approved' | 'rejected';

export type TransactionType = 'earning' | 'spending' | 'adjustment';

export interface Family {
  id: string;
  name: string;
  family_code: string;
  recovery_code?: string | null;
  theme?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  family_id: string;
  name: string;
  role: UserRole;
  email?: string | null;
  password?: string | null;
  pin?: string | null;
  age?: number | null;
  avatar?: string | null;
  theme?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  family_id: string;
  child_id?: string | null;
  name: string;
  description: string | null;
  reward_amount: number;
  sort_order: number;
  icon?: string | null;
  is_flash?: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface DailyTask {
  id: string;
  family_id: string;
  child_id: string;
  task_id: string | null;
  task_date: string;
  status: TaskStatus;
  task_name_snapshot: string;
  reward_amount_snapshot: number;
  icon?: string | null;
  is_flash?: boolean;
  expires_at?: string | null;
  rejection_reason: string | null;
  completed_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  family_id: string;
  child_id: string;
  type: TransactionType;
  amount: number;
  description: string | null;
  reference_daily_task_id: string | null;
  created_at: string;
}

export type GoalStatus = 'active' | 'claimed' | 'completed';

export interface SavingsGoal {
  id: string;
  family_id: string;
  child_id: string;
  name: string;
  target_amount: number;
  status: GoalStatus;
  claimed_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuizAttempt {
  id: string;
  family_id: string;
  child_id: string;
  quiz_date: string;
  question: string;
  selected_answer: string;
  is_correct: boolean;
  reward_amount: number;
  created_at: string;
}

export interface CustomQuiz {
  id: string;
  family_id: string;
  quiz_date: string;
  question: string;
  options: string[];
  correct_index: number;
  hint?: string | null;
  reward_amount: number;
  created_at: string;
}

export interface SessionData {
  role: UserRole;
  userId: string;
  userName: string;
  familyId: string;
  familyName: string;
  familyCode: string;
  userTheme?: string;
  lastActiveAt?: number;
}
