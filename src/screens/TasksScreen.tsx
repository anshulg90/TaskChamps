import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { getCurrentIndiaDate } from '@/lib/dates';
import { supabase } from '@/lib/supabase';
import { resolveTaskEmoji, TASK_ICON_OPTIONS } from '@/lib/icons';
import { COLORS, getTheme } from '@/lib/theme';
import { Profile, SessionData, Task } from '@/types/database';

interface TasksScreenProps {
  session: SessionData;
}

export function TasksScreen({ session }: TasksScreenProps) {
  const theme = getTheme(session.userTheme);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [children, setChildren] = useState<Profile[]>([]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [reward, setReward] = useState('1');
  const [icon, setIcon] = useState('star');
  const [assignedChildId, setAssignedChildId] = useState<string>('all');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadTasks = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLoading(true);
      try {
        const [{ data: tRows }, { data: cRows }] = await Promise.all([
          supabase
            .from('tasks')
            .select('*')
            .eq('family_id', session.familyId)
            .order('sort_order', { ascending: true }),
          supabase
            .from('profiles')
            .select('*')
            .eq('family_id', session.familyId)
            .eq('role', 'child')
            .order('created_at', { ascending: true }),
        ]);

        setTasks(((tRows as Task[]) || []).filter((t) => !t.is_flash));
        setChildren((cRows as Profile[]) || []);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session.familyId]
  );

  useEffect(() => {
    void loadTasks(true);
  }, [loadTasks]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setDesc('');
    setReward('1');
    setIcon('star');
    setAssignedChildId('all');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (task: Task) => {
    setEditing(task);
    setName(task.name);
    setDesc(task.description || '');
    setReward(String(task.reward_amount));
    setIcon(task.icon || 'star');
    setAssignedChildId(task.child_id || 'all');
    setIsActive(task.is_active);
    setModalOpen(true);
  };

  const syncTaskToToday = async (savedTask: Task) => {
    if (!savedTask.is_active || savedTask.is_flash) return;
    const targetIds = savedTask.child_id
      ? [savedTask.child_id]
      : children.map((c) => c.id);
    if (targetIds.length === 0) return;

    const todayDate = getCurrentIndiaDate();
    const rows = targetIds.map((cid) => ({
      family_id: session.familyId,
      child_id: cid,
      task_id: savedTask.id,
      task_date: todayDate,
      status: 'pending' as const,
      task_name_snapshot: savedTask.name,
      reward_amount_snapshot: Number(savedTask.reward_amount) || 1,
      icon: savedTask.icon || null,
    }));

    await supabase
      .from('daily_tasks')
      .upsert(rows, {
        onConflict: 'child_id,task_id,task_date',
        ignoreDuplicates: true,
      });

    // Keep today's pending snapshot updated if parent edited name/reward/icon
    await supabase
      .from('daily_tasks')
      .update({
        task_name_snapshot: savedTask.name,
        reward_amount_snapshot: Number(savedTask.reward_amount) || 1,
        icon: savedTask.icon || null,
      })
      .eq('task_id', savedTask.id)
      .eq('task_date', todayDate)
      .eq('status', 'pending');
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    const num = parseFloat(reward);
    if (!trimmed || isNaN(num) || num <= 0) {
      Alert.alert('Invalid Input', 'Enter a task name and reward greater than ₹0.');
      return;
    }

    setSaving(true);
    const payload = {
      family_id: session.familyId,
      child_id: assignedChildId === 'all' ? null : assignedChildId,
      name: trimmed,
      description: desc.trim() || null,
      reward_amount: num,
      icon,
      is_active: isActive,
      updated_at: new Date().toISOString(),
    };

    const res = editing
      ? await supabase
          .from('tasks')
          .update(payload)
          .eq('id', editing.id)
          .select()
          .single()
      : await supabase
          .from('tasks')
          .insert({ ...payload, sort_order: tasks.length + 1 })
          .select()
          .single();

    if (!res.error && res.data) {
      await syncTaskToToday(res.data as Task);
    }

    setSaving(false);
    if (res.error) {
      Alert.alert('Error', res.error.message);
    } else {
      setModalOpen(false);
      void loadTasks(false);
    }
  };

  const handleToggle = async (task: Task) => {
    const next = !task.is_active;
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, is_active: next } : t))
    );
    await supabase
      .from('tasks')
      .update({ is_active: next, updated_at: new Date().toISOString() })
      .eq('id', task.id);

    if (next) {
      await syncTaskToToday({ ...task, is_active: true });
    } else {
      await supabase
        .from('daily_tasks')
        .delete()
        .eq('task_id', task.id)
        .eq('task_date', getCurrentIndiaDate())
        .eq('status', 'pending');
    }
  };

  const handleDelete = (task: Task) => {
    Alert.alert('Delete Task', `Remove "${task.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await supabase
              .from('daily_tasks')
              .delete()
              .eq('task_id', task.id)
              .eq('task_date', getCurrentIndiaDate())
              .eq('status', 'pending');
            await supabase.from('tasks').delete().eq('id', task.id);
            await loadTasks(false);
          })();
        },
      },
    ]);
  };

  const childMap: Record<string, string> = {};
  children.forEach((c) => {
    childMap[c.id] = c.name;
  });

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadTasks(false);
          }}
        />
      }
    >
      <View style={styles.rowBetween}>
        <View>
          <Text style={styles.title}>Daily Tasks ({tasks.length})</Text>
          <Text style={styles.mutedSmall}>
            Manage recurring habits for your children
          </Text>
        </View>
        <Pressable onPress={openAdd} style={[styles.addBtn, { backgroundColor: theme.primary }]}>
          <Text style={styles.addBtnText}>+ Add Task</Text>
        </Pressable>
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : tasks.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.mutedSmall}>No tasks configured yet.</Text>
        </View>
      ) : (
        tasks.map((t) => {
          const { emoji, bg } = resolveTaskEmoji(t.name, t.icon);
          const ownerLabel = t.child_id
            ? `👧 ${childMap[t.child_id] || 'Child'}`
            : '👨‍👩‍👧‍👦 All Kids';
          return (
            <View
              key={t.id}
              style={[styles.taskCard, !t.is_active && { opacity: 0.55 }]}
            >
              <View style={styles.taskTop}>
                <View style={[styles.emojiBox, { backgroundColor: bg }]}>
                  <Text style={{ fontSize: 20 }}>{emoji}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.taskName}>{t.name}</Text>
                  <Text style={styles.mutedSmall}>
                    ₹{t.reward_amount} • {ownerLabel}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void handleToggle(t)}
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: t.is_active
                        ? COLORS.successBg
                        : '#E2E8F0',
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: t.is_active ? COLORS.success : COLORS.muted,
                    }}
                  >
                    {t.is_active ? 'Active' : 'Paused'}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.actionRow}>
                <Pressable onPress={() => openEdit(t)} style={styles.editBtn}>
                  <Text style={styles.editBtnText}>✏️ Edit</Text>
                </Pressable>
                <Pressable onPress={() => handleDelete(t)} style={styles.delBtn}>
                  <Text style={styles.delBtnText}>🗑️ Delete</Text>
                </Pressable>
              </View>
            </View>
          );
        })
      )}

      {/* Add/Edit Task Modal */}
      <Modal visible={modalOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>
                {editing ? 'Edit Daily Task' : 'Add Daily Task'}
              </Text>

              <Text style={styles.label}>TASK NAME *</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Brush Teeth Morning & Night"
                style={styles.input}
              />

              <Text style={styles.label}>DESCRIPTION (OPTIONAL)</Text>
              <TextInput
                value={desc}
                onChangeText={setDesc}
                placeholder="Helpful tip for child"
                style={styles.input}
              />

              <Text style={styles.label}>REWARD AMOUNT (₹) *</Text>
              <TextInput
                value={reward}
                onChangeText={setReward}
                keyboardType="decimal-pad"
                style={styles.input}
              />

              {children.length > 0 && (
                <>
                  <Text style={styles.label}>ASSIGN TO</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={() => setAssignedChildId('all')}
                        style={[
                          styles.pill,
                          assignedChildId === 'all' && styles.pillActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            assignedChildId === 'all' && { color: '#fff' },
                          ]}
                        >
                          All Children
                        </Text>
                      </Pressable>
                      {children.map((c) => (
                        <Pressable
                          key={c.id}
                          onPress={() => setAssignedChildId(c.id)}
                          style={[
                            styles.pill,
                            assignedChildId === c.id && styles.pillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.pillText,
                              assignedChildId === c.id && { color: '#fff' },
                            ]}
                          >
                            {c.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                </>
              )}

              <Text style={styles.label}>ICON</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {TASK_ICON_OPTIONS.map((opt) => (
                    <Pressable
                      key={opt.key}
                      onPress={() => setIcon(opt.key)}
                      style={[
                        styles.iconPick,
                        icon === opt.key && {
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

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                <Pressable
                  onPress={() => setModalOpen(false)}
                  style={[styles.modalBtn, { backgroundColor: COLORS.primaryLight }]}
                >
                  <Text style={{ color: COLORS.primary, fontWeight: '800' }}>
                    Cancel
                  </Text>
                </Pressable>
                <Pressable
                  disabled={saving}
                  onPress={() => void handleSave()}
                  style={[styles.modalBtn, { backgroundColor: COLORS.primary }]}
                >
                  <Text style={{ color: '#fff', fontWeight: '800' }}>
                    {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Task'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F1F5F9' },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.dark },
  mutedSmall: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  addBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  addBtnText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  taskCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  taskTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emojiBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskName: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  statusBadge: {
    borderRadius: 99,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  actionRow: { flexDirection: 'row', gap: 8 },
  editBtn: {
    flex: 1,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  editBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  delBtn: {
    flex: 1,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  delBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.danger },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 16,
  },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  modalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 10 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.dark },
  label: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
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
  pill: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  pillActive: { backgroundColor: COLORS.primary },
  pillText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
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
});
