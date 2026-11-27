export interface TaskIconOption {
  key: string;
  label: string;
  emoji: string;
  bg: string;
}

export const TASK_ICON_OPTIONS: TaskIconOption[] = [
  { key: 'brush', label: 'Brush', emoji: '🪥', bg: '#E0F7FA' },
  { key: 'book', label: 'Homework', emoji: '📚', bg: '#EDE9FE' },
  { key: 'clean', label: 'Clean', emoji: '🧹', bg: '#FEF3C7' },
  { key: 'read', label: 'Read', emoji: '📖', bg: '#DCFCE7' },
  { key: 'food', label: 'Meal', emoji: '🥗', bg: '#FFE4E6' },
  { key: 'sleep', label: 'Sleep', emoji: '🌙', bg: '#E0E7FF' },
  { key: 'water', label: 'Water', emoji: '💧', bg: '#E0F2FE' },
  { key: 'sport', label: 'Exercise', emoji: '⚽', bg: '#DCFCE7' },
  { key: 'art', label: 'Drawing', emoji: '🎨', bg: '#FCE7F3' },
  { key: 'star', label: 'Special', emoji: '⭐', bg: '#FEF9C3' },
];

export function resolveTaskEmoji(taskName: string, iconKey?: string | null): { emoji: string; bg: string } {
  if (iconKey) {
    const found = TASK_ICON_OPTIONS.find((o) => o.key === iconKey);
    if (found) return { emoji: found.emoji, bg: found.bg };
  }
  const lower = taskName.toLowerCase();
  if (lower.includes('brush') || lower.includes('teeth')) return { emoji: '🪥', bg: '#E0F7FA' };
  if (lower.includes('homework') || lower.includes('study') || lower.includes('school')) return { emoji: '📚', bg: '#EDE9FE' };
  if (lower.includes('clean') || lower.includes('toy') || lower.includes('room')) return { emoji: '🧹', bg: '#FEF3C7' };
  if (lower.includes('read') || lower.includes('story')) return { emoji: '📖', bg: '#DCFCE7' };
  if (lower.includes('meal') || lower.includes('eat') || lower.includes('fruit') || lower.includes('milk')) return { emoji: '🥗', bg: '#FFE4E6' };
  if (lower.includes('sleep') || lower.includes('bed')) return { emoji: '🌙', bg: '#E0E7FF' };
  if (lower.includes('water')) return { emoji: '💧', bg: '#E0F2FE' };
  return { emoji: '✨', bg: '#F1EEFF' };
}
