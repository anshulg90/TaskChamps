import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { getCurrentIndiaDate } from '@/lib/dates';
import { approveGoalClaim, reopenGoalClaim } from '@/lib/goals';
import { resolveTaskEmoji, TASK_ICON_OPTIONS } from '@/lib/icons';
import {
  requestReminderPermissions,
  sendInstantLocalAlert,
} from '@/lib/notifications';
import { awardStreakBonusIfEligible, checkAndCalculateStreak } from '@/lib/streak';
import { COLORS, getTheme } from '@/lib/theme';
import { DailyTask, Profile, SavingsGoal, SessionData, Transaction } from '@/types/database';

interface ParentDashboardScreenProps {
  session: SessionData;
  onWalletUpdated?: () => void;
}

export function ParentDashboardScreen({
  session,
  onWalletUpdated,
}: ParentDashboardScreenProps) {
  const theme = getTheme(session.userTheme);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [children, setChildren] = useState<Profile[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('all');

  const [pendingTasks, setPendingTasks] = useState<DailyTask[]>([]);
  const [claimedGoals, setClaimedGoals] = useState<SavingsGoal[]>([]);
  const [todayEarned, setTodayEarned] = useState(0);
  const [balance, setBalance] = useState(0);
  const [streak, setStreak] = useState(0);
  const [weeklyData, setWeeklyData] = useState<{ day: string; amount: number }[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const seenPendingIdsRef = useRef<Set<string>>(new Set());
  const seenGoalIdsRef = useRef<Set<string>>(new Set());
  const initialAlertsReadyRef = useRef<boolean>(false);

  // Flash Task Modal
  const [flashOpen, setFlashOpen] = useState(false);
  const [flashChildId, setFlashChildId] = useState('');
  const [flashName, setFlashName] = useState('');
  const [flashReward, setFlashReward] = useState('10');
  const [flashMinutes, setFlashMinutes] = useState(60);
  const [flashIcon, setFlashIcon] = useState('star');
  const [flashBusy, setFlashBusy] = useState(false);

  // Reject Reason Modal
  const [rejectingTask, setRejectingTask] = useState<DailyTask | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);

  const loadDashboard = useCallback(
    async (showSpinner = true, filterChild = selectedChildId) => {
      if (showSpinner) setLoading(true);
      try {
        const { data: childRows } = await supabase
          .from('profiles')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('role', 'child')
          .order('created_at', { ascending: true });

        const childList = (childRows as Profile[]) || [];
        setChildren(childList);
        if (!flashChildId && childList.length > 0) {
          setFlashChildId(childList[0].id);
        }

        // Pending approvals
        let pQuery = supabase
          .from('daily_tasks')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('status', 'completed')
          .order('completed_at', { ascending: false });
        if (filterChild !== 'all') {
          pQuery = pQuery.eq('child_id', filterChild);
        }
        const { data: pendingRows } = await pQuery;
        const pList = (pendingRows as DailyTask[]) || [];
        setPendingTasks(pList);

        // Claimed savings goals waiting for parent approval
        let gQuery = supabase
          .from('savings_goals')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('status', 'claimed')
          .order('claimed_at', { ascending: false });
        if (filterChild !== 'all') {
          gQuery = gQuery.eq('child_id', filterChild);
        }
        const { data: goalRows } = await gQuery;
        const gList = (goalRows as SavingsGoal[]) || [];
        setClaimedGoals(gList);

        // Live alert on brand new completed tasks or goal claims
        const cMap: Record<string, string> = {};
        childList.forEach((c) => {
          cMap[c.id] = c.name;
        });

        if (!initialAlertsReadyRef.current) {
          pList.forEach((t) => seenPendingIdsRef.current.add(t.id));
          gList.forEach((g) => seenGoalIdsRef.current.add(g.id));
          initialAlertsReadyRef.current = true;
        } else {
          const newTasks = pList.filter((t) => !seenPendingIdsRef.current.has(t.id));
          if (newTasks.length > 0) {
            newTasks.forEach((t) => seenPendingIdsRef.current.add(t.id));
            const latest = newTasks[0];
            const childWho = cMap[latest.child_id] || 'Child';
            const title = `🔔 ${childWho} completed a task!`;
            const body = `"${latest.task_name_snapshot}" is waiting for approval.`;
            setToast(`${title} ${body}`);
            setTimeout(() => setToast(null), 4000);
            void sendInstantLocalAlert(title, body);
          }

          const newGoals = gList.filter((g) => !seenGoalIdsRef.current.has(g.id));
          if (newGoals.length > 0) {
            newGoals.forEach((g) => seenGoalIdsRef.current.add(g.id));
            const latestG = newGoals[0];
            const childWho = cMap[latestG.child_id] || 'Child';
            const title = `🎁 ${childWho} reached a Savings Goal!`;
            const body = `Claim request for "${latestG.name}" (₹${latestG.target_amount}).`;
            setToast(`${title} ${body}`);
            setTimeout(() => setToast(null), 4500);
            void sendInstantLocalAlert(title, body);
          }
        }

        // Streak
        const streakTarget =
          filterChild !== 'all' ? filterChild : childList[0]?.id;
        if (streakTarget) {
          const sInfo = await checkAndCalculateStreak(supabase, streakTarget);
          setStreak(sInfo.currentStreak);
        } else {
          setStreak(0);
        }

        // Transactions
        let txQuery = supabase
          .from('transactions')
          .select('*')
          .eq('family_id', session.familyId);
        if (filterChild !== 'all') {
          txQuery = txQuery.eq('child_id', filterChild);
        }
        const { data: txRows } = await txQuery;

        let tEarned = 0;
        let totalE = 0;
        let totalS = 0;
        const daysMap: Record<string, number> = {
          Mon: 0,
          Tue: 0,
          Wed: 0,
          Thu: 0,
          Fri: 0,
          Sat: 0,
          Sun: 0,
        };

        ((txRows as Transaction[]) || []).forEach((t) => {
          const amt = Number(t.amount);
          if (t.type === 'earning') {
            totalE += amt;
            if (new Date(t.created_at).toDateString() === new Date().toDateString()) {
              tEarned += amt;
            }
            const dayName = new Date(t.created_at).toLocaleDateString('en-US', {
              weekday: 'short',
            });
            if (daysMap[dayName] !== undefined) daysMap[dayName] += amt;
          } else if (t.type === 'spending') {
            totalS += amt;
          }
        });

        setTodayEarned(tEarned);
        setBalance(totalE - totalS);
        setWeeklyData(
          Object.keys(daysMap).map((day) => ({ day, amount: daysMap[day] }))
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [flashChildId, selectedChildId, session.familyId]
  );

  useEffect(() => {
    void requestReminderPermissions();
    void loadDashboard(true);
    const channel = supabase
      .channel(`parent_dash_${session.familyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_tasks' }, () => {
        void loadDashboard(false);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'savings_goals' }, () => {
        void loadDashboard(false);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
        void loadDashboard(false);
        onWalletUpdated?.();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadDashboard, onWalletUpdated, session.familyId]);

  const handleApprove = async (task: DailyTask) => {
    setBusyId(task.id);
    setPendingTasks((prev) => prev.filter((t) => t.id !== task.id));

    const { error } = await supabase
      .from('daily_tasks')
      .update({ status: 'approved', approved_at: new Date().toISOString() })
      .eq('id', task.id);

    if (error) {
      Alert.alert('Approval Error', error.message);
      setBusyId(null);
      void loadDashboard(false);
      return;
    }

    await supabase.from('transactions').insert({
      family_id: session.familyId,
      child_id: task.child_id,
      type: 'earning',
      amount: task.reward_amount_snapshot,
      description: task.task_name_snapshot,
      reference_daily_task_id: task.id,
    });

    const streakInfo = await checkAndCalculateStreak(supabase, task.child_id);
    let streakMsg = '';
    if (streakInfo.currentStreak >= 7 && streakInfo.currentStreak % 7 === 0) {
      const awarded = await awardStreakBonusIfEligible(
        supabase,
        session.familyId,
        task.child_id,
        streakInfo.currentStreak
      );
      if (awarded) {
        streakMsg = ` 🔥 +₹5 Streak Bonus!`;
      }
    }

    setBusyId(null);
    onWalletUpdated?.();
    setToast(
      `✅ Approved "${task.task_name_snapshot}" (+₹${task.reward_amount_snapshot})${streakMsg}`
    );
    setTimeout(() => setToast(null), 4000);
    void loadDashboard(false);
  };

  const openRejectModal = (task: DailyTask) => {
    setRejectingTask(task);
    setRejectReason('');
  };

  const handleConfirmReject = async () => {
    if (!rejectingTask) return;
    const target = rejectingTask;
    const finalReason = rejectReason.trim() || 'Please try again nicely!';
    setRejectBusy(true);
    setBusyId(target.id);
    setPendingTasks((prev) => prev.filter((t) => t.id !== target.id));

    const { error } = await supabase
      .from('daily_tasks')
      .update({
        status: 'rejected',
        rejected_at: new Date().toISOString(),
        rejection_reason: finalReason,
      })
      .eq('id', target.id);

    setRejectBusy(false);
    setBusyId(null);
    setRejectingTask(null);
    if (error) {
      Alert.alert('Error', error.message);
      void loadDashboard(false);
    } else {
      setToast(`❌ Sent "${target.task_name_snapshot}" back: ${finalReason}`);
      setTimeout(() => setToast(null), 3000);
    }
  };

  const handleCreateFlashTask = async () => {
    const nameTrim = flashName.trim();
    const reward = parseFloat(flashReward);
    const targetChild = flashChildId || children[0]?.id;

    if (!nameTrim || isNaN(reward) || reward <= 0 || !targetChild) {
      Alert.alert('Missing Info', 'Enter task name, valid ₹ reward, and select a child.');
      return;
    }

    setFlashBusy(true);
    try {
      const { data: createdTask } = await supabase
        .from('tasks')
        .insert({
          family_id: session.familyId,
          child_id: targetChild,
          name: nameTrim,
          description: '⚡ Flash Task',
          reward_amount: reward,
          icon: flashIcon,
          is_active: false,
          is_flash: true,
        })
        .select('id')
        .single();

      const expiresAt = new Date(Date.now() + flashMinutes * 60 * 1000).toISOString();
      const { error } = await supabase.from('daily_tasks').insert({
        family_id: session.familyId,
        child_id: targetChild,
        task_id: createdTask?.id || null,
        task_date: getCurrentIndiaDate(),
        status: 'pending',
        task_name_snapshot: nameTrim,
        reward_amount_snapshot: reward,
        icon: flashIcon,
        is_flash: true,
        expires_at: expiresAt,
      });

      if (error) {
        Alert.alert('Error', error.message);
      } else {
        setFlashName('');
        setFlashOpen(false);
        Alert.alert('⚡ Flash Task Launched!', 'Your child can see it right now.');
        void loadDashboard(false);
      }
    } finally {
      setFlashBusy(false);
    }
  };

  const childMap: Record<string, string> = {};
  children.forEach((c) => {
    childMap[c.id] = c.name;
  });

  const maxWeeklyVal = Math.max(10, ...weeklyData.map((d) => d.amount));

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadDashboard(false);
          }}
        />
      }
    >
      {toast ? (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}

      {/* Family Control Banner */}
      <View style={styles.hubCard}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.hubTitle}>{session.familyName}</Text>
          <Text style={styles.mutedSmall}>
            Family Code: <Text style={[styles.codeBold, { color: theme.primary }]}>{session.familyCode}</Text> •{' '}
            {streak > 0 ? `🔥 ${streak}-Day Streak` : 'Ready to earn!'}
          </Text>
        </View>
        <Pressable
          onPress={() =>
            void Share.share({
              message: `Join our family on Task Champs! Use Family Code: ${session.familyCode}`,
            })
          }
          style={[styles.shareBtn, { backgroundColor: theme.primaryLight }]}
        >
          <Text style={[styles.shareBtnText, { color: theme.primary }]}>Share Code</Text>
        </Pressable>
      </View>

      {/* Child Filter Pills */}
      {children.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => {
                setSelectedChildId('all');
                void loadDashboard(false, 'all');
              }}
              style={[
                styles.filterPill,
                selectedChildId === 'all' && { backgroundColor: theme.primary, borderColor: theme.primary },
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  selectedChildId === 'all' && { color: '#fff' },
                ]}
              >
                All Kids ({children.length})
              </Text>
            </Pressable>
            {children.map((c) => {
              const active = selectedChildId === c.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    setSelectedChildId(c.id);
                    void loadDashboard(false, c.id);
                  }}
                  style={[
                    styles.filterPill,
                    active && { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                >
                  <Text style={[styles.filterText, active && { color: '#fff' }]}>
                    👧 {c.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* Top 3 KPIs */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>TODAY</Text>
          <Text style={[styles.kpiVal, { color: theme.primary }]}>₹{todayEarned}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>PENDING</Text>
          <Text style={[styles.kpiVal, { color: COLORS.warning }]}>
            {pendingTasks.length}
          </Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>BALANCE</Text>
          <Text style={[styles.kpiVal, { color: COLORS.success }]}>₹{balance}</Text>
        </View>
      </View>

      {/* Flash Task Launch Button */}
      <Pressable
        onPress={() => setFlashOpen(true)}
        style={styles.flashLaunchBtn}
      >
        <Text style={styles.flashLaunchText}>⚡ Launch Time-Limited Flash Task</Text>
      </Pressable>

      {/* Goal Claim Requests */}
      {claimedGoals.length > 0 && (
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionTitle}>
            🎁 Goal Claim Requests ({claimedGoals.length})
          </Text>
          {claimedGoals.map((cg) => {
            const busy = busyId === cg.id;
            return (
              <View key={cg.id} style={styles.goalClaimCard}>
                <View style={styles.approvalTop}>
                  <View style={[styles.emojiBox, { backgroundColor: '#DCFCE7' }]}>
                    <Text style={{ fontSize: 20 }}>🎯</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskTitle}>{cg.name}</Text>
                    <Text style={styles.mutedSmall}>
                      {childMap[cg.child_id] || 'Child'} reached 100% • ₹{cg.target_amount}
                    </Text>
                  </View>
                </View>
                <View style={styles.approvalActions}>
                  <Pressable
                    disabled={busy}
                    onPress={() => {
                      void (async () => {
                        setBusyId(cg.id);
                        const { error } = await reopenGoalClaim(supabase, cg.id);
                        setBusyId(null);
                        if (error) Alert.alert('Error', error.message);
                        else void loadDashboard(false);
                      })();
                    }}
                    style={styles.rejectBtn}
                  >
                    <Text style={styles.rejectText}>↩️ Return</Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => {
                      void (async () => {
                        setBusyId(cg.id);
                        const { error } = await approveGoalClaim(supabase, session.familyId, cg);
                        setBusyId(null);
                        if (error) {
                          Alert.alert('Error', error.message);
                          return;
                        }
                        onWalletUpdated?.();
                        setToast(`🎁 Approved "${cg.name}"! ₹${cg.target_amount} deducted.`);
                        setTimeout(() => setToast(null), 4000);
                        void loadDashboard(false);
                      })();
                    }}
                    style={styles.approveBtn}
                  >
                    <Text style={styles.approveText}>
                      Approve & Deduct ₹{cg.target_amount}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Pending Approvals */}
      <View style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>
            Pending Approvals ({pendingTasks.length})
          </Text>
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.primary} />
        ) : pendingTasks.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={{ fontSize: 26 }}>🎉</Text>
            <Text style={styles.taskTitle}>No pending approvals!</Text>
            <Text style={styles.mutedSmall}>
              Completed tasks from your children appear here automatically.
            </Text>
          </View>
        ) : (
          pendingTasks.map((pt) => {
            const { emoji, bg } = resolveTaskEmoji(pt.task_name_snapshot, pt.icon);
            const busy = busyId === pt.id;
            return (
              <View key={pt.id} style={styles.approvalCard}>
                <View style={styles.approvalTop}>
                  <View style={[styles.emojiBox, { backgroundColor: bg }]}>
                    <Text style={{ fontSize: 20 }}>{emoji}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.taskTitle}>{pt.task_name_snapshot}</Text>
                    <Text style={styles.mutedSmall}>
                      {childMap[pt.child_id] || 'Child'} • {pt.task_date} • ₹
                      {pt.reward_amount_snapshot}
                    </Text>
                  </View>
                </View>

                <View style={styles.approvalActions}>
                  <Pressable
                    disabled={busy}
                    onPress={() => openRejectModal(pt)}
                    style={styles.rejectBtn}
                  >
                    <Text style={styles.rejectText}>Reject</Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleApprove(pt)}
                    style={styles.approveBtn}
                  >
                    <Text style={styles.approveText}>
                      Approve (+₹{pt.reward_amount_snapshot})
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Weekly Earnings Chart */}
      <View style={styles.chartCard}>
        <Text style={styles.sectionTitle}>Weekly Earnings Chart</Text>
        <View style={styles.barsRow}>
          {weeklyData.map((d) => {
            const hPct = Math.max(8, Math.round((d.amount / maxWeeklyVal) * 100));
            return (
              <View key={d.day} style={styles.barCol}>
                <Text style={styles.barAmt}>₹{d.amount}</Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { height: `${hPct}%` }]} />
                </View>
                <Text style={styles.barDay}>{d.day}</Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Flash Task Modal */}
      <Modal visible={flashOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>⚡ Launch Flash Task</Text>

            {children.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {children.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setFlashChildId(c.id)}
                      style={[
                        styles.filterPill,
                        (flashChildId || children[0]?.id) === c.id && {
                          backgroundColor: theme.primary,
                          borderColor: theme.primary,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterText,
                          (flashChildId || children[0]?.id) === c.id && {
                            color: '#fff',
                          },
                        ]}
                      >
                        {c.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            )}

            <TextInput
              value={flashName}
              onChangeText={setFlashName}
              placeholder="Mission (e.g. Clean study desk now)"
              style={styles.input}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput
                value={flashReward}
                onChangeText={setFlashReward}
                keyboardType="decimal-pad"
                placeholder="Bonus ₹"
                style={[styles.input, { flex: 1 }]}
              />
              <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
                {[15, 30, 60].map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => setFlashMinutes(m)}
                    style={[
                      styles.timeBtn,
                      flashMinutes === m && { backgroundColor: COLORS.orange },
                    ]}
                  >
                    <Text
                      style={[
                        styles.timeBtnText,
                        flashMinutes === m && { color: '#fff' },
                      ]}
                    >
                      {m}m
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {TASK_ICON_OPTIONS.map((opt) => (
                  <Pressable
                    key={opt.key}
                    onPress={() => setFlashIcon(opt.key)}
                    style={[
                      styles.iconPick,
                      flashIcon === opt.key && {
                        borderColor: COLORS.primary,
                        backgroundColor: COLORS.primaryLight,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 20 }}>{opt.emoji}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setFlashOpen(false)}
                style={[styles.modalBtn, { backgroundColor: COLORS.primaryLight }]}
              >
                <Text style={{ color: COLORS.primary, fontWeight: '800' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={flashBusy}
                onPress={() => void handleCreateFlashTask()}
                style={[styles.modalBtn, { backgroundColor: COLORS.orange }]}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  {flashBusy ? 'Launching...' : 'Launch ⚡'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Reject Reason Modal */}
      <Modal visible={Boolean(rejectingTask)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>❌ Reject "{rejectingTask?.task_name_snapshot}"</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {['Incomplete', 'Needs neatness', 'Try again nicely'].map((preset) => (
                <Pressable
                  key={preset}
                  onPress={() => setRejectReason(preset)}
                  style={[
                    styles.chipPill,
                    rejectReason === preset && { backgroundColor: COLORS.dangerBg, borderColor: COLORS.danger },
                  ]}
                >
                  <Text style={styles.chipText}>{preset}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="Optional reason for child (e.g. Please tidy toys too)"
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setRejectingTask(null)}
                style={[styles.modalBtn, { backgroundColor: theme.primaryLight }]}
              >
                <Text style={{ color: theme.primary, fontWeight: '800' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={rejectBusy}
                onPress={() => void handleConfirmReject()}
                style={[styles.modalBtn, { backgroundColor: COLORS.danger }]}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  {rejectBusy ? 'Sending...' : 'Send Back'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F1F5F9' },
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  toast: { backgroundColor: COLORS.dark, borderRadius: 16, padding: 12 },
  toastText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  hubCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  hubTitle: { fontSize: 18, fontWeight: '800', color: COLORS.dark },
  codeBold: { fontWeight: '900', color: COLORS.primary },
  mutedSmall: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  shareBtn: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  shareBtnText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  filterPill: {
    backgroundColor: '#fff',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  filterText: { fontSize: 12, fontWeight: '800', color: COLORS.dark },
  kpiRow: { flexDirection: 'row', gap: 10 },
  kpiCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  kpiLabel: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  kpiVal: { fontSize: 22, fontWeight: '900' },
  flashLaunchBtn: {
    backgroundColor: COLORS.orange,
    borderRadius: 18,
    paddingVertical: 13,
    alignItems: 'center',
  },
  flashLaunchText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.dark },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  approvalCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  goalClaimCard: {
    backgroundColor: '#ECFDF5',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    gap: 12,
  },
  approvalTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emojiBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  approvalActions: { flexDirection: 'row', gap: 8 },
  rejectBtn: {
    flex: 1,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  rejectText: { color: COLORS.danger, fontSize: 12, fontWeight: '800' },
  approveBtn: {
    flex: 2,
    backgroundColor: COLORS.success,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  approveText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  chartCard: {
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 130,
    gap: 8,
    paddingTop: 12,
  },
  barCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: 4 },
  barAmt: { fontSize: 10, fontWeight: '800', color: COLORS.dark },
  barTrack: {
    width: '75%',
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    justifyContent: 'flex-end',
    padding: 2,
  },
  barFill: { width: '100%', backgroundColor: COLORS.primary, borderRadius: 8 },
  barDay: { fontSize: 10, fontWeight: '700', color: COLORS.muted },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.dark },
  input: {
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.dark,
  },
  timeBtn: {
    flex: 1,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  iconPick: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  chipPill: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.cardSoft,
    borderRadius: 99,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.dark },
});
