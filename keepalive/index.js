// Calls the backend every 10 minutes so Render's free server doesn't sleep, and tells the shop's
// phone if it is down. The backend can't report its own outage, so that has to happen here.
// It has no public address. /healthz never touches the database.
const check = async (env) => {
  const answer = await fetch(env.HEALTH_URL, { signal: AbortSignal.timeout(90_000) });
  if (!answer.ok) throw new Error(`Health check failed with ${answer.status}`);
};

export default {
  async scheduled(_event, env) {
    try {
      await check(env);
    } catch {
      // A deploy or a slow start can fail once.
      await new Promise((done) => setTimeout(done, 60_000));
      try {
        await check(env);
      } catch (error) {
        if (env.PUSH_TOPIC) {
          await fetch("https://ntfy.sh/", {
            method: "POST",
            body: JSON.stringify({
              topic: env.PUSH_TOPIC,
              title: "Parts Desk is down",
              message: "The server isn't answering, so customers can't order. Check Render.",
              // The same ID updates one notification instead of adding one every 10 minutes.
              sequence_id: "down",
              priority: 5,
            }),
          });
        }
        throw error;
      }
    }
  },
};
