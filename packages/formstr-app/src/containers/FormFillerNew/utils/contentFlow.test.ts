import {
  createContentFlow,
  resolveStepNavigation,
  stepClickAction,
} from "./contentFlow";
import { AnswerTypes, Field } from "../../../nostr/types";
import { SectionData } from "../../CreateFormNew/providers/FormBuilder/typeDefs";
import { SUBMIT_SECTION_TARGET } from "../../CreateFormNew/components/QuestionCard/InputElements/OptionTypes/types";

const t = (key: string) => key;

const field = (id: string, label = id): Field =>
  ["field", id, label, "text"] as unknown as Field;

const choiceField = (
  id: string,
  renderElement: AnswerTypes.radioButton | AnswerTypes.dropdown,
  choices: Array<[string, string, string?]>,
): Field =>
  [
    "field",
    id,
    "option",
    id,
    JSON.stringify(choices),
    JSON.stringify({ renderElement }),
  ] as unknown as Field;

const section = (id: string, questionIds: string[], title = id): SectionData =>
  ({ id, title, questionIds }) as SectionData;

describe("createContentFlow", () => {
  it("returns a single step with all fields when there are no sections", () => {
    const flow = createContentFlow([field("q1"), field("q2")], [], t);

    expect(flow).toHaveLength(1);
    expect(flow[0].type).toBe("questions");
    expect(flow[0].id).toBe("all-questions");
    expect(flow[0].fields.map((f) => f[1])).toEqual(["q1", "q2"]);
  });

  it("groups unsectioned questions into a leading step", () => {
    const flow = createContentFlow(
      [field("q1"), field("q2"), field("q3")],
      [section("s1", ["q3"], "Section One")],
      t,
    );

    expect(flow).toHaveLength(2);
    expect(flow[0].type).toBe("questions");
    expect(flow[0].fields.map((f) => f[1])).toEqual(["q1", "q2"]);
    expect(flow[1].type).toBe("section");
    expect(flow[1].title).toBe("Section One");
    expect(flow[1].fields.map((f) => f[1])).toEqual(["q3"]);
  });

  it("keeps sections in their declared order", () => {
    const flow = createContentFlow(
      [field("q1"), field("q2"), field("q3")],
      [section("s2", ["q3"], "Second"), section("s1", ["q1", "q2"], "First")],
      t,
    );

    expect(flow.map((item) => item.title)).toEqual(["Second", "First"]);
  });

  it("skips sections that match no fields", () => {
    const flow = createContentFlow(
      [field("q1")],
      [
        section("s1", ["missing-question"], "Ghost"),
        section("s2", ["q1"], "Real"),
      ],
      t,
    );

    expect(flow).toHaveLength(1);
    expect(flow[0].id).toBe("s2");
  });

  it("omits the unsectioned group when every question is sectioned", () => {
    const flow = createContentFlow(
      [field("q1"), field("q2")],
      [section("s1", ["q1", "q2"])],
      t,
    );

    expect(flow).toHaveLength(1);
    expect(flow[0].type).toBe("section");
  });
});

describe("stepClickAction", () => {
  const completed = new Set<number>();

  it("allows jumping back to an earlier step", () => {
    expect(stepClickAction(0, 2, completed)).toBe("jump");
  });

  it("allows jumping to a completed step", () => {
    expect(stepClickAction(2, 0, new Set([2]))).toBe("jump");
  });

  it("requires validation to move exactly one step forward", () => {
    expect(stepClickAction(1, 0, completed)).toBe("validate");
  });

  it("rejects skipping ahead more than one step", () => {
    expect(stepClickAction(2, 0, completed)).toBe("none");
    expect(stepClickAction(3, 0, completed)).toBe("none");
  });

  it("ignores clicking the current step", () => {
    expect(stepClickAction(1, 1, completed)).toBe("none");
  });

  it("uses visitedSteps and resolved nextStepIndex when provided", () => {
    const visited = new Set([0]);
    expect(stepClickAction(2, 0, completed, 2, visited)).toBe("validate");
    expect(stepClickAction(1, 0, completed, 2, visited)).toBe("none");
    expect(stepClickAction(0, 2, new Set([0]), 3, new Set([0, 2]))).toBe(
      "jump",
    );
    expect(stepClickAction(1, 2, new Set([0]), 3, new Set([0, 2]))).toBe(
      "none",
    );
  });
});

describe("resolveStepNavigation", () => {
  const q1 = choiceField("q1", AnswerTypes.radioButton, [
    ["c1", "Go to S2", JSON.stringify({ nextSectionId: "s2" })],
    [
      "c2",
      "Finish now",
      JSON.stringify({ nextSectionId: SUBMIT_SECTION_TARGET }),
    ],
    ["c3", "Linear"],
    ["c4", "Broken", JSON.stringify({ nextSectionId: "missing-sec" })],
  ]);
  const qDrop = choiceField("qd", AnswerTypes.dropdown, [
    ["d1", "Jump to S2", JSON.stringify({ nextSectionId: "s2" })],
  ]);
  const flow = createContentFlow(
    [q1, qDrop, field("q2"), field("q3")],
    [
      section("s0", ["q1", "qd"], "Zero"),
      section("s1", ["q2"], "One"),
      section("s2", ["q3"], "Two"),
    ],
    t,
  );

  it("falls back to linear next step when unanswered or option has no rule", () => {
    expect(resolveStepNavigation(flow, 0, {})).toEqual({
      type: "step",
      stepIndex: 1,
    });
    expect(resolveStepNavigation(flow, 0, { q1: ["c3", undefined] })).toEqual({
      type: "step",
      stepIndex: 1,
    });
  });

  it("routes to the target section matched by radioButton or dropdown choice", () => {
    expect(resolveStepNavigation(flow, 0, { q1: ["c1", undefined] })).toEqual({
      type: "step",
      stepIndex: 2,
    });
    expect(resolveStepNavigation(flow, 0, { qd: ["d1", undefined] })).toEqual({
      type: "step",
      stepIndex: 2,
    });
  });

  it("routes directly to submit when option targets SUBMIT_SECTION_TARGET", () => {
    expect(resolveStepNavigation(flow, 0, { q1: ["c2", undefined] })).toEqual({
      type: "submit",
    });
  });

  it("falls back to linear next step when target section ID does not exist", () => {
    expect(resolveStepNavigation(flow, 0, { q1: ["c4", undefined] })).toEqual({
      type: "step",
      stepIndex: 1,
    });
  });

  it("returns submit on the final step when no override applies", () => {
    expect(resolveStepNavigation(flow, 2, {})).toEqual({ type: "submit" });
  });
});
