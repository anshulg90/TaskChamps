import AsyncStorage from '@react-native-async-storage/async-storage';
import { SessionData } from '@/types/database';

const SESSION_KEY = 'tc_active_session_v1';
const LAST_CODE_KEY = 'tc_last_family_code_v1';

/** Auto-logout timeout for Parent sessions (1 hour). */
export const PARENT_AUTO_LOGOUT_MS = 60 * 60 * 1000;

export async function loadSession(): Promise<SessionData | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionData;
    if (!parsed.familyId || !parsed.userId || !parsed.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveSession(session: SessionData): Promise<void> {
  const withTimestamp: SessionData = {
    ...session,
    lastActiveAt: session.lastActiveAt ?? Date.now(),
  };
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(withTimestamp));
  if (session.familyCode) {
    await AsyncStorage.setItem(LAST_CODE_KEY, session.familyCode.toUpperCase());
  }
}

export async function touchParentActivity(session: SessionData): Promise<SessionData> {
  if (session.role !== 'parent') return session;
  const updated: SessionData = { ...session, lastActiveAt: Date.now() };
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(updated));
  return updated;
}

export function isParentSessionExpired(session: SessionData | null): boolean {
  if (!session || session.role !== 'parent') return false;
  if (!session.lastActiveAt) return false;
  return Date.now() - session.lastActiveAt >= PARENT_AUTO_LOGOUT_MS;
}

export async function clearSession(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_KEY);
}

export async function getSavedFamilyCode(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(LAST_CODE_KEY)) || '';
  } catch {
    return '';
  }
}

export function generateFamilyCode(familyName: string): string {
  const letters = familyName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2) || 'TC';
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `${letters}${digits}`;
}

export function generateRecoveryCode(): string {
  const part1 = Math.floor(1000 + Math.random() * 9000);
  const part2 = Math.floor(1000 + Math.random() * 9000);
  return `RC-${part1}-${part2}`;
}
