import { createExportColumnLookup } from "./exportColumns";

describe("response export columns", () => {
  it("keeps repeated labels distinct even when a response skips a field", () => {
    const column = createExportColumnLookup([
      ["field", "first", "text", "Name"],
      ["field", "second", "text", "Name"],
    ]);

    expect(column("second", "Name")).toBe("Name (2)");
    expect(column("first", "Name")).toBe("Name");
    expect(column("second", "Name")).toBe("Name (2)");
  });

  it("reserves metadata and existing suffixed question labels", () => {
    const column = createExportColumnLookup([
      ["field", "first", "text", "Name"],
      ["field", "second", "text", "Name"],
      ["field", "third", "text", "Name (2)"],
      ["field", "fourth", "text", "createdAt"],
    ]);

    expect(column("second", "Name")).toBe("Name (3)");
    expect(column("third", "Name (2)")).toBe("Name (2)");
    expect(column("fourth", "createdAt")).toBe("createdAt (2)");
  });

  it("keeps historical responses without a matching field distinct", () => {
    const column = createExportColumnLookup([
      ["field", "current", "text", "Question ID: removed"],
    ]);

    expect(column("removed", "Question ID: removed")).toBe(
      "Question ID: removed (2)",
    );
    expect(column("current", "Question ID: removed")).toBe(
      "Question ID: removed",
    );
  });
});
