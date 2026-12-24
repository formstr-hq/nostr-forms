export const SUBMIT_SECTION_TARGET = "__submit__";

export type Choice = [choiceId: string, label: string, settings?: string];

export type ChoiceSettings = {
  isOther?: boolean;
  nextSectionId?: string;
  [key: string]: unknown;
};
