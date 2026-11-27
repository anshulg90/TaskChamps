export type ThemeId =
  | 'lavender'
  | 'ocean'
  | 'strawberry'
  | 'mint'
  | 'sunny'
  | 'indigo'
  | 'teal';

export interface ThemePalette {
  id: ThemeId;
  label: string;
  emoji: string;
  bg: string;
  card: string;
  cardSoft: string;
  border: string;
  primary: string;
  primaryLight: string;
  primarySoft: string;
  dark: string;
  muted: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  danger: string;
  dangerBg: string;
  orange: string;
  orangeBg: string;
}

const SHARED_SEMANTIC = {
  card: '#FFFFFF',
  dark: '#17124D',
  muted: '#77759A',
  success: '#16A66A',
  successBg: '#E8F8F0',
  warning: '#D97706',
  warningBg: '#FEF3C7',
  danger: '#D94B6A',
  dangerBg: '#FFF0F5',
  orange: '#FF6B2C',
  orangeBg: '#FFF7ED',
};

export const THEME_OPTIONS: ThemePalette[] = [
  {
    id: 'lavender',
    label: 'Lavender',
    emoji: '💜',
    bg: '#F6F4FF',
    cardSoft: '#FAF8FF',
    border: '#E7E2FF',
    primary: '#7657E8',
    primaryLight: '#F1EEFF',
    primarySoft: '#8B6FF5',
    ...SHARED_SEMANTIC,
  },
  {
    id: 'ocean',
    label: 'Ocean Blue',
    emoji: '💙',
    bg: '#F0F9FF',
    cardSoft: '#F8FCFF',
    border: '#BAE6FD',
    primary: '#0284C7',
    primaryLight: '#E0F2FE',
    primarySoft: '#38BDF8',
    ...SHARED_SEMANTIC,
  },
  {
    id: 'strawberry',
    label: 'Strawberry',
    emoji: '💖',
    bg: '#FDF2F8',
    cardSoft: '#FFF7FB',
    border: '#FBCFE8',
    primary: '#E11D74',
    primaryLight: '#FCE7F3',
    primarySoft: '#F472B6',
    ...SHARED_SEMANTIC,
  },
  {
    id: 'mint',
    label: 'Jungle Mint',
    emoji: '💚',
    bg: '#ECFDF5',
    cardSoft: '#F5FEF9',
    border: '#A7F3D0',
    primary: '#059669',
    primaryLight: '#D1FAE5',
    primarySoft: '#34D399',
    ...SHARED_SEMANTIC,
  },
  {
    id: 'sunny',
    label: 'Sunny Orange',
    emoji: '🧡',
    bg: '#FFF7ED',
    cardSoft: '#FFFBF5',
    border: '#FED7AA',
    primary: '#EA580C',
    primaryLight: '#FFEDD5',
    primarySoft: '#FB923C',
    ...SHARED_SEMANTIC,
  },
  {
    id: 'indigo',
    label: 'Cosmic Indigo',
    emoji: '🌌',
    bg: '#EEF2FF',
    cardSoft: '#F7F9FF',
    border: '#C7D2FE',
    primary: '#4F46E5',
    primaryLight: '#E0E7FF',
    primarySoft: '#818CF8',
    ...SHARED_SEMANTIC,
  },
  {
    id: 'teal',
    label: 'Tropical Teal',
    emoji: '🦚',
    bg: '#F0FDFA',
    cardSoft: '#F7FFFE',
    border: '#99F6E4',
    primary: '#0D9488',
    primaryLight: '#CCFBF1',
    primarySoft: '#2DD4BF',
    ...SHARED_SEMANTIC,
  },
];

export const COLORS = THEME_OPTIONS[0];

export function getTheme(themeId?: string | null): ThemePalette {
  return THEME_OPTIONS.find((t) => t.id === themeId) || THEME_OPTIONS[0];
}
