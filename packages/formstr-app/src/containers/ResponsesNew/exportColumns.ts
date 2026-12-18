import type { Tag } from "../../nostr/types";

const metadataColumns = ["key", "createdAt", "authorPubkey", "responsesCount"];

export function createExportColumnLookup(formSpec: Tag[]) {
  const fields = formSpec
    .filter(([type]) => type === "field")
    .map(([, fieldId, , label]) => [
      fieldId,
      label || `Question ID: ${fieldId}`,
    ]);
  const originalLabels = new Set(fields.map(([, label]) => label));
  const columnsById = new Map<string, string>();
  const used = new Set(metadataColumns);

  const getColumn = (fieldId: string, label: string): string => {
    const existing = columnsById.get(fieldId);
    if (existing !== undefined) return existing;

    let column = label;
    if (used.has(column)) {
      let suffix = 2;
      do {
        column = `${label} (${suffix++})`;
      } while (used.has(column) || originalLabels.has(column));
    }
    used.add(column);
    columnsById.set(fieldId, column);
    return column;
  };

  for (const [fieldId, label] of fields) getColumn(fieldId, label);
  return getColumn;
}
