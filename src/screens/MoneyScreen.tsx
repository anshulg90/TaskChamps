import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { formatShortTime } from '@/lib/dates';
import { approveGoalClaim, reopenGoalClaim, requestGoalClaim } from '@/lib/goals';
import { COLORS, getTheme } from '@/lib/theme';
import { Profile, SavingsGoal, SessionData, Transaction } from '@/types/database';

interface MoneyScreenProps {
  session: SessionData;
  onWalletUpdated?: () => void;
}

export function MoneyScreen({ session, onWalletUpdated }: MoneyScreenProps) {
  const theme = getTheme(session.userTheme);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [children, setChildren] = useState<Profile[]>([]);
  const [activeChildId, setActiveChildId] = useState<string>(
    session.role === 'child' ? session.userId : ''
  );

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalEarned, setTotalEarned] = useState(0);
  const [totalSpent, setTotalSpent] = useState(0);
  const [goal, setGoal] = useState<SavingsGoal | null>(null);
  const [completedGoals, setCompletedGoals] = useState<SavingsGoal[]>([]);
  const [goalBusy, setGoalBusy] = useState(false);

  // Modals (Parent)
  const [txModalType, setTxModalType] = useState<'earning' | 'spending' | null>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txReason, setTxReason] = useState('');
  const [txBusy, setTxBusy] = useState(false);

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');

  const loadWallet = useCallback(
    async (showSpinner = true, overrideChildId?: string) => {
      if (showSpinner) setLoading(true);
      try {
        let targetId = overrideChildId || activeChildId;

        if (session.role === 'parent') {
          const { data: childList } = await supabase
            .from('profiles')
            .select('*')
            .eq('family_id', session.familyId)
            .eq('role', 'child')
            .order('created_at', { ascending: true });

          const list = (childList as Profile[]) || [];
          setChildren(list);
          if (!targetId && list.length > 0) {
            targetId = list[0].id;
            setActiveChildId(targetId);
          }
        } else {
          targetId = session.userId;
        }

        if (!targetId) {
          setTransactions([]);
          setTotalEarned(0);
          setTotalSpent(0);
          setGoal(null);
          return;
        }

        const { data: txData } = await supabase
          .from('transactions')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('child_id', targetId)
          .order('created_at', { ascending: false });

        const list = (txData as Transaction[]) || [];
        setTransactions(list);
        let earned = 0;
        let spent = 0;
        list.forEach((t) => {
          const amt = Number(t.amount);
          if (t.type === 'earning') earned += amt;
          if (t.type === 'spending') spent += amt;
        });
        setTotalEarned(earned);
        setTotalSpent(spent);

        const { data: goalRows } = await supabase
          .from('savings_goals')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('child_id', targetId)
          .order('created_at', { ascending: false });

        const allGoals = (goalRows as SavingsGoal[]) || [];
        const activeOrClaimed =
          allGoals.find((r) => (r.status || 'active') !== 'completed') || null;
        const doneGoals = allGoals.filter((r) => r.status === 'completed');

        setGoal(activeOrClaimed);
        setCompletedGoals(doneGoals);

        if (activeOrClaimed) {
          setGoalName(activeOrClaimed.name);
          setGoalTarget(String(activeOrClaimed.target_amount));
        } else {
          setGoalName('');
          setGoalTarget('');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeChildId, session.familyId, session.role, session.userId]
  );

  useEffect(() => {
    void loadWallet(true);
  }, [loadWallet]);

  const handleSubmitTx = async () => {
    const amt = parseFloat(txAmount);
    if (isNaN(amt) || amt <= 0) {
      Alert.alert('Invalid Amount', 'Please enter an amount greater than ₹0.');
      return;
    }
    if (!activeChildId) {
      Alert.alert('No Child', 'Please add a child profile in Settings first.');
      return;
    }
    setTxBusy(true);
    const desc =
      txModalType === 'earning'
        ? txReason.trim()
          ? `🎁 Bonus: ${txReason.trim()}`
          : '🎁 Special Bonus Reward'
        : txReason.trim() || 'Spent by child';

    const { error } = await supabase.from('transactions').insert({
      family_id: session.familyId,
      child_id: activeChildId,
      type: txModalType!,
      amount: amt,
      description: desc,
    });

    setTxBusy(false);
    if (error) {
      Alert.alert('Error', error.message);
    } else {
      setTxAmount('');
      setTxReason('');
      setTxModalType(null);
      onWalletUpdated?.();
      await loadWallet(false, activeChildId);
    }
  };

  const handleSaveGoal = async () => {
    if (session.role !== 'child') return;
    const target = parseFloat(goalTarget);
    if (!goalName.trim() || isNaN(target) || target <= 0) {
      Alert.alert('Invalid Goal', 'Please enter a valid goal name and target amount (₹).');
      return;
    }
    setTxBusy(true);

    // Enforce strictly ONE active/claimed savings goal per child at a time
    const { data: existingGoals } = await supabase
      .from('savings_goals')
      .select('id, status')
      .eq('family_id', session.familyId)
      .eq('child_id', session.userId)
      .in('status', ['active', 'claimed'])
      .order('created_at', { ascending: true });

    let error = null;
    if (existingGoals && existingGoals.length > 0) {
      if (existingGoals[0].status === 'claimed') {
        setTxBusy(false);
        Alert.alert('Claim Pending', 'Wait for parent approval before editing this goal.');
        return;
      }
      const keepId = existingGoals[0].id;
      const res = await supabase
        .from('savings_goals')
        .update({
          name: goalName.trim(),
          target_amount: target,
          updated_at: new Date().toISOString(),
        })
        .eq('id', keepId);
      error = res.error;
    } else {
      const res = await supabase.from('savings_goals').insert({
        family_id: session.familyId,
        child_id: session.userId,
        name: goalName.trim(),
        target_amount: target,
        status: 'active',
      });
      error = res.error;
    }

    setTxBusy(false);
    if (error) {
      Alert.alert('Error', error.message);
      return;
    }
    setGoalModalOpen(false);
    await loadWallet(false, session.userId);
  };

  const handleRequestClaim = async () => {
    if (!goal || session.role !== 'child') return;
    if (balance < Number(goal.target_amount)) {
      Alert.alert('Keep Saving!', `You need ₹${Number(goal.target_amount) - balance} more to claim this goal.`);
      return;
    }
    setGoalBusy(true);
    const { error } = await requestGoalClaim(supabase, goal.id);
    setGoalBusy(false);
    if (error) {
      Alert.alert('Could Not Request', error.message);
      return;
    }
    Alert.alert('🎁 Request Sent!', 'Parent will verify and unlock your reward!');
    await loadWallet(false, session.userId);
  };

  const handleParentApproveGoal = async () => {
    if (!goal || session.role !== 'parent') return;
    if (balance < Number(goal.target_amount)) {
      Alert.alert(
        'Insufficient Balance',
        `Wallet balance (₹${balance}) is less than goal target (₹${goal.target_amount}).`
      );
      return;
    }
    setGoalBusy(true);
    const { error } = await approveGoalClaim(supabase, session.familyId, goal);
    setGoalBusy(false);
    if (error) {
      Alert.alert('Approval Failed', error.message);
      return;
    }
    onWalletUpdated?.();
    Alert.alert('🎉 Goal Completed!', `₹${goal.target_amount} deducted from wallet. Child can now set a new goal!`);
    await loadWallet(false, activeChildId);
  };

  const handleParentReopenGoal = async () => {
    if (!goal || session.role !== 'parent') return;
    setGoalBusy(true);
    const { error } = await reopenGoalClaim(supabase, goal.id);
    setGoalBusy(false);
    if (error) {
      Alert.alert('Error', error.message);
      return;
    }
    await loadWallet(false, activeChildId);
  };

  const balance = totalEarned - totalSpent;
  const activeChildName =
    children.find((c) => c.id === activeChildId)?.name || session.userName;
  const targetAmt = goal?.target_amount || 500;
  const goalPct = Math.min(100, Math.max(0, Math.round((balance / targetAmt) * 100)));

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadWallet(false);
          }}
        />
      }
    >
      {/* Header */}
      <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 10 }]}>
        <View style={{ flex: 1, minWidth: 160 }}>
          <Text style={styles.pageTitle} numberOfLines={1}>
            {session.role === 'parent' ? `${activeChildName}'s Wallet 👛` : 'My Wallet 👛'}
          </Text>
          <Text style={styles.mutedSmall} numberOfLines={1}>
            Earnings, bonuses, spendings &amp; goal
          </Text>
        </View>
        {session.role === 'parent' && activeChildId ? (
          <View style={{ flexDirection: 'row', gap: 6, flexShrink: 0 }}>
            <Pressable
              onPress={() => setTxModalType('earning')}
              style={[styles.pillBtn, { backgroundColor: COLORS.success }]}
            >
              <Text style={styles.pillBtnText}>+ Bonus</Text>
            </Pressable>
            <Pressable
              onPress={() => setTxModalType('spending')}
              style={[styles.pillBtn, { backgroundColor: COLORS.danger }]}
            >
              <Text style={styles.pillBtnText}>- Deduct</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Child Switcher for Parent */}
      {session.role === 'parent' && children.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {children.map((c) => {
              const active = c.id === activeChildId;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    setActiveChildId(c.id);
                    void loadWallet(false, c.id);
                  }}
                  style={[
                    styles.childTab,
                    { backgroundColor: active ? theme.primary : theme.primaryLight },
                  ]}
                >
                  <Text style={[styles.childTabText, active && { color: '#fff' }]}>
                    👧 {c.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* Hero Wallet Card */}
      <View style={[styles.walletCard, { backgroundColor: theme.primary }]}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.walletEyebrow}>AVAILABLE BALANCE</Text>
            <Text style={styles.walletBalance}>₹{balance}</Text>
            <Text style={styles.walletSub}>Ready to save or spend!</Text>
          </View>
          <Image
            source={require('../../assets/task-champs-money.png')}
            style={styles.piggyImg}
            resizeMode="contain"
          />
        </View>

        <View style={styles.walletStatsBox}>
          <View style={styles.walletStatHalf}>
            <Text style={styles.statMiniLabel}>TOTAL EARNED</Text>
            <Text style={[styles.statMiniVal, { color: '#62FF9B' }]}>+₹{totalEarned}</Text>
          </View>
          <View style={styles.walletDivider} />
          <View style={[styles.walletStatHalf, { paddingLeft: 12 }]}>
            <Text style={styles.statMiniLabel}>TOTAL SPENT</Text>
            <Text style={[styles.statMiniVal, { color: '#FFB4C0' }]}>-₹{totalSpent}</Text>
          </View>
        </View>
      </View>

      {/* Savings Goal Card (1 active goal at a time; only Child can set/edit/claim) */}
      <View
        style={[
          styles.goalCard,
          goal && balance >= Number(goal.target_amount) && styles.goalCardReady,
        ]}
      >
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.goalEyebrow}>
              {goal?.status === 'claimed'
                ? '🎁 GIFT CLAIM PENDING APPROVAL'
                : '🎯 SAVINGS GOAL (1 ACTIVE GOAL)'}
            </Text>
            <Text style={styles.goalName}>
              {goal ? goal.name : 'No active goal set'}
            </Text>
          </View>
          {session.role === 'child' && (!goal || (goal.status || 'active') === 'active') ? (
            <Pressable
              onPress={() => {
                setGoalName(goal?.name || '');
                setGoalTarget(goal ? String(goal.target_amount) : '');
                setGoalModalOpen(true);
              }}
              style={styles.editGoalBtn}
            >
              <Text style={styles.editGoalText}>
                {goal ? '✏️ Edit Goal' : '+ Set Goal'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {goal ? (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.mutedSmall}>Saved Progress</Text>
              <Text style={styles.goalProgressNums}>
                ₹{Math.max(0, balance)} / ₹{targetAmt} ({goalPct}%)
              </Text>
            </View>
            <View style={styles.goalTrack}>
              <View
                style={[
                  styles.goalFill,
                  { width: `${goalPct}%` },
                  balance >= Number(goal.target_amount) && {
                    backgroundColor: COLORS.success,
                  },
                ]}
              />
            </View>

            {/* Child Claim Flow */}
            {session.role === 'child' &&
              (goal.status || 'active') === 'active' &&
              balance >= Number(goal.target_amount) && (
                <Pressable
                  disabled={goalBusy}
                  onPress={() => void handleRequestClaim()}
                  style={styles.claimBtn}
                >
                  <Text style={styles.claimBtnText}>
                    {goalBusy ? 'Sending...' : '🎉 Goal Reached! Request Gift 🎁'}
                  </Text>
                </Pressable>
              )}

            {session.role === 'child' && goal.status === 'claimed' && (
              <View style={styles.pendingBanner}>
                <Text style={styles.pendingBannerText}>
                  ⏳ Gift request sent! Waiting for Parent approval...
                </Text>
              </View>
            )}

            {/* Parent Approve & Deduct Flow */}
            {session.role === 'parent' && goal.status === 'claimed' && (
              <View style={{ gap: 8, marginTop: 4 }}>
                <Text style={styles.claimAlertText}>
                  🥳 {activeChildName} reached 100% and requested this gift!
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    disabled={goalBusy}
                    onPress={() => void handleParentReopenGoal()}
                    style={styles.returnBtn}
                  >
                    <Text style={styles.returnBtnText}>↩️ Return</Text>
                  </Pressable>
                  <Pressable
                    disabled={goalBusy}
                    onPress={() => void handleParentApproveGoal()}
                    style={styles.approveGoalBtn}
                  >
                    <Text style={styles.approveGoalText}>
                      {goalBusy ? 'Processing...' : `✅ Approve & Deduct ₹${goal.target_amount}`}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </>
        ) : (
          <Text style={styles.mutedSmall}>
            {session.role === 'child'
              ? 'Tap "+ Set Goal" to pick one thing you are saving for!'
              : `${activeChildName} has not set a savings goal yet.`}
          </Text>
        )}

        {completedGoals.length > 0 && (
          <View style={styles.completedBox}>
            <Text style={styles.completedTitle}>
              🏆 Achieved Goals ({completedGoals.length})
            </Text>
            {completedGoals.slice(0, 3).map((cg) => (
              <Text key={cg.id} style={styles.completedItem}>
                • {cg.name} (₹{cg.target_amount})
              </Text>
            ))}
          </View>
        )}
      </View>

      {/* Transactions */}
      <View style={{ gap: 8 }}>
        <Text style={styles.sectionTitle}>Recent Activity ({transactions.length})</Text>
        {loading ? (
          <ActivityIndicator color={COLORS.primary} />
        ) : transactions.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.mutedSmall}>No transactions yet.</Text>
          </View>
        ) : (
          transactions.slice(0, 20).map((tx) => {
            const isEarn = tx.type === 'earning';
            return (
              <View key={tx.id} style={styles.txRow}>
                <View
                  style={[
                    styles.txIcon,
                    { backgroundColor: isEarn ? COLORS.successBg : COLORS.dangerBg },
                  ]}
                >
                  <Text style={{ fontSize: 16 }}>{isEarn ? '🪙' : '🛍️'}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txDesc} numberOfLines={1}>
                    {tx.description || (isEarn ? 'Reward' : 'Spent')}
                  </Text>
                  <Text style={styles.mutedSmall}>
                    {tx.created_at.slice(0, 10)} • {formatShortTime(tx.created_at)}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.txAmount,
                    { color: isEarn ? COLORS.success : COLORS.danger },
                  ]}
                >
                  {isEarn ? '+' : '-'}₹{tx.amount}
                </Text>
              </View>
            );
          })
        )}
      </View>

      {/* Bonus / Deduct Modal */}
      <Modal visible={txModalType !== null} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {txModalType === 'earning' ? '🎁 Give Bonus Reward' : '💸 Deduct Money'}
            </Text>
            <TextInput
              value={txAmount}
              onChangeText={setTxAmount}
              keyboardType="decimal-pad"
              placeholder="Amount (₹)"
              style={styles.input}
            />
            <TextInput
              value={txReason}
              onChangeText={setTxReason}
              placeholder={
                txModalType === 'earning'
                  ? 'Reason (e.g. Helped Grandma)'
                  : 'Reason (e.g. Bought Toy Car)'
              }
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setTxModalType(null)}
                style={[styles.modalBtn, { backgroundColor: COLORS.primaryLight }]}
              >
                <Text style={{ color: COLORS.primary, fontWeight: '800' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={txBusy}
                onPress={() => void handleSubmitTx()}
                style={[
                  styles.modalBtn,
                  {
                    backgroundColor:
                      txModalType === 'earning' ? COLORS.success : COLORS.danger,
                  },
                ]}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  {txBusy ? 'Saving...' : 'Confirm'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Child-Only Savings Goal Modal (1 Goal at a Time) */}
      <Modal visible={goalModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {goal ? '🎯 Edit My Savings Goal' : '🎯 Set My Savings Goal'}
            </Text>
            <TextInput
              value={goalName}
              onChangeText={setGoalName}
              placeholder="Goal Name (e.g. New Bicycle 🚲)"
              style={styles.input}
            />
            <TextInput
              value={goalTarget}
              onChangeText={setGoalTarget}
              keyboardType="decimal-pad"
              placeholder="Target Amount (₹)"
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setGoalModalOpen(false)}
                style={[styles.modalBtn, { backgroundColor: COLORS.primaryLight }]}
              >
                <Text style={{ color: COLORS.primary, fontWeight: '800' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={txBusy}
                onPress={() => void handleSaveGoal()}
                style={[styles.modalBtn, { backgroundColor: COLORS.primary }]}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>Save Goal</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pageTitle: { fontSize: 20, fontWeight: '800', color: COLORS.dark },
  mutedSmall: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  pillBtn: { borderRadius: 99, paddingHorizontal: 12, paddingVertical: 8 },
  pillBtnText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  childTab: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  childTabText: { fontSize: 12, fontWeight: '800', color: COLORS.dark },
  walletCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 28,
    padding: 20,
    gap: 14,
  },
  walletEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.8)',
    letterSpacing: 1.5,
  },
  walletBalance: { fontSize: 40, fontWeight: '900', color: '#fff', marginTop: 2 },
  walletSub: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.88)' },
  piggyImg: { width: 82, height: 82 },
  walletStatsBox: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 18,
    padding: 12,
  },
  walletStatHalf: { flex: 1 },
  walletDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.25)' },
  statMiniLabel: { fontSize: 9, fontWeight: '800', color: 'rgba(255,255,255,0.8)' },
  statMiniVal: { fontSize: 16, fontWeight: '900', marginTop: 2 },
  goalCard: {
    backgroundColor: '#FFF8EB',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    gap: 8,
  },
  goalCardReady: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  claimBtn: {
    backgroundColor: COLORS.success,
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  claimBtnText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  pendingBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    padding: 10,
    marginTop: 4,
  },
  pendingBannerText: { color: '#92400E', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  claimAlertText: { fontSize: 12, fontWeight: '800', color: COLORS.success },
  returnBtn: {
    flex: 1,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  returnBtnText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  approveGoalBtn: {
    flex: 2,
    backgroundColor: COLORS.success,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  approveGoalText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  completedBox: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.06)',
    gap: 2,
  },
  completedTitle: { fontSize: 11, fontWeight: '800', color: '#B45309' },
  completedItem: { fontSize: 12, fontWeight: '600', color: COLORS.dark },
  goalEyebrow: { fontSize: 10, fontWeight: '800', color: '#B45309' },
  goalName: { fontSize: 16, fontWeight: '800', color: COLORS.dark },
  editGoalBtn: {
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  editGoalText: { fontSize: 11, fontWeight: '800', color: '#B45309' },
  goalProgressNums: { fontSize: 12, fontWeight: '800', color: COLORS.dark },
  goalTrack: {
    height: 10,
    backgroundColor: '#FDE68A',
    borderRadius: 99,
    overflow: 'hidden',
  },
  goalFill: { height: '100%', backgroundColor: '#F59E0B', borderRadius: 99 },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    padding: 12,
  },
  txIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txDesc: { fontSize: 13, fontWeight: '800', color: COLORS.dark },
  txAmount: { fontSize: 15, fontWeight: '900' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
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
  modalBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
});
