import { encodeNKeys, decodeNKeys } from "../src/sdk/utils/nkeys";
import { stripHtml, getOrderedFieldIds } from "../src/sdk/utils/helper";
import { validateResponse } from "../src/sdk/validateResponse";
import { NormalizedForm } from "../src/sdk/types";

describe("nkeys", () => {
  it("encodes and decodes a single key", () => {
    const encoded = encodeNKeys({ viewKey: "ab".repeat(32) });
    expect(encoded.startsWith("nkeys1")).toBe(true);
    expect(decodeNKeys(encoded)).toEqual({ viewKey: "ab".repeat(32) });
  });

  it("encodes and decodes multiple keys", () => {
    const keys = {
      secretKey: "11".repeat(32),
      viewKey: "22".repeat(32),
    };
    const encoded = encodeNKeys(keys);
    expect(decodeNKeys(encoded)).toEqual(keys);
  });

  it("handles an empty key map", () => {
    const encoded = encodeNKeys({});
    expect(decodeNKeys(encoded)).toEqual({});
  });

  it("throws on malformed bech32 input", () => {
    expect(() => decodeNKeys("not-valid-nkeys")).toThrow();
  });
});

describe("helper", () => {
  describe("stripHtml", () => {
    it("strips HTML tags and collapses whitespace", () => {
      expect(stripHtml("<p>Hello   <b>world</b></p>")).toBe("Hello world");
    });

    it("returns an empty string for undefined or empty input", () => {
      expect(stripHtml(undefined)).toBe("");
      expect(stripHtml("")).toBe("");
    });
  });

  describe("getOrderedFieldIds", () => {
    const baseForm: NormalizedForm = {
      id: "f1",
      name: "Test",
      pubkey: "pk",
      fields: {},
      fieldOrder: ["q1", "q2", "q3"],
      settings: {},
      relays: [],
    };

    it("falls back to fieldOrder when sections are absent or empty", () => {
      expect(getOrderedFieldIds(baseForm)).toEqual(["q1", "q2", "q3"]);
      expect(getOrderedFieldIds({ ...baseForm, sections: [] })).toEqual([
        "q1",
        "q2",
        "q3",
      ]);
    });

    it("orders field IDs by ascending section order", () => {
      const formWithSections: NormalizedForm = {
        ...baseForm,
        sections: [
          { id: "s2", title: "Second", questionIds: ["q3"], order: 1 },
          { id: "s1", title: "First", questionIds: ["q1", "q2"], order: 0 },
        ],
      };
      expect(getOrderedFieldIds(formWithSections)).toEqual(["q1", "q2", "q3"]);
    });
  });
});

describe("validateResponse", () => {
  const sampleForm: NormalizedForm = {
    id: "form1",
    name: "Survey",
    pubkey: "pk",
    fieldOrder: ["name", "bio", "matrix"],
    settings: {},
    relays: [],
    fields: {
      name: {
        id: "name",
        type: "text",
        labelHtml: "Name",
        config: { required: true },
      },
      bio: {
        id: "bio",
        type: "text",
        labelHtml: "Bio",
        config: { required: false },
      },
      matrix: {
        id: "matrix",
        type: "grid",
        labelHtml: "Ratings",
        options: {
          columns: [
            ["c1", "Low"],
            ["c2", "High"],
          ],
          rows: [
            ["r1", "Quality"],
            ["r2", "Speed"],
          ],
        } as unknown as NormalizedForm["fields"][string]["options"],
        config: { required: true },
      },
    },
  };

  it("passes when all required text and grid rows are answered", () => {
    expect(
      validateResponse(sampleForm, {
        name: "Alice",
        matrix: JSON.stringify({ r1: "c1", r2: "c2" }),
      }),
    ).toBe(true);
  });

  it("throws when a required standard field is missing", () => {
    expect(() =>
      validateResponse(sampleForm, {
        matrix: JSON.stringify({ r1: "c1", r2: "c2" }),
      }),
    ).toThrow("Required field missing: name");
  });

  it("throws when any row in a required grid field is unanswered", () => {
    expect(() =>
      validateResponse(sampleForm, {
        name: "Alice",
        matrix: JSON.stringify({ r1: "c1" }),
      }),
    ).toThrow("Required grid row missing: Ratings - r2");
  });
});
