import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { FormRenderer } from "./FormRenderer";
import { AnswerTypes, Field, Tag } from "../../nostr/types";
import { SUBMIT_SECTION_TARGET } from "../CreateFormNew/components/QuestionCard/InputElements/OptionTypes/types";
import { FormValues } from "./validations";

// Keep the test focused on FormRenderer's step logic
jest.mock("./FormFields", () => ({
  FormFields: ({
    fields,
    handleInput,
  }: {
    fields: Field[];
    handleInput: (id: string, val: string) => void;
  }) => (
    <div>
      <div data-testid="visible-fields">
        {fields.map((f) => f[1]).join(",")}
      </div>
      {fields.map((f) => {
        const cfg = JSON.parse(f[5] || "{}") as { renderElement?: string };
        if (cfg.renderElement === "radioButton") {
          const opts = JSON.parse(f[4] || "[]") as Array<[string, string]>;
          return opts.map((o) => (
            <button
              key={o[0]}
              type="button"
              onClick={() => handleInput(f[1], o[0])}
            >
              {o[1]}
            </button>
          ));
        }
        return null;
      })}
    </div>
  ),
}));
jest.mock("./components", () => ({
  AutoSaveIndicator: () => null,
  FormSettingsPopover: () => null,
}));
// react-markdown's dependency tree uses package "exports" subpaths that
// jest 27 cannot resolve — the markdown renderer is irrelevant to step logic.
jest.mock("../../components/SafeMarkdown", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

i18n.use(initReactI18next).init({
  lng: "en",
  resources: {},
});

const sectionedTemplate: Tag[] = [
  ["name", "Sectioned form"],
  [
    "settings",
    JSON.stringify({
      sections: [
        { id: "s1", title: "Section One", questionIds: ["q2"] },
        { id: "s2", title: "Section Two", questionIds: ["q3"] },
      ],
    }),
  ],
  ["field", "q1", "First question", "text"],
  ["field", "q2", "Second question", "text"],
  ["field", "q3", "Third question", "text"],
];

const Harness = ({ formTemplate }: { formTemplate: Tag[] }) => (
  <FormRenderer
    formTemplate={formTemplate}
    onInput={() => {}}
    footer={<button type="submit">Submit form</button>}
  />
);

const visibleFields = () => screen.getByTestId("visible-fields").textContent;

describe("FormRenderer sections", () => {
  it("renders the stepper with section titles and starts on the first step", () => {
    render(<Harness formTemplate={sectionedTemplate} />);

    expect(screen.getByText("Section One")).toBeInTheDocument();
    expect(screen.getByText("Section Two")).toBeInTheDocument();
    expect(visibleFields()).toBe("q1");
  });

  it("advances to the next section on Continue and back on Back", async () => {
    render(<Harness formTemplate={sectionedTemplate} />);

    await userEvent.click(screen.getByText(/continue/i));
    await waitFor(() => expect(visibleFields()).toBe("q2"));

    await userEvent.click(screen.getByText(/back/i));
    await waitFor(() => expect(visibleFields()).toBe("q1"));
  });

  it("only shows the footer on the last step", async () => {
    render(<Harness formTemplate={sectionedTemplate} />);

    expect(screen.queryByText("Submit form")).not.toBeInTheDocument();

    await userEvent.click(screen.getByText(/continue/i));
    await waitFor(() => expect(visibleFields()).toBe("q2"));
    await userEvent.click(screen.getByText(/continue/i));
    await waitFor(() => expect(visibleFields()).toBe("q3"));

    expect(screen.getByText("Submit form")).toBeInTheDocument();
  });

  it("clicking the next step validates and advances (previously dead code)", async () => {
    render(<Harness formTemplate={sectionedTemplate} />);

    await userEvent.click(screen.getByText("Section One"));
    await waitFor(() => expect(visibleFields()).toBe("q2"));
  });

  it("does not allow skipping ahead more than one step", async () => {
    render(<Harness formTemplate={sectionedTemplate} />);

    await userEvent.click(screen.getByText("Section Two"));
    // stays on the first step
    expect(visibleFields()).toBe("q1");
  });

  it("allows jumping back to an earlier step via the stepper", async () => {
    render(<Harness formTemplate={sectionedTemplate} />);

    await userEvent.click(screen.getByText(/continue/i));
    await waitFor(() => expect(visibleFields()).toBe("q2"));

    await userEvent.click(screen.getByText("common.labels.generalQuestions"));
    await waitFor(() => expect(visibleFields()).toBe("q1"));
  });

  it("supports conditional section jumps, Back history, and early submit", async () => {
    const routedTemplate: Tag[] = [
      ["name", "Branched form"],
      [
        "settings",
        JSON.stringify({
          sections: [
            { id: "s0", title: "Start", questionIds: ["q1"] },
            { id: "s1", title: "Skipped", questionIds: ["q2"] },
            { id: "s2", title: "End", questionIds: ["q3"] },
          ],
        }),
      ],
      [
        "field",
        "q1",
        "option",
        "Route?",
        JSON.stringify([
          ["go-end", "Jump to End", JSON.stringify({ nextSectionId: "s2" })],
          [
            "go-submit",
            "End immediately",
            JSON.stringify({ nextSectionId: SUBMIT_SECTION_TARGET }),
          ],
        ]),
        JSON.stringify({ renderElement: AnswerTypes.radioButton }),
      ],
      ["field", "q2", "text", "Skipped Q", "[]", "{}"],
      ["field", "q3", "text", "End Q", "[]", "{}"],
    ];

    const onActiveFieldsChange = jest.fn();
    const ControlledHarness = () => {
      const [vals, setVals] = useState<FormValues>({});
      return (
        <FormRenderer
          formTemplate={routedTemplate}
          values={vals}
          onInput={(id, ans) =>
            setVals((p) => ({ ...p, [id]: [ans, undefined] }))
          }
          onActiveFieldsChange={onActiveFieldsChange}
          footer={<button type="submit">Submit form</button>}
        />
      );
    };

    render(<ControlledHarness />);
    expect(visibleFields()).toBe("q1");

    // Pick "End immediately" -> Submit appears right on first step
    userEvent.click(screen.getByText("End immediately"));
    expect(screen.getByText("Submit form")).toBeInTheDocument();

    // Pick "Jump to End" -> Continue jumps directly to s2 (q3), skipping s1 (q2)
    userEvent.click(screen.getByText("Jump to End"));
    userEvent.click(screen.getByText(/continue/i));
    await waitFor(() => expect(visibleFields()).toBe("q3"));
    expect(screen.getByText("Submit form")).toBeInTheDocument();

    const calls = onActiveFieldsChange.mock.calls as Array<[Field[]]>;
    const latestActive = calls[calls.length - 1][0];
    expect(latestActive.map((f) => f[1])).toEqual(["q1", "q3"]);

    // Clicking Back returns to s0 (q1), NOT skipped s1 (q2)
    userEvent.click(screen.getByText(/back/i));
    await waitFor(() => expect(visibleFields()).toBe("q1"));
  });
});
