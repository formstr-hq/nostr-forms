import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  nip44,
} from "nostr-tools";
import { bytesToHex } from "@noble/hashes/utils.js";
import { fetchFormTemplate } from "../src/sdk/utils/fetchFormTemplate";
import { encodeNKeys } from "../src/sdk/utils/nkeys";
import { pool } from "../src/sdk/pool";

jest.mock("../src/sdk/pool", () => ({
  pool: { get: jest.fn() },
}));

const poolGet = pool.get as jest.Mock;
const relay = "wss://relay.example.com";

function makeAddress(formId: string, pubkey: string) {
  return nip19.naddrEncode({
    kind: 30168,
    pubkey,
    identifier: formId,
    relays: [relay],
  });
}

describe("fetchFormTemplate", () => {
  beforeEach(() => {
    poolGet.mockReset();
  });

  it("returns tags and author pubkey for a public form", async () => {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);
    const event = finalizeEvent(
      {
        kind: 30168,
        content: "",
        tags: [
          ["d", "pub-1"],
          ["name", "Public Form"],
          ["field", "q1", "text", "Your name", "[]", "{}"],
          ["relay", relay],
        ],
        created_at: 100,
      },
      sk,
    );
    poolGet.mockResolvedValueOnce(event);

    const tags = await fetchFormTemplate(makeAddress("pub-1", pk));
    expect(poolGet).toHaveBeenCalledWith([relay], {
      kinds: [30168],
      authors: [pk],
      "#d": ["pub-1"],
    });
    expect(tags).toEqual([...event.tags, ["pubkey", pk]]);
  });

  it("decrypts an encrypted form when valid nkeys are supplied", async () => {
    const signingSk = generateSecretKey();
    const signingPk = getPublicKey(signingSk);
    const viewSk = generateSecretKey();
    const convKey = nip44.v2.utils.getConversationKey(
      signingSk,
      getPublicKey(viewSk),
    );
    const innerTags = [
      ["name", "Secret Form"],
      ["field", "q1", "text", "Secret Q", "[]", "{}"],
    ];
    const event = finalizeEvent(
      {
        kind: 30168,
        content: nip44.v2.encrypt(JSON.stringify(innerTags), convKey),
        tags: [
          ["d", "priv-1"],
          ["relay", relay],
        ],
        created_at: 200,
      },
      signingSk,
    );
    poolGet.mockResolvedValueOnce(event);

    const nkeys = encodeNKeys({ viewKey: bytesToHex(viewSk) });
    const tags = await fetchFormTemplate(
      makeAddress("priv-1", signingPk),
      nkeys,
    );

    expect(tags).toEqual([
      ...innerTags,
      ["d", "priv-1"],
      ["relay", relay],
      ["pubkey", signingPk],
    ]);
  });

  it("caches in-flight and resolved fetches by naddr:nkeys", async () => {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);
    const event = finalizeEvent(
      {
        kind: 30168,
        content: "",
        tags: [
          ["d", "cached-1"],
          ["name", "Cached"],
        ],
        created_at: 300,
      },
      sk,
    );
    poolGet.mockResolvedValueOnce(event);

    const naddr = makeAddress("cached-1", pk);
    const [first, second] = await Promise.all([
      fetchFormTemplate(naddr),
      fetchFormTemplate(naddr),
    ]);
    expect(first).toEqual(second);
    expect(poolGet).toHaveBeenCalledTimes(1);
  });

  it("evicts failed fetches from cache so subsequent retries call the relay", async () => {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);
    const naddr = makeAddress("retry-1", pk);

    poolGet.mockResolvedValueOnce(null);
    await expect(fetchFormTemplate(naddr)).rejects.toThrow(
      "Event not found on given relays",
    );

    const event = finalizeEvent(
      {
        kind: 30168,
        content: "",
        tags: [
          ["d", "retry-1"],
          ["name", "Recovered"],
        ],
        created_at: 301,
      },
      sk,
    );
    poolGet.mockResolvedValueOnce(event);
    const tags = await fetchFormTemplate(naddr);
    expect(tags).toContainEqual(["name", "Recovered"]);
    expect(poolGet).toHaveBeenCalledTimes(2);
  });

  it("throws when encrypted form cannot be decrypted or contains invalid JSON", async () => {
    const signingSk = generateSecretKey();
    const signingPk = getPublicKey(signingSk);
    const viewSk = generateSecretKey();
    const convKey = nip44.v2.utils.getConversationKey(
      signingSk,
      getPublicKey(viewSk),
    );
    const event = finalizeEvent(
      {
        kind: 30168,
        content: nip44.v2.encrypt("not-valid-json", convKey),
        tags: [["d", "bad-json-1"]],
        created_at: 400,
      },
      signingSk,
    );
    poolGet.mockResolvedValue(event);

    const badNaddr = makeAddress("bad-json-1", signingPk);
    await expect(fetchFormTemplate(badNaddr)).rejects.toThrow(
      "Could not decrypt form",
    );

    const nkeys = encodeNKeys({ viewKey: bytesToHex(viewSk) });
    await expect(fetchFormTemplate(badNaddr, nkeys)).rejects.toThrow(
      "Malformed Form Event, could not parse",
    );
  });
});
