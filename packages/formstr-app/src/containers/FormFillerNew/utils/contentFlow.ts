import { AnswerTypes, Field } from "../../../nostr/types";
import { SectionData } from "../../CreateFormNew/providers/FormBuilder/typeDefs";
import { SUBMIT_SECTION_TARGET } from "../../CreateFormNew/components/QuestionCard/InputElements/OptionTypes/types";
import {
  normalizeChoices,
  parseChoiceSettings,
} from "../../CreateFormNew/components/QuestionCard/InputElements/OptionTypes/utils";
import { FormValues } from "../validations";

// Content item can be either a section or a group of individual questions
export interface ContentItem {
  type: "section" | "questions";
  id: string;
  title: string;
  description?: string;
  fields: Field[];
  sectionData?: SectionData;
}

export type StepNavigationTarget =
  | { type: "step"; stepIndex: number }
  | { type: "submit" };

/**
 * Builds the ordered flow of steps for the form filler.
 * - Without sections: a single step containing every field.
 * - With sections: unsectioned questions are grouped into a leading step,
 *   followed by one step per section (in section order). Empty sections
 *   are skipped.
 */
export const createContentFlow = (
  fields: Field[],
  sections: SectionData[],
  t: (key: string) => string,
): ContentItem[] => {
  if (!sections.length) {
    return [
      {
        type: "questions",
        id: "all-questions",
        title: t("common.labels.formQuestions"),
        fields,
      },
    ];
  }

  const contentItems: ContentItem[] = [];
  const sectionedQuestionIds = new Set(
    sections.flatMap((section) => section.questionIds),
  );

  // Unsectioned questions are grouped into a leading step
  const unsectionedFields = fields.filter(
    (field) => !sectionedQuestionIds.has(field[1]),
  );

  if (unsectionedFields.length > 0) {
    contentItems.push({
      type: "questions",
      id: "unsectioned-questions",
      title: t("common.labels.generalQuestions"),
      description: t("common.labels.generalQuestionsDescription"),
      fields: unsectionedFields,
    });
  }

  sections.forEach((section) => {
    const sectionQuestionIds = new Set(section.questionIds);
    const sectionFields = fields.filter((field) =>
      sectionQuestionIds.has(field[1]),
    );

    if (sectionFields.length > 0) {
      contentItems.push({
        type: "section",
        id: section.id,
        title: section.title,
        description: section.description,
        fields: sectionFields,
        sectionData: section,
      });
    }
  });

  return contentItems;
};

/**
 * Resolves where continuing from `currentStep` leads based on single-choice
 * (`radioButton` / `dropdown`) option routing rules and current `values`.
 * Falls back to the next linear step (or submit on the last step) when no
 * matching rule exists or a referenced target section is missing/empty.
 */
export const resolveStepNavigation = (
  contentItems: ContentItem[],
  currentStep: number,
  values: FormValues = {},
): StepNavigationTarget => {
  const currentItem = contentItems[currentStep];
  if (currentItem) {
    for (const field of currentItem.fields) {
      let renderElement: string | undefined;
      try {
        const parsed = JSON.parse(field[5] || "{}") as {
          renderElement?: string;
        };
        renderElement = parsed?.renderElement;
      } catch {
        renderElement = undefined;
      }
      if (
        renderElement !== AnswerTypes.radioButton &&
        renderElement !== AnswerTypes.dropdown
      ) {
        continue;
      }

      const selectedChoiceId = values[field[1]]?.[0];
      if (!selectedChoiceId) continue;

      const choices = normalizeChoices(field[4]);
      const matched = choices.find((c) => c[0] === selectedChoiceId);
      if (!matched) continue;

      const { nextSectionId } = parseChoiceSettings(matched[2]);
      if (!nextSectionId) continue;

      if (nextSectionId === SUBMIT_SECTION_TARGET) {
        return { type: "submit" };
      }

      const targetIndex = contentItems.findIndex(
        (item) => item.id === nextSectionId,
      );
      if (targetIndex !== -1 && targetIndex !== currentStep) {
        return { type: "step", stepIndex: targetIndex };
      }
    }
  }

  if (currentStep + 1 < contentItems.length) {
    return { type: "step", stepIndex: currentStep + 1 };
  }
  return { type: "submit" };
};

/**
 * Decides where a click on the step indicator can take the user.
 * - Visited/completed (or earlier when no explicit visited set is supplied): jump freely.
 * - The resolved next step: allowed via validation ("validate").
 * - Anything else (skipped or further ahead): not allowed ("none").
 */
export const stepClickAction = (
  stepIndex: number,
  currentStep: number,
  completedSteps: ReadonlySet<number>,
  nextStepIndex: number | null = currentStep + 1,
  visitedSteps?: ReadonlySet<number>,
): "jump" | "validate" | "none" => {
  if (stepIndex === currentStep) return "none";
  if (visitedSteps) {
    if (visitedSteps.has(stepIndex) || completedSteps.has(stepIndex)) {
      return "jump";
    }
  } else if (stepIndex < currentStep || completedSteps.has(stepIndex)) {
    return "jump";
  }
  if (nextStepIndex !== null && stepIndex === nextStepIndex) return "validate";
  return "none";
};
