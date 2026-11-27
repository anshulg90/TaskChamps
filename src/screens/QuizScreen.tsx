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
import { supabase } from '@/lib/supabase';
import { getCurrentIndiaDate } from '@/lib/dates';
import { getDailyQuizForDate, QuizQuestion } from '@/lib/quiz-data';
import { COLORS, getTheme } from '@/lib/theme';
import { QuizAttempt, SessionData } from '@/types/database';

interface QuizScreenProps {
  session: SessionData;
  onWalletUpdated?: () => void;
}

export function QuizScreen({ session, onWalletUpdated }: QuizScreenProps) {
  const theme = getTheme(session.userTheme);
  const todayDate = getCurrentIndiaDate();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [totalSolved, setTotalSolved] = useState(0);
  const [totalEarned, setTotalEarned] = useState(0);
  const [recentAttempts, setRecentAttempts] = useState<QuizAttempt[]>([]);

  // Active challenge (Child)
  const [currentQuiz, setCurrentQuiz] = useState<QuizQuestion | null>(null);
  const [rewardAmount, setRewardAmount] = useState(1);
  const [isCompleted, setIsCompleted] = useState(false);
  const [completedAttempt, setCompletedAttempt] = useState<QuizAttempt | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [wrongIndex, setWrongIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Parent Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rewardInput, setRewardInput] = useState('1');
  const [customQ, setCustomQ] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIdx, setCorrectIdx] = useState(0);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadQuizData = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLoading(true);
      try {
        // 1. Load attempts for stats & history
        let q = supabase
          .from('quiz_attempts')
          .select('*')
          .eq('family_id', session.familyId)
          .order('created_at', { ascending: false });

        if (session.role === 'child') {
          q = q.eq('child_id', session.userId);
        }

        const { data: attempts } = await q;
        const attemptList = (attempts as QuizAttempt[]) || [];
        setTotalSolved(attemptList.length);
        setTotalEarned(
          attemptList.reduce((acc, a) => acc + (Number(a.reward_amount) || 0), 0)
        );
        setRecentAttempts(attemptList.slice(0, 6));

        // 2. Check today's attempt for child
        if (session.role === 'child') {
          const todayAtt = attemptList.find((a) => a.quiz_date === todayDate);
          if (todayAtt) {
            setIsCompleted(true);
            setCompletedAttempt(todayAtt);
          } else {
            setIsCompleted(false);
            setCompletedAttempt(null);
          }
        }

        // 3. Check family custom quiz for today
        const { data: customList } = await supabase
          .from('custom_quizzes')
          .select('*')
          .eq('family_id', session.familyId)
          .eq('quiz_date', todayDate)
          .limit(1);

        if (customList && customList.length > 0) {
          const cq: any = customList[0];
          const opts = Array.isArray(cq.options) ? cq.options : [];
          setCurrentQuiz({
            id: cq.id,
            category: 'riddles',
            categoryLabel: 'Family Special Quiz',
            emoji: '✨',
            question: cq.question,
            options: opts,
            correctIndex: cq.correct_index,
            hint: cq.hint || 'Think carefully!',
            funFact: 'Great job solving your family riddle!',
          });
          setRewardAmount(Number(cq.reward_amount) || 1);
          setRewardInput(String(cq.reward_amount || 1));
          setCustomQ(cq.question || '');
          setOptA(opts[0] || '');
          setOptB(opts[1] || '');
          setOptC(opts[2] || '');
          setOptD(opts[3] || '');
          setCorrectIdx(cq.correct_index || 0);
        } else {
          setCurrentQuiz(getDailyQuizForDate(todayDate));
          const { data: latestCfg } = await supabase
            .from('custom_quizzes')
            .select('reward_amount')
            .eq('family_id', session.familyId)
            .order('created_at', { ascending: false })
            .limit(1);

          const amt = Number(latestCfg?.[0]?.reward_amount) || 1;
          setRewardAmount(amt);
          setRewardInput(String(amt));
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session.familyId, session.role, session.userId, todayDate]
  );

  useEffect(() => {
    void loadQuizData(true);
  }, [loadQuizData]);

  const handleSelectOption = async (idx: number) => {
    if (!currentQuiz || isCompleted || submitting) return;

    if (idx !== currentQuiz.correctIndex) {
      setWrongIndex(idx);
      setTimeout(() => setWrongIndex(null), 900);
      return;
    }

    setSubmitting(true);
    try {
      const { data: dup } = await supabase
        .from('quiz_attempts')
        .select('id')
        .eq('child_id', session.userId)
        .eq('quiz_date', todayDate)
        .limit(1);

      if (dup && dup.length > 0) {
        setIsCompleted(true);
        void loadQuizData(false);
        return;
      }

      const selectedText = currentQuiz.options[idx];
      const { error: attErr } = await supabase.from('quiz_attempts').insert({
        family_id: session.familyId,
        child_id: session.userId,
        quiz_date: todayDate,
        question: currentQuiz.question,
        selected_answer: selectedText,
        is_correct: true,
        reward_amount: rewardAmount,
      });

      if (attErr) {
        Alert.alert('Quiz Error', attErr.message);
        return;
      }

      await supabase.from('transactions').insert({
        family_id: session.familyId,
        child_id: session.userId,
        type: 'earning',
        amount: rewardAmount,
        description: `🧠 Daily Brain Quiz Reward (${todayDate})`,
      });

      Alert.alert('🎉 Correct Answer!', `+₹${rewardAmount} credited to your wallet!`);
      onWalletUpdated?.();
      await loadQuizData(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveQuizSettings = async () => {
    const amt = parseFloat(rewardInput);
    if (isNaN(amt) || amt <= 0) {
      Alert.alert('Invalid Reward', 'Enter reward greater than ₹0.');
      return;
    }
    setSavingSettings(true);
    try {
      const autoQ = getDailyQuizForDate(todayDate);
      const hasCustomFields =
        customQ.trim() && optA.trim() && optB.trim() && optC.trim() && optD.trim();

      await supabase.from('custom_quizzes').upsert(
        {
          family_id: session.familyId,
          quiz_date: todayDate,
          question: hasCustomFields ? customQ.trim() : autoQ.question,
          options: hasCustomFields
            ? [optA.trim(), optB.trim(), optC.trim(), optD.trim()]
            : autoQ.options,
          correct_index: hasCustomFields ? correctIdx : autoQ.correctIndex,
          hint: autoQ.hint,
          reward_amount: amt,
        },
        { onConflict: 'family_id,quiz_date' }
      );

      setSettingsOpen(false);
      Alert.alert('Saved ✅', `Quiz win reward set to ₹${amt}!`);
      await loadQuizData(false);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not save quiz settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleResetTodayQuiz = async () => {
    setSavingSettings(true);
    await supabase
      .from('quiz_attempts')
      .delete()
      .eq('family_id', session.familyId)
      .eq('quiz_date', todayDate);
    setSavingSettings(false);
    setSettingsOpen(false);
    Alert.alert('Reset Complete 🔄', "Today's quiz attempts reset for your family.");
    await loadQuizData(false);
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void loadQuizData(false);
          }}
        />
      }
    >
      {/* Hero */}
      <View style={[styles.heroBanner, { backgroundColor: theme.primary }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.heroPill}>🧠 DAILY BRAIN EXERCISE</Text>
          <Text style={styles.heroTitle}>5-Min Brain Quiz</Text>
          <Text style={styles.heroSub}>Solve 1 fun riddle daily & win cash bonus!</Text>
        </View>
        <View style={styles.heroEmojiBox}>
          <Text style={{ fontSize: 32 }}>💡</Text>
        </View>
      </View>

      {/* Stats */}
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>QUIZZES SOLVED</Text>
          <Text style={styles.statValue}>{totalSolved} days</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>QUIZ EARNINGS</Text>
          <Text style={[styles.statValue, { color: COLORS.success }]}>
            ₹{totalEarned}
          </Text>
        </View>
      </View>

      {/* Parent Settings Bar */}
      {session.role === 'parent' && (
        <View style={styles.parentBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.parentBarTitle}>Quiz Reward: ₹{rewardAmount}</Text>
            <Text style={styles.mutedSmall}>Customize reward or write a custom riddle</Text>
          </View>
          <Pressable
            onPress={() => setSettingsOpen(true)}
            style={styles.settingsBtn}
          >
            <Text style={styles.settingsBtnText}>Settings (₹)</Text>
          </Pressable>
        </View>
      )}

      {/* CHILD ACTIVE QUIZ */}
      {session.role === 'child' && (
        <View style={styles.quizCard}>
          {loading ? (
            <ActivityIndicator color={COLORS.primary} />
          ) : isCompleted ? (
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 8 }}>
              <Text style={{ fontSize: 38 }}>🎉</Text>
              <Text style={styles.quizDoneTitle}>Today&apos;s Quiz Complete!</Text>
              <Text style={styles.mutedSmall}>
                Answer: {completedAttempt?.selected_answer} • Won +₹
                {completedAttempt?.reward_amount ?? rewardAmount}
              </Text>
              <Text style={[styles.mutedSmall, { color: COLORS.primary }]}>
                Come back tomorrow for a brand-new riddle!
              </Text>
            </View>
          ) : currentQuiz ? (
            <View style={{ gap: 12 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.categoryBadge}>
                  {currentQuiz.emoji} {currentQuiz.categoryLabel}
                </Text>
                <Text style={styles.rewardBadge}>Win +₹{rewardAmount}</Text>
              </View>

              <Text style={styles.questionText}>{currentQuiz.question}</Text>

              {showHint && currentQuiz.hint ? (
                <View style={styles.hintBox}>
                  <Text style={styles.hintText}>💡 Hint: {currentQuiz.hint}</Text>
                </View>
              ) : null}

              <Pressable onPress={() => setShowHint(!showHint)}>
                <Text style={styles.hintToggle}>
                  {showHint ? 'Hide Hint' : 'Need a Hint? 💡'}
                </Text>
              </Pressable>

              <View style={{ gap: 8 }}>
                {currentQuiz.options.map((opt, idx) => {
                  const isWrong = wrongIndex === idx;
                  return (
                    <Pressable
                      key={idx}
                      disabled={submitting}
                      onPress={() => void handleSelectOption(idx)}
                      style={[styles.optionBtn, isWrong && styles.optionBtnWrong]}
                    >
                      <View style={styles.optionLetter}>
                        <Text style={styles.optionLetterText}>
                          {String.fromCharCode(65 + idx)}
                        </Text>
                      </View>
                      <Text style={styles.optionText}>{opt}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>
      )}

      {/* History */}
      {recentAttempts.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={styles.sectionHeading}>Recently Solved Riddles</Text>
          {recentAttempts.map((att) => (
            <View key={att.id} style={styles.historyCard}>
              <View style={{ flex: 1 }}>
                <Text style={styles.historyQ} numberOfLines={1}>
                  {att.question}
                </Text>
                <Text style={styles.mutedSmall}>
                  {att.selected_answer} • {att.quiz_date}
                </Text>
              </View>
              <Text style={styles.historyBonus}>+₹{att.reward_amount}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Parent Quiz Settings Modal */}
      <Modal visible={settingsOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.modalTitle}>🧠 Family Quiz Settings</Text>
                <Pressable onPress={() => setSettingsOpen(false)}>
                  <Text style={{ fontSize: 18, color: COLORS.muted }}>✕</Text>
                </Pressable>
              </View>

              <Text style={styles.label}>WIN REWARD AMOUNT (₹)</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {['1', '2', '5', '10'].map((preset) => (
                  <Pressable
                    key={preset}
                    onPress={() => setRewardInput(preset)}
                    style={[
                      styles.presetBtn,
                      rewardInput === preset && styles.presetBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        rewardInput === preset && { color: '#fff' },
                      ]}
                    >
                      ₹{preset}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                value={rewardInput}
                onChangeText={setRewardInput}
                keyboardType="decimal-pad"
                placeholder="Custom ₹"
                style={styles.input}
              />

              <Text style={[styles.label, { marginTop: 6 }]}>
                OPTIONAL CUSTOM QUESTION FOR TODAY ({todayDate})
              </Text>
              <TextInput
                value={customQ}
                onChangeText={setCustomQ}
                placeholder="Leave blank to keep auto kid riddle"
                style={styles.input}
              />
              <TextInput
                value={optA}
                onChangeText={setOptA}
                placeholder="Option A"
                style={styles.input}
              />
              <TextInput
                value={optB}
                onChangeText={setOptB}
                placeholder="Option B"
                style={styles.input}
              />
              <TextInput
                value={optC}
                onChangeText={setOptC}
                placeholder="Option C"
                style={styles.input}
              />
              <TextInput
                value={optD}
                onChangeText={setOptD}
                placeholder="Option D"
                style={styles.input}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[0, 1, 2, 3].map((i) => (
                  <Pressable
                    key={i}
                    onPress={() => setCorrectIdx(i)}
                    style={[
                      styles.presetBtn,
                      correctIdx === i && styles.presetBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        correctIdx === i && { color: '#fff' },
                      ]}
                    >
                      Ans {String.fromCharCode(65 + i)}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Pressable
                disabled={savingSettings}
                onPress={() => void handleSaveQuizSettings()}
                style={styles.saveBtn}
              >
                <Text style={styles.saveBtnText}>
                  {savingSettings ? 'Saving...' : 'Save Settings ✅'}
                </Text>
              </Pressable>

              <Pressable
                disabled={savingSettings}
                onPress={() => void handleResetTodayQuiz()}
                style={styles.resetBtn}
              >
                <Text style={styles.resetBtnText}>🔄 Reset Today&apos;s Attempts</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  heroBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: 26,
    padding: 18,
    gap: 12,
  },
  heroPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.2)',
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    overflow: 'hidden',
  },
  heroTitle: { fontSize: 22, fontWeight: '800', color: '#fff' },
  heroSub: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.9)' },
  heroEmojiBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    padding: 14,
    gap: 4,
  },
  statLabel: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  statValue: { fontSize: 22, fontWeight: '900', color: COLORS.dark },
  parentBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    gap: 10,
  },
  parentBarTitle: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  settingsBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  settingsBtnText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  quizCard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  categoryBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    overflow: 'hidden',
  },
  rewardBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.success,
    backgroundColor: COLORS.successBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    overflow: 'hidden',
  },
  questionText: { fontSize: 17, fontWeight: '800', color: COLORS.dark, lineHeight: 24 },
  hintBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  hintText: { fontSize: 12, fontWeight: '700', color: '#92400E' },
  hintToggle: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  optionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 12,
  },
  optionBtnWrong: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.danger,
  },
  optionLetter: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionLetterText: { fontSize: 12, fontWeight: '900', color: COLORS.primary },
  optionText: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.dark },
  quizDoneTitle: { fontSize: 18, fontWeight: '800', color: COLORS.dark },
  mutedSmall: { fontSize: 12, fontWeight: '600', color: COLORS.muted, textAlign: 'center' },
  sectionHeading: { fontSize: 13, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase' },
  historyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    padding: 12,
  },
  historyQ: { fontSize: 13, fontWeight: '800', color: COLORS.dark },
  historyBonus: {
    fontSize: 12,
    fontWeight: '900',
    color: COLORS.success,
    backgroundColor: COLORS.successBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 16,
  },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 18,
    gap: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  label: { fontSize: 11, fontWeight: '800', color: COLORS.muted },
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
  presetBtn: {
    flex: 1,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 12,
    paddingVertical: 9,
    alignItems: 'center',
  },
  presetBtnActive: { backgroundColor: COLORS.primary },
  presetText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  saveBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  resetBtn: {
    backgroundColor: COLORS.dangerBg,
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
  },
  resetBtnText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
});
