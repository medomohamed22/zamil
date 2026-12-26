import { itemName, notifyPi, piDb, piPaymentsApi, type PiApp, type PiPayment, type PiUser, type Session } from "./pi";

/** Approve a payment after checking it against our quote (owner, amount, expiry, single use). */
export async function approvePayment(app: PiApp, session: Session, paymentId: string, signal?: AbortSignal) {
  const payment = await piPaymentsApi<PiPayment>(app, `/payments/${encodeURIComponent(paymentId)}`, {}, signal);
  if (payment.user_uid !== session.uid) return { ok: false as const, error: "not_your_payment" };
  if (payment.status.developer_approved) return { ok: true as const, already: true };
  const quoteId = typeof payment.metadata?.quoteId === "string" ? payment.metadata.quoteId : "";
  const check = await piDb<{ ok?: boolean; error?: string }>(
    "payment_approve",
    { uid: session.uid, quote_id: quoteId, payment_id: paymentId, amount: payment.amount, network: payment.network },
    signal,
  );
  if (!check.ok) {
    // A stale or mismatched quote: cancel so the user can start again with a fresh price.
    await piPaymentsApi(app, `/payments/${encodeURIComponent(paymentId)}/cancel`, { method: "POST" }, signal).catch(() => {});
    return { ok: false as const, error: check.error ?? "rejected" };
  }
  await piPaymentsApi(app, `/payments/${encodeURIComponent(paymentId)}/approve`, { method: "POST" }, signal);
  return { ok: true as const };
}

/** Complete a payment with its txid, then grant the pass (idempotent). */
export async function completePayment(app: PiApp, session: Session, paymentId: string, txid: string, signal?: AbortSignal) {
  const payment = await piPaymentsApi<PiPayment>(app, `/payments/${encodeURIComponent(paymentId)}`, {}, signal);
  if (payment.user_uid !== session.uid) return { ok: false as const, error: "not_your_payment" };
  const realTxid = payment.transaction?.txid ?? txid;
  if (!realTxid) return { ok: false as const, error: "no_transaction" };
  if (!payment.status.developer_completed) {
    // Pi only accepts /complete for a real on-chain transaction of this payment.
    await piPaymentsApi(app, `/payments/${encodeURIComponent(paymentId)}/complete`, { method: "POST", body: { txid: realTxid } }, signal);
  }
  const done = await piDb<{ ok?: boolean; already?: boolean; item?: string; user?: PiUser; error?: string }>(
    "payment_complete",
    { uid: session.uid, payment_id: paymentId, txid: realTxid },
    signal,
  );
  if (!done.ok) return { ok: false as const, error: done.error ?? "not_recorded" };
  if (!done.already && done.user) {
    const until = done.user.plan_until ? new Date(done.user.plan_until).toISOString().slice(0, 10) : "";
    void notifyPi(app, [
      {
        user_uid: session.uid,
        title: "Payment confirmed",
        body: /^(images|msgs)/.test(done.item ?? "") ? `${itemName(done.item ?? "")} added to your Zamil account.` : `Zamil ${done.item} is active until ${until}.`,
        subroute: "/chat",
      },
    ]);
  }
  return { ok: true as const, item: done.item, user: done.user };
}
