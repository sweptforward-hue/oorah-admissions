import type { SupabaseClient } from '@supabase/supabase-js';

export async function submitVote(
  supabase: SupabaseClient,
  kidId: string,
  choiceId: string
) {
  // Authentication check and duplicate checking are securely handled by the RPC via auth.uid()
  // But we can do a preliminary check for early feedback if we wanted to.

  // Supabase RPC transaction for atomic vote and acceptance
  const { error } = await supabase.rpc('submit_vaad_vote', {
    p_kid_id: kidId,
    p_choice_id: choiceId
  });

  if (error) {
    const message = error instanceof Error
      ? error.message
      : String((error as { message?: unknown })?.message ?? error);

    // Check if error is a known custom exception from RPC / Firestore transaction
    if (message.includes('User is not an active VAAD voter')) {
      throw new Error('User is not authorized to vote');
    }
    if (message.includes('Invalid or inactive voting choice')) {
      throw new Error('Invalid or inactive choice');
    }
    if (
      message.includes('duplicate key value violates unique constraint') ||
      message.includes('already voted') ||
      message.includes('Duplicate vote') ||
      message.includes('vote once')
    ) {
      throw new Error('Duplicate vote: you should only be able to vote once');
    }
    throw new Error(message || 'Failed to submit VAAD vote');
  }
}
