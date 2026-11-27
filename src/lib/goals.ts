import { SavingsGoal } from '@/types/database';

/** Child requests reward once balance reaches target_amount. */
export async function requestGoalClaim(supabase: any, goalId: string) {
  const { error } = await supabase
    .from('savings_goals')
    .update({
      status: 'claimed',
      claimed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', goalId)
    .eq('status', 'active');

  return { error };
}

/** Parent approves claimed goal atomically and deducts target_amount from wallet. */
export async function approveGoalClaim(
  supabase: any,
  familyId: string,
  goal: SavingsGoal
) {
  // Verify child still has sufficient wallet balance
  const { data: txRows } = await supabase
    .from('transactions')
    .select('amount, type')
    .eq('family_id', familyId)
    .eq('child_id', goal.child_id);

  let earned = 0;
  let spent = 0;
  (txRows || []).forEach((t: any) => {
    const amt = Number(t.amount);
    if (t.type === 'earning') earned += amt;
    if (t.type === 'spending') spent += amt;
  });

  const currentBalance = earned - spent;
  if (currentBalance < Number(goal.target_amount)) {
    return {
      error: new Error(
        `Insufficient wallet balance (₹${currentBalance} available, ₹${goal.target_amount} needed).`
      ),
    };
  }

  const now = new Date().toISOString();

  // Atomic transition claimed -> completed prevents double deduction by Mom & Dad
  const { data: updatedGoal, error: updateErr } = await supabase
    .from('savings_goals')
    .update({
      status: 'completed',
      completed_at: now,
      updated_at: now,
    })
    .eq('id', goal.id)
    .eq('status', 'claimed')
    .select()
    .single();

  if (updateErr || !updatedGoal) {
    return {
      error:
        updateErr ||
        new Error('Goal claim was already processed. Please refresh.'),
    };
  }

  const { error: txErr } = await supabase.from('transactions').insert({
    family_id: familyId,
    child_id: goal.child_id,
    type: 'spending',
    amount: Number(goal.target_amount),
    description: `🎁 Goal Claimed: ${goal.name}`,
  });

  if (txErr) {
    // Roll back goal status if transaction failed
    await supabase
      .from('savings_goals')
      .update({ status: 'claimed', completed_at: null })
      .eq('id', goal.id);
    return { error: txErr };
  }

  return { error: null };
}

/** Parent returns a claimed goal back to active state without deducting. */
export async function reopenGoalClaim(supabase: any, goalId: string) {
  const { error } = await supabase
    .from('savings_goals')
    .update({
      status: 'active',
      claimed_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', goalId)
    .eq('status', 'claimed');

  return { error };
}
