import {
  Event,
  EventTemplate,
  generateSecretKey,
  getPublicKey,
  nip19,
  nip44,
  verifyEvent,
} from "nostr-tools";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { FormstrSDK, createEphemeralSigner } from "../src/sdk/FormstrSDK";
import { FormsSigner, Tag } from "../src/sdk/types";
import { decodeNKeys, encodeNKeys } from "../src/sdk/utils/nkeys";
import { pool } from "../src/sdk/pool";
import { fetchFormTemplate } from "../src/sdk/utils/fetchFormTemplate";

jest.mock("../src/sdk/pool", () => ({
  pool: {
    get: jest.fn(),
    publish: jest.fn(),
    querySync: jest.fn(),
  },
}));

jest.mock("../src/sdk/utils/fetchFormTemplate", () => {
  const actual = jest.requireActual("../src/sdk/utils/fetchFormTemplate");
  return {
    ...actual,
    fetchFormTemplate: jest.fn(),
  };
});

const mockedPool = pool as jest.Mocked<typeof pool>;
const mockedFetchFormTemplate = fetchFormTemplate as jest.Mock;

function makeTestSigner(): FormsSigner {
  const sk = generateSecretKey();
  const pk = getPublicKey(sk);
  const { finalizeEvent } = require("nostr-tools");
  return {
    getPublicKey: async () => pk,
    signEvent: async (tpl: EventTemplate) => finalizeEvent(tpl, sk),
    nip44Encrypt: async (recipientPk: string, plaintext: string) => {
      const key = nip44.v2.utils.getConversationKey(sk, recipientPk);
      return nip44.v2.encrypt(plaintext, key);
    },
    nip44Decrypt: async (senderPk: string, ciphertext: string) => {
      const key = nip44.v2.utils.getConversationKey(sk, senderPk);
      return nip44.v2.decrypt(ciphertext, key);
    },
  };
}

