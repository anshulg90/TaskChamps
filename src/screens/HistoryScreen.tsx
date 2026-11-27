import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { formatShortTime, getCurrentIndiaDate, toIndiaDateKey } from '@/lib/dates';
import { COLORS, getTheme } from '@/lib/theme';
import { DailyTask, SessionData, Transaction } from '@/types/database';

interface HistoryItem {
  id: string;
  kind: 'approved' | 'bonus' | 'spending' | 'rejected' | 'pending';
  title: string;
  amount: number;
  dateKey: string;
  timeStr: string;
  timestamp: number;
}

export function HistoryScreen({ session }: { session: SessionData }) {
  const theme = getTheme(session.userTheme);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'approved' | 'bonus' | 'spending' | 'rejected'>('all');
  const [items, setItems] = useState<HistoryItem[]>([]);

  const loadHistory = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLoading(true);
      try {
        let taskQ = supabase
          .from('daily_tasks')
          .select('*')
          .eq('family_id', session.familyId)
          .order('created_at', { ascending: false })
          .limit(100);

        let txQ = supabase
          .from('transactions')
          .select('*')
          .eq('family_id', session.familyId)
          .order('created_at', { ascending: false })
          .limit(100);

        if (session.role === 'child') {
          taskQ = taskQ.eq('child_id', session.userId);
          txQ = txQ.eq('child_id', session.userId);
        }

        const [{ data: tRows }, { data: txRows }] = await Promise.all([taskQ, txQ]);

        const combined: HistoryItem[] = [];

        ((txRows as Transaction[]) || []).forEach((tx) => {
          const isBonus =
            tx.type === 'earning' &&
            (tx.description?.includes('Bonus') ||
              tx.description?.includes('🎁') ||
              tx.description?.includes('🔥') ||
              !tx.reference_daily_task_id);

          if (isBonus || tx.type === 'spending') {
            combined.push({
              id: `tx-${tx.id}`,
              kind: tx.type === 'spending' ? 'spending' : 'bonus',
              title: tx.description || (tx.type === 'spending' ? 'Spent' : 'Bonus'),
              amount: Number(tx.amount),
              dateKey: toIndiaDateKey(tx.created_at),
              timeStr: formatShortTime(tx.created_at),
              timestamp: new Date(tx.created_at).getTime(),
            });
          }
        });

        ((tRows as DailyTask[]) || []).forEach((task) => {
          const stamp = task.completed_at || task.created_at;
          const kind: HistoryItem['kind'] =
            task.status === 'approved'
              ? 'approved'
              : task.status === 'rejected'
              ? 'rejected'
              : 'pending';
          combined.push({
            id: `dt-${task.id}`,
            kind,
            title: task.task_name_snapshot,
            amount: Number(task.reward_amount_snapshot),
            dateKey: task.task_date || toIndiaDateKey(stamp),
            timeStr: formatShortTime(stamp),
            timestamp: new Date(stamp).getTime(),
          });
        });

        combined.sort((a, b) => b.timestamp - a.timestamp);
        setItems(combined);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session.familyId, session.role, session.userId]
  );

  useEffect(() => {
    void loadHistory(true);
  }, [loadHistory]);

  const filtered = items.filter((it) => filter === 'all' || it.kind === filter);
  const todayKey = getCurrentIndiaDate();

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadHistory(false);
          }}
        />
      }
    >
      <Text style={styles.title}>Activity History 📜</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'approved', label: '✅ Earned' },
              { key: 'bonus', label: '🎁 Bonus' },
              { key: 'spending', label: '💸 Spent' },
              { key: 'rejected', label: '❌ Retry' },
            ] as const
          ).map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[
                  styles.pill,
                  { backgroundColor: active ? theme.primary : theme.primaryLight },
                ]}
              >
                <Text style={[styles.pillText, { color: active ? '#fff' : theme.primary }]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : filtered.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.mutedSmall}>No history entries found.</Text>
        </View>
      ) : (
        filtered.map((it) => {
          const isSpend = it.kind === 'spending';
          const isPositive = it.kind === 'approved' || it.kind === 'bonus';
          return (
            <View key={it.id} style={styles.rowCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{it.title}</Text>
                <Text style={styles.mutedSmall}>
                  {it.dateKey === todayKey ? 'Today' : it.dateKey} • {it.timeStr} •{' '}
                  {it.kind.toUpperCase()}
                </Text>
              </View>
              <Text
                style={[
                  styles.amountText,
                  {
                    color: isSpend
                      ? COLORS.danger
                      : isPositive
                      ? COLORS.success
                      : COLORS.warning,
                  },
                ]}
              >
                {isSpend ? '-' : isPositive ? '+' : ''}₹{it.amount}
              </Text>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.dark },
  pill: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pillActive: { backgroundColor: COLORS.primary },
  pillText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    padding: 14,
    gap: 10,
  },
  itemTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  mutedSmall: { fontSize: 11, fontWeight: '600', color: COLORS.muted, marginTop: 2 },
  amountText: { fontSize: 15, fontWeight: '900' },
});
