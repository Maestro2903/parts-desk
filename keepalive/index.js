// Calls the backend every 10 minutes so Render's free server doesn't sleep.
// It has no public address. /healthz never touches the database.
export default {
  async scheduled(_event, env) {
    const answer = await fetch(env.HEALTH_URL, { signal: AbortSignal.timeout(90_000) });
    if (!answer.ok) throw new Error(`Health check failed with ${answer.status}`);
  },
};