describe("FormstrSDK", () => {
  const sdk = new FormstrSDK();

  beforeEach(() => {
    mockedPool.get.mockReset();
    mockedPool.publish.mockReset();
    mockedPool.querySync.mockReset();
    mockedFetchFormTemplate.mockReset();
  });

  describe("normalizeForm & renderHtml", () => {
    it("normalizes fields, options, relays, and ordered sections", () => {
      const raw: Tag[] = [
        ["d", "form-1"],
        ["name", "<b>Customer</b> Feedback"],
        ["pubkey", "author-pk"],
        ["relay", "wss://relay.one"],
        ["relay", "wss://relay.two"],
        [
          "settings",
          JSON.stringify({
            description: "<p>Tell us more</p>",
            sections: [
              { id: "s2", title: "Step 2", questionIds: ["q2"], order: 1 },
              { id: "s1", title: "Step 1", questionIds: ["q1"], order: 0 },
            ],
          }),
        ],
        ["field", "q1", "text", "Your Name", "[]", '{"required":true}'],
        [
          "field",
          "q2",
          "option",
          "Rating",
          JSON.stringify([
            ["o1", "<i>Good</i>"],
            ["o2", "Great"],
          ]),
          "{}",
        ],
      ];

      const form = sdk.normalizeForm(raw);

      expect(form.id).toBe("form-1");
      expect(form.name).toBe("Customer Feedback");
      expect(form.pubkey).toBe("author-pk");
      expect(form.relays).toEqual(["wss://relay.one", "wss://relay.two"]);
      expect(form.fieldOrder).toEqual(["q1", "q2"]);
      expect(form.fields.q2.options).toEqual([
        { id: "o1", labelHtml: "Good", config: undefined },
        { id: "o2", labelHtml: "Great", config: undefined },
      ]);
      expect(form.blocks).toEqual([
        {
          type: "intro",
          title: "Customer Feedback",
          description: "Tell us more",
        },
        {
          type: "section",
          id: "s1",
          title: "Step 1",
          description: undefined,
          questionIds: ["q1"],
          order: 0,
        },
        {
          type: "section",
          id: "s2",
          title: "Step 2",
          description: undefined,
          questionIds: ["q2"],
          order: 1,
        },
      ]);
    });

    it("falls back to an implicit section when settings have no sections", () => {
      const form = sdk.normalizeForm([
        ["d", "simple"],
        ["name", "Simple"],
        ["field", "q1", "label", "Read this", "[]", "{}"],
      ]);

      expect(form.blocks).toHaveLength(2);
      expect(form.blocks?.[1]).toMatchObject({
        type: "section",
        id: "default",
        questionIds: ["q1"],
      });
    });

    it("renders neutral HTML for text, option, label, and grid fields", () => {
      const form = sdk.normalizeForm([
        ["d", "html-1"],
        ["name", "HTML Form"],
        ["field", "q1", "text", "Name", "[]", "{}"],
        ["field", "q2", "option", "Pick", '[["a","A"],["b","B"]]', "{}"],
        ["field", "q3", "label", "Note", "[]", "{}"],
      ]);
      // Attach grid field shape expected by renderHtml
      form.fields.q4 = {
        id: "q4",
        type: "grid",
        labelHtml: "Matrix",
        config: { allowMultiplePerRow: true },
        options: {
          columns: [["c1", "Col 1"]],
          rows: [["r1", "Row 1"]],
        } as unknown as typeof form.fields.q4.options,
      };
      form.blocks?.push({
        type: "section",
        id: "extra",
        questionIds: ["q4"],
        order: 1,
      });

      const rendered = sdk.renderHtml(form);
      const html = rendered.html?.form ?? "";

      expect(html).toContain('<form id="form-html-1">');
      expect(html).toContain('<input type="text" name="q1" />');
      expect(html).toContain('<input type="radio" name="q2" value="a" />');
      expect(html).toContain("<p>Note</p>");
      expect(html).toContain(
        '<input\n                        type="checkbox"\n                        name="q4_r1"\n                        value="c1"',
      );
      expect(html).toContain('id="form-submit-html-1"');
    });

    it("wires form submit via attachSubmitListener and invokes callbacks", async () => {
      const formSk = generateSecretKey();
      const sampleForm = sdk.normalizeForm([
        ["d", "dom-1"],
        ["name", "DOM Form"],
        ["pubkey", getPublicKey(formSk)],
        ["relay", "wss://relay.one"],
        ["field", "q1", "text", "Name", "[]", "{}"],
      ]);

      let submitHandler:
        | ((e: { preventDefault: () => void }) => Promise<void>)
        | null = null;
      const origDoc = (globalThis as any).document;
      const origFormData = (globalThis as any).FormData;

      (globalThis as any).document = {
        getElementById: jest.fn().mockReturnValue({
          addEventListener: (_evt: string, fn: any) => {
            submitHandler = fn;
          },
        }),
      };
      (globalThis as any).FormData = jest.fn().mockImplementation(() => ({
        forEach: (cb: (v: string, k: string) => void) => cb("Alice", "q1"),
      }));

      try {
        mockedPool.publish.mockReturnValueOnce([Promise.resolve("ok")]);
        const onSuccess = jest.fn();
        sdk.attachSubmitListener(sampleForm, undefined, { onSuccess });

        expect(submitHandler).not.toBeNull();
        const preventDefault = jest.fn();
        await submitHandler!({ preventDefault });

        expect(preventDefault).toHaveBeenCalled();
        expect(onSuccess).toHaveBeenCalledWith(
          expect.objectContaining({
            relays: ["wss://relay.one"],
            event: expect.objectContaining({ kind: 1069 }),
          }),
        );

        mockedPool.publish.mockReturnValueOnce([
          Promise.reject(new Error("relay down")),
        ]);
        const onError = jest.fn();
        sdk.attachSubmitListener(sampleForm, undefined, { onError });
        await submitHandler!({ preventDefault: jest.fn() });
        expect(onError).toHaveBeenCalled();
      } finally {
        (globalThis as any).document = origDoc;
        (globalThis as any).FormData = origFormData;
      }
    });
  });

  describe("fetchForm & fetchFormWithViewKey", () => {
    it("returns normalized form or fallback when not found", async () => {
      mockedFetchFormTemplate.mockResolvedValueOnce(null);
      const missing = await sdk.fetchForm("naddr1missing");
      expect(missing.name).toBe("Form Not Found");

      mockedFetchFormTemplate.mockResolvedValueOnce([
        ["d", "id1"],
        ["name", "Private"],
      ]);
      const found = await sdk.fetchFormWithViewKey(
        "naddr1test",
        "ab".repeat(32),
      );
      expect(mockedFetchFormTemplate).toHaveBeenLastCalledWith(
        "naddr1test",
        encodeNKeys({ viewKey: "ab".repeat(32) }),
      );
      expect(found.name).toBe("Private");
    });
  });

  describe("submit", () => {
    const formSk = generateSecretKey();
    const formPk = getPublicKey(formSk);
    const sampleForm = sdk.normalizeForm([
      ["d", "sub-1"],
      ["name", "Submit Test"],
      ["pubkey", formPk],
      ["relay", "wss://relay.one"],
      ["relay", "wss://relay.two"],
      ["field", "q1", "text", "Name", "[]", "{}"],
      ["field", "q2", "option", "Tags", '[["a","A"],["b","B"]]', "{}"],
      ["field", "q3", "grid", "Grid", "[]", "{}"],
    ]);

    it("publishes an anonymously NIP-44 encrypted kind-1069 event", async () => {
      mockedPool.publish.mockReturnValueOnce([
        Promise.resolve("ok"),
        Promise.reject(new Error("down")),
      ]);

      const event = await sdk.submit(sampleForm, {
        q1: "Alice",
        q2: ["a", "b"],
        q3: { r1: "c1" },
      });

      expect(event.kind).toBe(1069);
      expect(verifyEvent(event)).toBe(true);
      expect(event.tags).toEqual([["a", `30168:${formPk}:sub-1`]]);

      const convKey = nip44.v2.utils.getConversationKey(formSk, event.pubkey);
      const decrypted = JSON.parse(nip44.v2.decrypt(event.content, convKey));
      expect(decrypted).toEqual([
        ["response", "q1", "Alice", "{}"],
        ["response", "q2", "a;b", "{}"],
        ["response", "q3", '{"r1":"c1"}', "{}"],
      ]);
    });

    it("uses the provided FormsSigner for identified submissions", async () => {
      const signer = makeTestSigner();
      const userPk = await signer.getPublicKey();
      mockedPool.publish.mockReturnValueOnce([
        Promise.resolve("ok"),
        Promise.resolve("ok"),
      ]);

      const event = await sdk.submit(sampleForm, { q1: "Bob" }, signer);
      expect(event.pubkey).toBe(userPk);
      expect(verifyEvent(event)).toBe(true);

      const convKey = nip44.v2.utils.getConversationKey(formSk, userPk);
      const decrypted = JSON.parse(nip44.v2.decrypt(event.content, convKey));
      expect(decrypted).toEqual([["response", "q1", "Bob", "{}"]]);
    });

    it("throws when all relays reject the response", async () => {
      mockedPool.publish.mockReturnValueOnce([
        Promise.reject(new Error("r1 fail")),
        Promise.reject(new Error("r2 fail")),
      ]);

      await expect(sdk.submit(sampleForm, { q1: "Fail" })).rejects.toThrow(
        "No relay accepted the response",
      );
    });
  });

  describe("createForm, saveToMyForms, and fetchMyForms", () => {
    it("creates a public form with plain tags when encrypt is false", async () => {
      const relays = ["wss://r1.example", "wss://r2.example"];
      mockedPool.publish.mockReturnValueOnce([
        Promise.resolve("ok"),
        Promise.reject(new Error("rejected")),
      ]);

      const res = await sdk.createForm(
        "Public Poll",
        [
          {
            label: "Favorite?",
            type: "radioButton",
            options: ["Yes", "No"],
            required: true,
          },
        ],
        { relays, encrypt: false },
      );

      expect(res.viewKeyHex).toBeUndefined();
      expect(res.formEvent.kind).toBe(30168);
      expect(res.formEvent.content).toBe("");
      expect(verifyEvent(res.formEvent)).toBe(true);
      expect(res.formEvent.tags).toContainEqual(["name", "Public Poll"]);
      expect(res.formEvent.tags).toContainEqual(["t", "public"]);
      expect(res.formRelays).toEqual({
        accepted: ["wss://r1.example"],
        rejected: ["wss://r2.example"],
      });
      const decoded = nip19.decode(res.naddr).data as nip19.AddressPointer;
      expect(decoded.relays).toEqual(["wss://r1.example"]);
    });

    it("creates an encrypted form and saves keys to MyForms when signer is provided", async () => {
      const signer = makeTestSigner();
      const relays = ["wss://r1.example"];
      mockedPool.get.mockResolvedValueOnce(null);
      mockedPool.publish
        .mockReturnValueOnce([Promise.resolve("ok")])
        .mockReturnValueOnce([Promise.resolve("ok")]);

      const res = await sdk.createForm(
        "Private Intake",
        [{ label: "Email", type: "shortText" }],
        { relays, signer },
      );

      expect(res.viewKeyHex).toBeDefined();
      expect(res.formEvent.content).not.toBe("");
      expect(res.formEvent.tags.some((t) => t[0] === "t")).toBe(false);
      expect(res.myFormsEvent?.kind).toBe(14083);
      expect(res.myFormsRelays).toEqual({ accepted: relays, rejected: [] });

      const decrypted = JSON.parse(
        await signer.nip44Decrypt(
          await signer.getPublicKey(),
          res.myFormsEvent!.content,
        ),
      );
      expect(decrypted).toHaveLength(1);
      expect(decrypted[0][0]).toBe("f");
      expect(decrypted[0][3]).toBe(`${res.signingKeyHex}:${res.viewKeyHex}`);
    });

    it("serializes concurrent saveToMyForms writes without losing entries", async () => {
      const signer = makeTestSigner();
      const userPk = await signer.getPublicKey();
      const relays = ["wss://r1.example"];
      let latestListEvent: Event | null = null;

      mockedPool.get.mockImplementation(async () => latestListEvent);
      mockedPool.publish.mockImplementation((_relays, event: Event) => {
        latestListEvent = event;
        return [Promise.resolve("ok")];
      });

      await Promise.all([
        sdk.saveToMyForms("pubA", "secA", "idA", relays, signer),
        sdk.saveToMyForms("pubB", "secB", "idB", relays, signer),
      ]);

      const saved = JSON.parse(
        await signer.nip44Decrypt(userPk, latestListEvent!.content),
      );
      expect(saved.map((e: string[]) => e[1])).toEqual([
        "pubA:idA",
        "pubB:idB",
      ]);
    });

    it("fetchMyForms returns summaries with naddr and nkeys", async () => {
      const signer = makeTestSigner();
      const userPk = await signer.getPublicKey();
      const formSk = generateSecretKey();
      const formPk = getPublicKey(formSk);
      const relays = ["wss://r1.example"];
      const { finalizeEvent } = require("nostr-tools");

      const listContent = await signer.nip44Encrypt(
        userPk,
        JSON.stringify([
          ["f", `${formPk}:f1`, relays[0], `${bytesToHex(formSk)}:view123`],
          ["f", `${formPk}:missing`, relays[0], bytesToHex(formSk)],
        ]),
      );
      const listEvent = await signer.signEvent({
        kind: 14083,
        created_at: 100,
        tags: [],
        content: listContent,
      });

      const formEvent = finalizeEvent(
        {
          kind: 30168,
          created_at: 100,
          tags: [
            ["d", "f1"],
            ["name", "Demo Form"],
            ["field", "q1", "text", "Q1", "[]", "{}"],
            ["relay", relays[0]],
          ],
          content: "",
        },
        formSk,
      );

      mockedPool.get.mockResolvedValueOnce(listEvent);
      mockedPool.querySync.mockResolvedValueOnce([formEvent]);

      const summaries = await sdk.fetchMyForms(signer, relays);
      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toMatchObject({
        formId: "f1",
        formPubkey: formPk,
        name: "Demo Form",
        fieldCount: 1,
        relay: relays[0],
      });
      expect(decodeNKeys(summaries[0].nkeys!)).toEqual({
        secretKey: bytesToHex(formSk),
        viewKey: "view123",
      });
    });
  });

  describe("createEphemeralSigner", () => {
    it("signs an EventTemplate with a valid verifiable signature", async () => {
      const sign = createEphemeralSigner();
      const signed = await sign({
        kind: 1069,
        content: "hello",
        tags: [],
        created_at: 100,
      });
      expect(verifyEvent(signed)).toBe(true);
    });
  });
});
