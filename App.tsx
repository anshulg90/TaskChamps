import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ThemePickerRow } from '@/components/ThemePickerRow';
import {
  clearSession,
  isParentSessionExpired,
  loadSession,
  saveSession,
  touchParentActivity,
} from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { COLORS, getTheme, ThemeId } from '@/lib/theme';
import { AuthScreen } from '@/screens/AuthScreen';
import { ChildTodayScreen } from '@/screens/ChildTodayScreen';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { MoneyScreen } from '@/screens/MoneyScreen';
import { ParentDashboardScreen } from '@/screens/ParentDashboardScreen';
import { QuizScreen } from '@/screens/QuizScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { TasksScreen } from '@/screens/TasksScreen';
import { SessionData } from '@/types/database';

type ChildTab = 'today' | 'quiz' | 'money' | 'history';
type ParentTab = 'home' | 'tasks' | 'quiz' | 'money' | 'settings';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<SessionData | null>(null);
  const [childTab, setChildTab] = useState<ChildTab>('today');
  const [parentTab, setParentTab] = useState<ParentTab>('home');
  const [headerBalance, setHeaderBalance] = useState<number>(0);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const lastTouchWriteRef = useRef<number>(0);

  const activeTheme = getTheme(session?.userTheme);

  const handleLogout = useCallback(async (expiredNotice = false) => {
    await clearSession();
    setSession(null);
    setChildTab('today');
    setParentTab('home');
    if (expiredNotice) {
      Alert.alert(
        '🔒 Auto Logged Out',
        'Parent session automatically logged out after 1 hour of inactivity for security.'
      );
    }
  }, []);

  const recordParentActivity = useCallback(() => {
    if (!session || session.role !== 'parent') return;
    const now = Date.now();
    if (now - lastTouchWriteRef.current < 15000) return;
    lastTouchWriteRef.current = now;
    void touchParentActivity(session).then((updated) => {
      setSession((prev) => (prev ? { ...prev, lastActiveAt: updated.lastActiveAt } : prev));
    });
  }, [session]);

  const fetchHeaderBalance = useCallback(async (s: SessionData | null) => {
    if (!s) return;
    let q = supabase
      .from('transactions')
      .select('amount, type')
      .eq('family_id', s.familyId);
    if (s.role === 'child') {
      q = q.eq('child_id', s.userId);
    }
    const { data } = await q;
    if (data) {
      let earned = 0;
      let spent = 0;
      data.forEach((t: any) => {
        const amt = Number(t.amount);
        if (t.type === 'earning') earned += amt;
        if (t.type === 'spending') spent += amt;
      });
      setHeaderBalance(earned - spent);
    }
  }, []);

  useEffect(() => {
    void loadSession().then(async (s) => {
      if (s && isParentSessionExpired(s)) {
        await clearSession();
        setSession(null);
        setBooting(false);
        Alert.alert(
          '🔒 Session Expired',
          'Parent account auto-logged out after 1 hour of inactivity.'
        );
        return;
      }

      if (s) {
        // Sync latest profile theme/name and family name
        const [{ data: prof }, { data: fam }] = await Promise.all([
          supabase.from('profiles').select('theme, name').eq('id', s.userId).single(),
          supabase.from('families').select('name').eq('id', s.familyId).single(),
        ]);
        const synced: SessionData = {
          ...s,
          userName: prof?.name || s.userName,
          userTheme: prof?.theme || s.userTheme || 'lavender',
          familyName: fam?.name || s.familyName,
          lastActiveAt: s.role === 'parent' ? Date.now() : s.lastActiveAt,
        };
        await saveSession(synced);
        setSession(synced);
        setBooting(false);
        void fetchHeaderBalance(synced);
        return;
      }
      setSession(s);
      setBooting(false);
      void fetchHeaderBalance(s);
    });
  }, [fetchHeaderBalance]);

  // Enforce 1-hour parent auto-logout on foreground resume and periodic timer
  useEffect(() => {
    if (!session || session.role !== 'parent') return;

    const checkExpiry = async () => {
      const latest = await loadSession();
      if (isParentSessionExpired(latest || session)) {
        void handleLogout(true);
      }
    };

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkExpiry();
      }
    });
    const timer = setInterval(() => {
      void checkExpiry();
    }, 30000);

    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [handleLogout, session]);

  const handleSelectOwnTheme = async (themeId: ThemeId) => {
    if (!session) return;
    const { error } = await supabase
      .from('profiles')
      .update({ theme: themeId, updated_at: new Date().toISOString() })
      .eq('id', session.userId);
    if (error) {
      Alert.alert('Theme Error', error.message);
      return;
    }
    const updated = { ...session, userTheme: themeId };
    await saveSession(updated);
    setSession(updated);
    setThemeModalOpen(false);
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar barStyle="dark-content" />

        {booting ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : !session ? (
          <AuthScreen
            onLoginSuccess={(s) => {
              setSession(s);
              setChildTab('today');
              setParentTab('home');
              void fetchHeaderBalance(s);
            }}
          />
        ) : (
          <View style={styles.appShell} onTouchStart={recordParentActivity}>
            {/* Top Header */}
            <View style={[styles.topHeader, { borderBottomColor: activeTheme.primaryLight }]}>
              <View style={styles.brandLeft}>
                <Image
                  source={require('./assets/logo.png')}
                  style={styles.headerLogo}
                />
                <View>
                  <Text style={styles.headerTitle}>Task Champs</Text>
                  <Text style={[styles.headerSub, { color: activeTheme.primary }]}>
                    {session.userName} • {session.familyName}
                  </Text>
                </View>
              </View>

              <View style={styles.headerRight}>
                <Pressable
                  onPress={() => setThemeModalOpen(true)}
                  style={[styles.themeIconBtn, { backgroundColor: activeTheme.primaryLight }]}
                >
                  <Text style={{ fontSize: 15 }}>{activeTheme.emoji}</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    session.role === 'child'
                      ? setChildTab('money')
                      : setParentTab('money')
                  }
                  style={styles.walletPill}
                >
                  <Text style={styles.walletPillText}>💰 ₹{headerBalance}</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleLogout()}
                  style={styles.logoutIconBtn}
                >
                  <Text style={styles.logoutIconText}>⎋</Text>
                </Pressable>
              </View>
            </View>

            {/* Screen Body */}
            <View style={styles.body}>
              {session.role === 'child' ? (
                <>
                  {childTab === 'today' && (
                    <ChildTodayScreen
                      session={session}
                      onWalletUpdated={() => void fetchHeaderBalance(session)}
                    />
                  )}
                  {childTab === 'quiz' && (
                    <QuizScreen
                      session={session}
                      onWalletUpdated={() => void fetchHeaderBalance(session)}
                    />
                  )}
                  {childTab === 'money' && (
                    <MoneyScreen
                      session={session}
                      onWalletUpdated={() => void fetchHeaderBalance(session)}
                    />
                  )}
                  {childTab === 'history' && <HistoryScreen session={session} />}
                </>
              ) : (
                <>
                  {parentTab === 'home' && (
                    <ParentDashboardScreen
                      session={session}
                      onWalletUpdated={() => void fetchHeaderBalance(session)}
                    />
                  )}
                  {parentTab === 'tasks' && <TasksScreen session={session} />}
                  {parentTab === 'quiz' && (
                    <QuizScreen
                      session={session}
                      onWalletUpdated={() => void fetchHeaderBalance(session)}
                    />
                  )}
                  {parentTab === 'money' && (
                    <MoneyScreen
                      session={session}
                      onWalletUpdated={() => void fetchHeaderBalance(session)}
                    />
                  )}
                  {parentTab === 'settings' && (
                    <SettingsScreen
                      session={session}
                      onSessionUpdate={(updated) => setSession(updated)}
                      onLogout={() => void handleLogout()}
                    />
                  )}
                </>
              )}
            </View>

            {/* Bottom Tab Bar (Uniform clean light style for both Child & Parent) */}
            {session.role === 'child' ? (
              <View style={[styles.bottomNav, { borderTopColor: activeTheme.primaryLight }]}>
                {(
                  [
                    { key: 'today', icon: '🏠', label: 'Today' },
                    { key: 'quiz', icon: '🧠', label: 'Quiz' },
                    { key: 'money', icon: '👛', label: 'Money' },
                    { key: 'history', icon: '📜', label: 'History' },
                  ] as const
                ).map((t) => {
                  const active = childTab === t.key;
                  return (
                    <Pressable
                      key={t.key}
                      onPress={() => setChildTab(t.key)}
                      style={[
                        styles.navItem,
                        active && { backgroundColor: activeTheme.primaryLight },
                      ]}
                    >
                      <Text style={{ fontSize: 18 }}>{t.icon}</Text>
                      <Text
                        style={[
                          styles.navLabel,
                          active && { color: activeTheme.primary },
                        ]}
                      >
                        {t.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={[styles.bottomNav, { borderTopColor: activeTheme.primaryLight }]}>
                {(
                  [
                    { key: 'home', icon: '🏠', label: 'Home' },
                    { key: 'tasks', icon: '✅', label: 'Tasks' },
                    { key: 'quiz', icon: '🧠', label: 'Quiz' },
                    { key: 'money', icon: '👛', label: 'Money' },
                    { key: 'settings', icon: '⚙️', label: 'Family' },
                  ] as const
                ).map((t) => {
                  const active = parentTab === t.key;
                  return (
                    <Pressable
                      key={t.key}
                      onPress={() => setParentTab(t.key)}
                      style={[
                        styles.navItem,
                        active && { backgroundColor: activeTheme.primaryLight },
                      ]}
                    >
                      <Text style={{ fontSize: 18 }}>{t.icon}</Text>
                      <Text
                        style={[
                          styles.navLabel,
                          active && { color: activeTheme.primary },
                        ]}
                      >
                        {t.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Quick Member Theme Modal (7 Colors) */}
            <Modal visible={themeModalOpen} transparent animationType="fade">
              <View style={styles.modalBackdrop}>
                <View style={styles.themeModalCard}>
                  <Text style={styles.themeModalTitle}>
                    🎨 Pick {session.userName}&apos;s Theme
                  </Text>
                  <Text style={styles.themeModalSub}>
                    Har member apni pasand ka color rakh sakta hai!
                  </Text>
                  <ThemePickerRow
                    selectedTheme={session.userTheme}
                    onSelect={(id) => void handleSelectOwnTheme(id)}
                  />
                  <Pressable
                    onPress={() => setThemeModalOpen(false)}
                    style={[styles.themeCloseBtn, { backgroundColor: activeTheme.primaryLight }]}
                  >
                    <Text style={{ color: activeTheme.primary, fontWeight: '800' }}>Close</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  appShell: { flex: 1 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.primaryLight,
  },
  brandLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  headerLogo: { width: 38, height: 38, borderRadius: 19 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  headerSub: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  walletPill: {
    backgroundColor: COLORS.success,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  walletPillText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  logoutIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  themeModalCard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 18,
    gap: 12,
  },
  themeModalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  themeModalSub: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  themeCloseBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  logoutIconText: { fontSize: 16, color: COLORS.muted, fontWeight: '800' },
  body: { flex: 1 },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: COLORS.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 4,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 14,
    gap: 2,
  },
  navItemActive: { backgroundColor: COLORS.primaryLight },
  navLabel: { fontSize: 11, fontWeight: '800', color: COLORS.muted },
});
