import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { getCountdownText, getCurrentIndiaDate } from '@/lib/dates';
import { resolveTaskEmoji } from '@/lib/icons';
import {
  cancelDailyTaskReminder,
  getSavedReminderConfig,
  ReminderConfig,
  scheduleDailyTaskReminder,
} from '@/lib/notifications';
import { checkAndCalculateStreak } from '@/lib/streak';
import { COLORS, getTheme } from '@/lib/theme';
import { DailyTask, SessionData, Task } from '@/types/database';

interface ChildTodayScreenProps {
  session: SessionData;
  onWalletUpdated?: () => void;
}

export function ChildTodayScreen({ session, onWalletUpdated }: ChildTodayScreenProps) {
  const theme = getTheme(session.userTheme);
  const indiaDate = getCurrentIndiaDate();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [todayEarned, setTodayEarned] = useState(0);
  const [streakCount, setStreakCount] = useState(0);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reminder, setReminder] = useState<ReminderConfig>({
    enabled: false,
    hour: 19,
    minute: 0,
  });

  useEffect(() => {
    void getSavedReminderConfig().then(setReminder);
  }, []);

  const handleSetReminder = async (hour: number | null) => {
    if (hour === null) {
      await cancelDailyTaskReminder();
      setReminder({ enabled: false, hour: 19, minute: 0 });
      setToast('🔕 Daily reminder turned off.');
      setTimeout(() => setToast(null), 2500);
      return;
    }
    const res = await scheduleDailyTaskReminder(hour, 0, session.userName);
    if (!res.ok) {
      Alert.alert('Notification Permission', res.reason || 'Could not enable reminder.');
      return;
    }
    setReminder({ enabled: true, hour, minute: 0 });
    const label = hour > 12 ? `${hour - 12}:00 PM` : `${hour}:00 AM`;
    setToast(`🔔 Daily task reminder set for ${label}!`);
    setTimeout(() => setToast(null), 3000);
  };

  const loadData = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLoading(true);
      try {
        const streakInfo = await checkAndCalculateStreak(supabase, session.userId);
        setStreakCount(streakInfo.currentStreak);

        const { data: catTasks } = await supabase
          .from('tasks')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('is_active', true)
          .order('sort_order', { ascending: true });

        const eligibleTemplates = ((catTasks as Task[]) || []).filter(
          (t) => !t.child_id || t.child_id === session.userId
        );

        const { data: existingDaily } = await supabase
          .from('daily_tasks')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('child_id', session.userId)
          .eq('task_date', indiaDate)
          .order('created_at', { ascending: true });

        let currentTasks: DailyTask[] = (existingDaily as DailyTask[]) || [];

        // Sync any newly added active templates for today (even if some tasks already exist)
        const existingTaskIds = new Set(
          currentTasks.map((d) => d.task_id).filter(Boolean)
        );
        const missingTemplates = eligibleTemplates.filter(
          (t) => !t.is_flash && !existingTaskIds.has(t.id)
        );

        if (missingTemplates.length > 0) {
          const rows = missingTemplates.map((t) => ({
            family_id: session.familyId,
            child_id: session.userId,
            task_id: t.id,
            task_date: indiaDate,
            status: 'pending' as const,
            task_name_snapshot: t.name,
            reward_amount_snapshot: Number(t.reward_amount) || 1,
            icon: t.icon || null,
          }));
          const { data: inserted } = await supabase
            .from('daily_tasks')
            .upsert(rows, {
              onConflict: 'child_id,task_id,task_date',
              ignoreDuplicates: true,
            })
            .select();
          if (inserted && inserted.length > 0) {
            currentTasks = [...currentTasks, ...(inserted as DailyTask[])];
          }
        }

        setTasks(currentTasks);

        let earned = 0;
        currentTasks.forEach((d) => {
          if (d.status === 'approved') {
            earned += Number(d.reward_amount_snapshot);
          }
        });

        const { data: txs } = await supabase
          .from('transactions')
          .select('amount, type, description, created_at')
          .eq('family_id', session.familyId)
          .eq('child_id', session.userId);

        if (txs) {
          txs.forEach((tx: any) => {
            const isToday =
              new Date(tx.created_at).toDateString() === new Date().toDateString();
            if (
              tx.type === 'earning' &&
              isToday &&
              (tx.description?.includes('Bonus') ||
                tx.description?.includes('🎁') ||
                tx.description?.includes('Quiz'))
            ) {
              earned += Number(tx.amount);
            }
          });
        }
        setTodayEarned(earned);
      } catch (e: any) {
        Alert.alert('Error', e?.message || 'Failed to load tasks');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [indiaDate, session.familyId, session.userId]
  );

  useEffect(() => {
    void loadData(true);
    const channel = supabase
      .channel(`child_today_${session.userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_tasks' }, () => {
        void loadData(false);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        void loadData(false);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
        void loadData(false);
        onWalletUpdated?.();
      })
      .subscribe();

    const interval = setInterval(() => {
      void loadData(false);
    }, 15000);

    return () => {
      clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [loadData, onWalletUpdated, session.userId]);

  const handleMarkDone = async (task: DailyTask) => {
    setBusyTaskId(task.id);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? { ...t, status: 'completed', completed_at: new Date().toISOString() }
          : t
      )
    );

    const { error } = await supabase
      .from('daily_tasks')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
      })
      .eq('id', task.id);

    setBusyTaskId(null);
    if (error) {
      Alert.alert('Could not update', error.message);
      void loadData(false);
    } else {
      setToast(`🎉 Done! Parent will check "${task.task_name_snapshot}" soon!`);
      setTimeout(() => setToast(null), 3500);
    }
  };

  const completedCount = tasks.filter(
    (t) => t.status === 'completed' || t.status === 'approved'
  ).length;
  const maxDaily = tasks.reduce((sum, t) => sum + Number(t.reward_amount_snapshot), 0) || 10;
  const progressPct = Math.min(100, Math.round((completedCount / (tasks.length || 1)) * 100));

  const flashTasks = tasks.filter((t) => t.is_flash);
  const regularTasks = tasks.filter((t) => !t.is_flash);

  const pendingCount = tasks.filter(
    (t) => t.status === 'pending' || t.status === 'rejected'
  ).length;
  const isEveningReminder = new Date().getHours() >= 17 && pendingCount > 0;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadData(false);
          }}
        />
      }
    >
      {toast ? (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}

      {isEveningReminder && (
        <View style={styles.reminderAlert}>
          <Text style={styles.reminderAlertText}>
            ⏰ Evening Check-in: {pendingCount} task{pendingCount > 1 ? 's' : ''} left to finish today!
          </Text>
        </View>
      )}

      {/* Hero Greeting Card */}
      <View
        style={[
          styles.heroCard,
          { backgroundColor: theme.primaryLight, borderColor: theme.border },
        ]}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.heroTitle}>Good Day, {session.userName} 👋</Text>
          <Text style={styles.heroSub}>Let&apos;s finish today&apos;s tasks!</Text>
        </View>
        <Image
          source={require('../../assets/task-champs-home.png')}
          style={styles.heroImg}
          resizeMode="contain"
        />
      </View>

      {/* Streak Banner */}
      <View style={styles.streakBanner}>
        <View style={styles.streakIconBox}>
          <Text style={{ fontSize: 22 }}>🔥</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.streakTitle}>
            {streakCount > 0 ? `${streakCount}-Day Streak Active!` : '7-Day Streak Bonus!'}
          </Text>
          <Text style={styles.streakSub}>
            Finish all tasks 7 days in a row = +₹5 bonus!
          </Text>
        </View>
        <View style={styles.streakPill}>
          <Text style={styles.streakPillText}>+₹5</Text>
        </View>
      </View>

      {/* Today's Earnings Progress */}
      <View
        style={[
          styles.earningsCard,
          { backgroundColor: theme.cardSoft, borderColor: theme.border },
        ]}
      >
        <View style={styles.rowBetween}>
          <View>
            <Text style={[styles.eyebrow, { color: theme.primary }]}>TODAY&apos;S EARNINGS</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4 }}>
              <Text style={styles.bigAmount}>₹{todayEarned}</Text>
              <Text style={styles.maxSub}>/ ₹{maxDaily} tasks</Text>
            </View>
          </View>
          <View style={[styles.sparkBadge, { backgroundColor: theme.primary }]}>
            <Text style={{ fontSize: 18 }}>✨</Text>
          </View>
        </View>

        <View style={{ gap: 6, marginTop: 8 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.progressLabel}>Completed Tasks</Text>
            <Text style={[styles.progressCount, { color: theme.primary }]}>
              {completedCount} / {tasks.length}
            </Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
            <View
              style={[
                styles.progressFill,
                { width: `${progressPct}%`, backgroundColor: theme.primary },
              ]}
            />
          </View>
        </View>
      </View>

      {/* Flash Tasks */}
      {flashTasks.length > 0 && (
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionTitleOrange}>⚡ FLASH BONUS CHALLENGES</Text>
          {flashTasks.map((task) => {
            const { emoji } = resolveTaskEmoji(task.task_name_snapshot, task.icon);
            const countdown = getCountdownText(task.expires_at);
            return (
              <View key={task.id} style={styles.flashCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.flashBadge}>⚡ BONUS MISSION</Text>
                  {countdown ? (
                    <Text style={styles.countdownBadge}>⏳ {countdown}</Text>
                  ) : null}
                </View>
                <View style={styles.taskRowInner}>
                  <View style={styles.emojiCircleWarm}>
                    <Text style={{ fontSize: 22 }}>{emoji}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskTitle}>{task.task_name_snapshot}</Text>
                    <Text style={styles.flashReward}>+₹{task.reward_amount_snapshot} bonus</Text>
                    {task.status === 'rejected' && task.rejection_reason ? (
                      <Text style={styles.rejectNote}>💬 {task.rejection_reason}</Text>
                    ) : null}
                  </View>
                  {renderTaskButton(task, busyTaskId === task.id, theme.primary, () => void handleMarkDone(task))}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Regular Today's Tasks */}
      <View style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionHeading}>Today&apos;s Tasks</Text>
          <Text style={styles.mutedSmall}>{regularTasks.length} total</Text>
        </View>

        {loading ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator color={theme.primary} />
            <Text style={styles.mutedSmall}>Loading today&apos;s missions...</Text>
          </View>
        ) : regularTasks.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={{ fontSize: 28 }}>✨</Text>
            <Text style={styles.taskTitle}>No tasks assigned yet!</Text>
            <Text style={styles.mutedSmall}>Ask your parent to add daily tasks.</Text>
          </View>
        ) : (
          regularTasks.map((task) => {
            const { emoji, bg } = resolveTaskEmoji(task.task_name_snapshot, task.icon);
            return (
              <View key={task.id} style={[styles.taskCard, { borderColor: theme.primaryLight }]}>
                <View style={[styles.emojiCircle, { backgroundColor: bg }]}>
                  <Text style={{ fontSize: 22 }}>{emoji}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.taskTitle}>{task.task_name_snapshot}</Text>
                  <Text style={styles.rewardText}>₹{task.reward_amount_snapshot} reward</Text>
                  {task.status === 'rejected' && task.rejection_reason ? (
                    <Text style={styles.rejectNote}>💬 {task.rejection_reason}</Text>
                  ) : null}
                </View>
                {renderTaskButton(task, busyTaskId === task.id, theme.primary, () => void handleMarkDone(task))}
              </View>
            );
          })
        )}
      </View>

      {/* Daily Reminder Control Card */}
      <View style={[styles.reminderCard, { borderColor: theme.border }]}>
        <Text style={styles.reminderTitle}>🔔 Daily Task Reminder</Text>
        <Text style={styles.mutedSmall}>
          Get an evening phone alert so you never miss your 7-day streak!
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          {(
            [
              { label: 'Off', hour: null },
              { label: '6 PM', hour: 18 },
              { label: '7 PM', hour: 19 },
              { label: '8 PM', hour: 20 },
            ] as const
          ).map((opt) => {
            const active =
              opt.hour === null
                ? !reminder.enabled
                : reminder.enabled && reminder.hour === opt.hour;
            return (
              <Pressable
                key={opt.label}
                onPress={() => void handleSetReminder(opt.hour)}
                style={[
                  styles.reminderChip,
                  { backgroundColor: active ? theme.primary : theme.primaryLight },
                ]}
              >
                <Text
                  style={[
                    styles.reminderChipText,
                    { color: active ? '#fff' : theme.primary },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

function renderTaskButton(
  task: DailyTask,
  isBusy: boolean,
  primaryColor: string,
  onDone: () => void
) {
  if (task.status === 'pending' || task.status === 'rejected') {
    return (
      <Pressable
        disabled={isBusy}
        onPress={onDone}
        style={[
          styles.doneBtn,
          { backgroundColor: task.status === 'rejected' ? COLORS.danger : primaryColor },
          isBusy && { opacity: 0.6 },
        ]}
      >
        <Text style={styles.doneBtnText}>
          {isBusy ? '...' : task.status === 'rejected' ? 'Retry' : 'Mark Done'}
        </Text>
      </Pressable>
    );
  }
  if (task.status === 'completed') {
    return (
      <View style={styles.waitingBadge}>
        <Text style={styles.waitingText}>⏳ Waiting</Text>
      </View>
    );
  }
  return (
    <View style={styles.earnedBadge}>
      <Text style={styles.earnedText}>✓ Earned</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  toast: {
    backgroundColor: COLORS.dark,
    borderRadius: 16,
    padding: 12,
  },
  toastText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  reminderAlert: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
  },
  reminderAlertText: { color: '#92400E', fontSize: 12, fontWeight: '800' },
  reminderCard: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    gap: 6,
  },
  reminderTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  reminderChip: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  reminderChipText: { fontSize: 12, fontWeight: '800' },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F4F0FF',
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 26,
    padding: 18,
  },
  heroTitle: { fontSize: 21, fontWeight: '800', color: COLORS.dark },
  heroSub: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  heroImg: { width: 84, height: 84 },
  streakBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.orange,
    borderRadius: 22,
    padding: 14,
  },
  streakIconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakTitle: { color: '#fff', fontSize: 14, fontWeight: '800' },
  streakSub: { color: 'rgba(255,255,255,0.92)', fontSize: 11, fontWeight: '600' },
  streakPill: {
    backgroundColor: '#fff',
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  streakPillText: { color: '#EA580C', fontSize: 12, fontWeight: '900' },
  earningsCard: {
    backgroundColor: COLORS.cardSoft,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 24,
    padding: 18,
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.primary,
    letterSpacing: 1.4,
  },
  bigAmount: { fontSize: 34, fontWeight: '900', color: COLORS.dark },
  maxSub: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  sparkBadge: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressLabel: { fontSize: 12, fontWeight: '800', color: COLORS.dark },
  progressCount: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  progressTrack: {
    height: 11,
    backgroundColor: COLORS.border,
    borderRadius: 99,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.primary,
    borderRadius: 99,
  },
  sectionTitleOrange: {
    fontSize: 12,
    fontWeight: '800',
    color: '#EA580C',
    letterSpacing: 0.8,
  },
  flashCard: {
    backgroundColor: '#FFF7E0',
    borderColor: '#F59E0B',
    borderWidth: 1.5,
    borderRadius: 22,
    padding: 14,
    gap: 10,
  },
  flashBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#D97706',
    backgroundColor: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    overflow: 'hidden',
  },
  countdownBadge: { fontSize: 11, fontWeight: '800', color: '#D97706' },
  taskRowInner: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emojiCircleWarm: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: '#FFE8B3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flashReward: { fontSize: 12, fontWeight: '800', color: '#EA580C', marginTop: 2 },
  sectionHeading: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  mutedSmall: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    borderRadius: 20,
    padding: 14,
  },
  emojiCircle: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  rewardText: { fontSize: 12, fontWeight: '700', color: COLORS.success, marginTop: 2 },
  rejectNote: { fontSize: 11, fontWeight: '700', color: COLORS.danger, marginTop: 3 },
  doneBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  doneBtnText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  waitingBadge: {
    backgroundColor: COLORS.warningBg,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  waitingText: { color: COLORS.warning, fontSize: 11, fontWeight: '800' },
  earnedBadge: {
    backgroundColor: COLORS.successBg,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  earnedText: { color: COLORS.success, fontSize: 11, fontWeight: '800' },
});
