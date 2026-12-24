import { fireEvent, render, screen } from "@testing-library/react";
import { RadioButtonCreator } from "./RadioButtonCreator";
import { SUBMIT_SECTION_TARGET } from "./types";

let mockSections: Array<{ id: string; title: string; questionIds: string[] }> =
  [];

jest.mock("../../../../hooks/useFormBuilderContext", () => ({
  __esModule: true,
  default: () => ({
    sections: mockSections,
  }),
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

jest.mock(
  "../../../../../../components/SafeMarkdown/ColorfulMarkdownInput",
  () => ({
    ColorfulMarkdownTextarea: ({
      value,
      onChange,
      placeholder,
    }: {
      value: string;
      onChange: (val: string) => void;
      placeholder?: string;
    }) => (
      <input
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    ),
  }),
);

describe("RadioButtonCreator section routing", () => {
  it("hides section routing selectors when form has no sections", () => {
    mockSections = [];
    render(
      <RadioButtonCreator
        initialValues={[
          ["o1", "Yes"],
          ["o2", "No"],
        ]}
        onValuesChange={jest.fn()}
      />,
    );
    expect(
      screen.queryByLabelText("builder.sectionRouting.goToSection"),
    ).not.toBeInTheDocument();
  });

  it("updates option settings with nextSectionId when sections exist", () => {
    mockSections = [
      { id: "sec1", title: "Follow up", questionIds: [] },
      { id: "sec2", title: "Finish", questionIds: [] },
    ];
    const onValuesChange = jest.fn();

    render(
      <RadioButtonCreator
        initialValues={[
          ["o1", "Yes"],
          ["o2", "No"],
        ]}
        onValuesChange={onValuesChange}
      />,
    );

    const selectors = screen.getAllByRole("combobox", {
      name: "builder.sectionRouting.goToSection",
    });
    expect(selectors).toHaveLength(2);

    fireEvent.mouseDown(selectors[0]);
    fireEvent.click(screen.getByRole("option", { name: "Follow up" }));

    expect(onValuesChange).toHaveBeenLastCalledWith([
      ["o1", "Yes", JSON.stringify({ nextSectionId: "sec1" })],
      ["o2", "No"],
    ]);

    fireEvent.mouseDown(selectors[1]);
    fireEvent.click(
      screen.getByRole("option", { name: "builder.sectionRouting.submitForm" }),
    );

    expect(onValuesChange).toHaveBeenLastCalledWith([
      ["o1", "Yes", JSON.stringify({ nextSectionId: "sec1" })],
      ["o2", "No", JSON.stringify({ nextSectionId: SUBMIT_SECTION_TARGET })],
    ]);
  });
});
