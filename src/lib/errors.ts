/** Turn Supabase / Postgres errors into a sentence a person can act on. */
export function errorMessage(e: unknown): string {
  if (!e) return 'Something went wrong.';
  const err = e as { message?: string; hint?: string; code?: string; details?: string };
  if (err.code === 'P0001' && err.message) return err.message; // our app.fail() messages are written for people
  if (err.code === '23505') return 'This was already recorded.';
  if (err.code === '42501') return 'You do not have permission to do that.';
  if (err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError'))
    return 'No connection to the server. Nothing was saved — try again when you are back online.';
  if (err.message?.includes('JWT')) return 'Your session expired. Sign in again.';
  return err.message || 'Something went wrong.';
}

export function errorCode(e: unknown): string | undefined {
  return (e as { hint?: string })?.hint;
}
