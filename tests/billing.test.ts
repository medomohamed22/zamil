import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { planFromEvent, verifyWebhook } from "@/lib/server/billing";

function sign(body: string, secret: string, id = "msg_1", ts = Math.floor(Date.now() / 1000)) {
  const sig = createHmac("sha256", Buffer.from(secret, "utf8")).update(`${id}.${ts}.${body}`).digest("base64");
  return new Headers({ "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": `v1,${sig}` });
}

describe("Polar webhooks", () => {
  const secret = "polar_whs_test_secret_123";
  const body = JSON.stringify({ type: "subscription.active", data: { id: "sub_1", status: "active" } });

  it("accepts a valid signature and rejects tampering, wrong secrets and old timestamps", () => {
    expect(verifyWebhook(body, sign(body, secret), secret)).toBe(true);
    expect(verifyWebhook(body + " ", sign(body, secret), secret)).toBe(false);
    expect(verifyWebhook(body, sign(body, "other"), secret)).toBe(false);
    expect(verifyWebhook(body, sign(body, secret, "m", Math.floor(Date.now() / 1000) - 3600), secret)).toBe(false);
    expect(verifyWebhook(body, new Headers(), secret)).toBe(false);
  });

  it("maps subscription events to the user's plan", () => {
    const uid = "0b6f1a2c-3d4e-4f50-8a6b-7c8d9e0f1a2b";
    const plan = planFromEvent({
      type: "subscription.active",
      data: { id: "sub_1", status: "active", product_id: "p1", current_period_end: "2027-01-19T00:00:00Z", customer: { external_id: uid } },
    });
    expect(plan).toMatchObject({ user_id: uid, status: "active", subscription_id: "sub_1" });
    expect(planFromEvent({ type: "subscription.revoked", data: { status: "canceled", customer: { external_id: uid } } })?.status).toBe("revoked");
    expect(planFromEvent({ type: "order.paid", data: {} })).toBeNull();
    expect(planFromEvent({ type: "subscription.active", data: { status: "active" } })).toBeNull();
  });
});
