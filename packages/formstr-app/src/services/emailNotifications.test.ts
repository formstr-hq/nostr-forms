import { createHash, webcrypto } from "crypto";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  verifyEvent,
  type Event,
} from "nostr-tools";
import { emailNotifications, notificationForm } from "./emailNotifications";

if (!globalThis.crypto?.getRandomValues) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
  });
}
const userKey = generateSecretKey();
const account = getPublicKey(userKey);
const key = Buffer.from(generateSecretKey()).toString("hex");
const form = notificationForm(key, "café:2026");
const recipient = "alice@example.org";
const subscription = {
  id: "123",
  type: "form.response.received",
  resourceId: form.resourceId,
  channel: "email",
  recipient,
  enabled: true,
};
const base = "https://relay.example.org/prefix/api/notifications";
type RequestOptions = {
  headers: { Authorization: string };
  method: string;
  body: string;
  referrerPolicy: string;
};
const request = jest.fn<
  Promise<{ ok: boolean; json: () => Promise<unknown> }>,
  [string, RequestOptions]
>();
const previous = global.fetch;
const originalUrl = process.env.REACT_APP_NOTIFICATION_RELAY_URL;
const digest = (body: string) =>
  createHash("sha256").update(body).digest("hex");
const tag = (event: Event, name: string) =>
  event.tags.find((t) => t[0] === name)?.[1];
function client(pubkey = account, controller = new AbortController()) {
  return emailNotifications(
    {
      getPublicKey: () => Promise.resolve(account),
      signEvent: (event) => Promise.resolve(finalizeEvent(event, userKey)),
    },
    pubkey,
    form,
    controller,
  );
}
function reply(data: unknown, ok = true) {
  request.mockResolvedValueOnce({ ok, json: () => Promise.resolve(data) });
}
beforeEach(() => {
  process.env.REACT_APP_NOTIFICATION_RELAY_URL =
    "https://relay.example.org/prefix/";
  global.fetch = request as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = previous;
  if (originalUrl === undefined)
    delete process.env.REACT_APP_NOTIFICATION_RELAY_URL;
  else process.env.REACT_APP_NOTIFICATION_RELAY_URL = originalUrl;
});

it("binds the form proof to the settings and signs the exact final PUT body as the account", async () => {
  reply(subscription);
  await client().save(recipient);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe(base + "/subscriptions");
  expect(init.method).toBe("PUT");
  const outer = JSON.parse(
    Buffer.from(init.headers.Authorization.slice(6), "base64").toString(),
  ) as Event;
  const { form_authorization: proof, ...settings } = JSON.parse(init.body) as {
    form_authorization: Event;
  };
  expect(settings).toEqual({
    type: subscription.type,
    resourceId: form.resourceId,
    channel: "email",
    recipient,
    enabled: true,
  });
  expect(outer.pubkey).toBe(account);
  expect(proof.pubkey).toBe(form.pubkey);
  for (const event of [outer, proof]) {
    expect(verifyEvent(event)).toBe(true);
    expect(event.kind).toBe(27235);
    expect(tag(event, "u")).toBe(url);
    expect(tag(event, "method")).toBe("PUT");
  }
  expect(tag(proof, "account")).toBe(account);
  expect(tag(proof, "a")).toBe(form.resourceId);
  expect(tag(proof, "payload")).toBe(digest(JSON.stringify(settings)));
  expect(tag(outer, "payload")).toBe(digest(init.body));
  expect(JSON.stringify(init)).not.toContain(key);
  expect(init.referrerPolicy).toBe("no-referrer");
});

it("selects the exact subscription and uses its ID for test, status and disable", async () => {
  reply([
    { ...subscription, resourceId: "other" },
    { ...subscription, type: "other" },
    subscription,
  ]);
  const api = client();
  const current = await api.current();
  expect(current).toEqual(subscription);
  reply(subscription);
  await api.save(recipient, current);
  expect(JSON.parse(request.mock.calls[1][1].body)).not.toHaveProperty(
    "form_authorization",
  );
  reply({ status: "pending" });
  await api.test(subscription.id);
  reply({ latest: null });
  await api.status(subscription.id);
  reply({ ...subscription, enabled: false });
  await api.disable(subscription.id);
  expect(
    request.mock.calls
      .slice(2)
      .map(([url, init]) => [url, init.method, init.body]),
  ).toEqual([
    [base + "/subscriptions/123/test", "POST", undefined],
    [base + "/subscriptions/123/status", "GET", undefined],
    [base + "/subscriptions/123", "DELETE", undefined],
  ]);
});

it("distinguishes no active mailboxes from a directory error and signs fresh requests", async () => {
  const api = client();
  reply({ eligible: false, mailAddresses: [] });
  expect(await api.getMailsterEligibility()).toEqual([]);
  reply({ error: "ELIGIBILITY_UNAVAILABLE" }, false);
  await expect(api.getMailsterEligibility()).rejects.toThrow(
    "ELIGIBILITY_UNAVAILABLE",
  );
  expect(request.mock.calls[0][0]).toBe(base + "/eligibility");
  expect(request.mock.calls[0][1].headers.Authorization).not.toEqual(
    request.mock.calls[1][1].headers.Authorization,
  );
  reply({ eligible: true, mailAddresses: [] });
  await expect(api.getMailsterEligibility()).rejects.toThrow(
    "ELIGIBILITY_UNAVAILABLE",
  );
});

it("stops requests after a signer or account change", async () => {
  await expect(client("other").current()).rejects.toThrow("ACCOUNT_CHANGED");
  const controller = new AbortController();
  controller.abort();
  await expect(client(account, controller).current()).rejects.toThrow(
    "CANCELLED",
  );
  expect(request).not.toHaveBeenCalled();
});
