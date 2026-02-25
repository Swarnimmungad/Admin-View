export const registerInngestFunctions = async () => {
  try {
    const mod = await import("inngest");
    const Inngest = mod?.Inngest;
    if (!Inngest) {
      return { inngest: null, functions: [] };
    }

    const inngest = new Inngest({
      id: process.env.INNGEST_APP_ID || "adminview-admin-backend",
    });

    const noopFunction = inngest.createFunction(
      {
        id: "admin-workflow-bootstrap",
        retries: 0,
        idempotency: "event.id",
      },
      { event: "admin.notification.requested" },
      async ({ event, step }) => {
        await step.run("ack-notification-request", async () => ({
          correlationId: event?.data?.correlationId || null,
          ts: event?.data?.ts || new Date().toISOString(),
        }));
      },
    );

    return {
      inngest,
      functions: [noopFunction],
    };
  } catch {
    return { inngest: null, functions: [] };
  }
};

