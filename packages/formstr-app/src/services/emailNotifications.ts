import { sha256 } from "@noble/hashes/sha2.js";
import {
  bytesToHex,
  hexToBytes,
  randomBytes,
  utf8ToBytes,
} from "@noble/hashes/utils.js";
import { finalizeEvent, getPublicKey, type EventTemplate } from "nostr-tools";
import type { NostrSigner } from "../signer/types";

const type = "form.response.received";
const channel = "email";

export interface Subscription {
  id: string;
  resourceId: string;
  type: string;
  channel: string;
  recipient: string;
  enabled: boolean;
}

export interface DeliveryStatus {
  latest: {
    status: "pending" | "processing" | "published" | "skipped" | "failed";
    attempts: number;
    last_error: string | null;
  } | null;
}

function authEvent(url: string, method: string, body?: string): EventTemplate {
  const tags = [
    ["u", url],
    ["method", method],
    ["nonce", bytesToHex(randomBytes(16))],
  ];
  if (body) tags.push(["payload", bytesToHex(sha256(utf8ToBytes(body)))]);
  return {
    kind: 27235,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: "",
  };
}

// Keep the form key in a closure, separate from the public form settings.
export function notificationForm(secret: string, identifier: string) {
  const key = hexToBytes(secret);
  const pubkey = getPublicKey(key);
  const resourceId = `30168:${pubkey}:${identifier}`;
  return {
    resourceId,
    pubkey,
    authorize(url: string, account: string, settings: string) {
      const proof = authEvent(url, "PUT", settings);
      proof.tags.push(["a", resourceId], ["account", account]);
      return finalizeEvent(proof, key);
    },
  };
}

export type NotificationForm = ReturnType<typeof notificationForm>;

export function emailNotifications(
  signer: NostrSigner,
  account: string,
  form: NotificationForm,
  controller: AbortController,
) {
  const origin = new URL(
    process.env.REACT_APP_NOTIFICATION_RELAY_URL || "https://relay.formstr.app",
  );
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash
  ) {
    throw new Error("INVALID_RELAY");
  }
  const base = origin.href.replace(/\/$/, "") + "/api/notifications";
  const subscriptions = base + "/subscriptions";

  async function request<T>(
    url: string,
    method = "GET",
    body?: string,
  ): Promise<T> {
    const { signal } = controller;
    if (signal.aborted) throw new Error("CANCELLED");
    const event = await signer.signEvent(authEvent(url, method, body));
    if (event.pubkey !== account) throw new Error("ACCOUNT_CHANGED");
    if (signal.aborted) throw new Error("CANCELLED");
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        method,
        body,
        headers: {
          Authorization: "Nostr " + btoa(JSON.stringify(event)),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        signal,
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const code = (data as { error?: unknown } | null)?.error;
        throw new Error(typeof code === "string" ? code : "UNAVAILABLE");
      }
      return data as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  const forForm = (s: Subscription) =>
    s.resourceId === form.resourceId &&
    s.type === type &&
    s.channel === channel;
  const byId = (id: string) => subscriptions + "/" + encodeURIComponent(id);

  return {
    async current() {
      const list = await request<Subscription[]>(subscriptions);
      return list.find(forForm);
    },
    async getMailsterEligibility() {
      const data = await request<{
        eligible: boolean;
        mailAddresses: string[];
      }>(base + "/eligibility");
      if (
        !Array.isArray(data.mailAddresses) ||
        data.eligible !== Boolean(data.mailAddresses.length) ||
        !data.mailAddresses.every(
          (address) => typeof address === "string" && address.length > 0,
        )
      ) {
        throw new Error("ELIGIBILITY_UNAVAILABLE");
      }
      return data.mailAddresses;
    },
    async save(recipient: string, existing?: Subscription) {
      const settings = {
        type,
        resourceId: form.resourceId,
        channel,
        recipient,
        enabled: true,
      };
      const body =
        existing || account === form.pubkey
          ? settings
          : {
              ...settings,
              form_authorization: form.authorize(
                subscriptions,
                account,
                JSON.stringify(settings),
              ),
            };
      return request<Subscription>(subscriptions, "PUT", JSON.stringify(body));
    },
    disable: (id: string) => request<Subscription>(byId(id), "DELETE"),
    test: (id: string) =>
      request<{ jobId: string; status: "pending" }>(byId(id) + "/test", "POST"),
    status: (id: string) => request<DeliveryStatus>(byId(id) + "/status"),
  };
}
