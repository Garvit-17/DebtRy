// A stand-in for real SMS/email in the MVP: every notification writes a `notifications_log`
// row and prints to the console. Takes the caller's transaction client, like audit(tx, {...}),
// so the log row commits or rolls back with whatever state change triggered it.
export async function send(tx, { channel, to, template, vars }) {
  console.log(`[notify] ${channel} -> ${to} (${template})`, vars);
  return tx.notificationLog.create({
    data: { channel, recipient: to, template, vars },
  });
}
