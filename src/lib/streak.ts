export interface StreakInfo {
  currentStreak: number;
  allApprovedToday: boolean;
}

export async function checkAndCalculateStreak(
  supabase: any,
  childId: string
): Promise<StreakInfo> {
  try {
    const { data: dailyRows } = await supabase
      .from('daily_tasks')
      .select('task_date, status')
      .eq('child_id', childId)
      .order('task_date', { ascending: false });

    if (!dailyRows || dailyRows.length === 0) {
      return { currentStreak: 0, allApprovedToday: false };
    }

    const dateMap: Record<string, { total: number; approved: number }> = {};
    dailyRows.forEach((r: any) => {
      if (!dateMap[r.task_date]) {
        dateMap[r.task_date] = { total: 0, approved: 0 };
      }
      dateMap[r.task_date].total += 1;
      if (r.status === 'approved') {
        dateMap[r.task_date].approved += 1;
      }
    });

    const sortedDates = Object.keys(dateMap).sort().reverse();
    let streak = 0;

    for (let i = 0; i < sortedDates.length; i++) {
      const d = sortedDates[i];
      const info = dateMap[d];
      if (info.approved > 0 && info.approved >= info.total) {
        streak++;
      } else if (i === 0) {
        continue;
      } else {
        break;
      }
    }

    return {
      currentStreak: streak,
      allApprovedToday:
        sortedDates.length > 0 &&
        dateMap[sortedDates[0]].approved >= dateMap[sortedDates[0]].total,
    };
  } catch {
    return { currentStreak: 0, allApprovedToday: false };
  }
}

export async function awardStreakBonusIfEligible(
  supabase: any,
  familyId: string,
  childId: string,
  streak: number
): Promise<boolean> {
  if (streak < 7 || streak % 7 !== 0) return false;

  const bonusDescription = `🔥 ${streak}-Day Streak Bonus!`;

  const { data: existingBonus } = await supabase
    .from('transactions')
    .select('id')
    .eq('child_id', childId)
    .eq('type', 'earning')
    .eq('description', bonusDescription)
    .limit(1);

  if (existingBonus && existingBonus.length > 0) {
    return false;
  }

  const { error } = await supabase.from('transactions').insert({
    family_id: familyId,
    child_id: childId,
    type: 'earning',
    amount: 5.0,
    description: bonusDescription,
  });

  return !error;
}
