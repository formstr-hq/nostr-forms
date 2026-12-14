import {
  EventTemplate,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  nip44,
} from "nostr-tools";
import { bytesToHex } from "@noble/hashes/utils.js";
import { FormstrSDK } from "../src/sdk/FormstrSDK";
import { encodeNKeys } from "../src/sdk/utils/nkeys";
import { pool } from "../src/sdk/pool";

jest.mock("../src/sdk/pool", () => ({ pool: { querySync: jest.fn() } }));
const querySync = pool.querySync as jest.Mock;

const formSecret = generateSecretKey();
const formPubkey = getPublicKey(formSecret);
const formId = "abc123";
const relay = "wss://relay.example.com";
const naddr = nip19.naddrEncode({
  kind: 30168,
  pubkey: formPubkey,
  identifier: formId,
  relays: [relay],
});
const nkeys = encodeNKeys({ secretKey: bytesToHex(formSecret) });
const answers = [["response", "q1", "hello", "{}"]];

// Builds a response the way FormstrSDK.submit() does: NIP-44 encrypted from
// the respondent's key to the form's pubkey.
function encryptedResponse(createdAt: number) {
  const respondent = generateSecretKey();
  const key = nip44.v2.utils.getConversationKey(respondent, formPubkey);
  const template: EventTemplate = {
    kind: 1069,
    content: nip44.v2.encrypt(JSON.stringify(answers), key),
    tags: [["a", `30168:${formPubkey}:${formId}`]],
    created_at: createdAt,
  };
  return finalizeEvent(template, respondent);
}

function plainResponse(createdAt: number) {
  return finalizeEvent(
    {
      kind: 1069,
      content: "",
      tags: [["a", `30168:${formPubkey}:${formId}`], ...answers],
      created_at: createdAt,
    },
    generateSecretKey(),
  );
}

describe("FormstrSDK.fetchResponses", () => {
  const sdk = new FormstrSDK();

  beforeEach(() => querySync.mockReset());

  it("queries the form's responses on the naddr relays", async () => {
    querySync.mockResolvedValue([]);
    await sdk.fetchResponses(naddr, nkeys);
    expect(querySync).toHaveBeenCalledWith([relay], {
      kinds: [1069],
      "#a": [`30168:${formPubkey}:${formId}`],
    });
  });

  it("decrypts encrypted responses with the form's secret key", async () => {
    const event = encryptedResponse(100);
    querySync.mockResolvedValue([event]);
    const [response] = await sdk.fetchResponses(naddr, nkeys);
    expect(response).toEqual({
      id: event.id,
      pubkey: event.pubkey,
      createdAt: 100,
      responses: answers,
      event,
    });
  });

  it("reads unencrypted responses from the event tags", async () => {
    querySync.mockResolvedValue([plainResponse(100)]);
    const [response] = await sdk.fetchResponses(naddr);
    expect(response.responses).toEqual(answers);
  });

  it("returns encrypted responses with null answers when they can't be decrypted", async () => {
    const wrongKey = encodeNKeys({
      secretKey: bytesToHex(generateSecretKey()),
    });
    querySync.mockResolvedValue([encryptedResponse(100)]);
    expect((await sdk.fetchResponses(naddr))[0].responses).toBeNull();
    expect((await sdk.fetchResponses(naddr, wrongKey))[0].responses).toBeNull();
  });

  it("returns responses newest first", async () => {
    querySync.mockResolvedValue([
      plainResponse(100),
      plainResponse(300),
      plainResponse(200),
    ]);
    const responses = await sdk.fetchResponses(naddr, nkeys);
    expect(responses.map((r) => r.createdAt)).toEqual([300, 200, 100]);
  });
});
