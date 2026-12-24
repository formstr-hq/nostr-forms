import { FormControl, MenuItem, Select } from "@mui/material";
import { useTranslation } from "react-i18next";
import useFormBuilderContext from "../../../../hooks/useFormBuilderContext";
import { SUBMIT_SECTION_TARGET } from "./types";

interface OptionSectionSelectProps {
  value?: string;
  onChange: (nextSectionId: string | undefined) => void;
  native?: boolean;
}

/**
 * Compact selector rendered per choice in single-choice / dropdown builders
 * when the form has sections, allowing each answer to jump to a specific
 * section or straight to submission.
 */
export const OptionSectionSelect: React.FC<OptionSectionSelectProps> = ({
  value,
  onChange,
  native = false,
}) => {
  const { t } = useTranslation();
  const builderCtx = useFormBuilderContext();
  const sections = builderCtx?.sections || [];

  if (!sections.length) return null;

  const isValidTarget =
    value === SUBMIT_SECTION_TARGET ||
    sections.some((section) => section.id === value);
  const selectedValue = isValidTarget && value ? value : "";

  const label = t("builder.sectionRouting.goToSection");
  const nextLabel = t("builder.sectionRouting.nextSection");
  const submitLabel = t("builder.sectionRouting.submitForm");

  return (
    <FormControl
      size="small"
      sx={{ minWidth: 165, maxWidth: 210 }}
      onClick={(e) => e.stopPropagation()}
    >
      <Select
        native={native}
        value={selectedValue}
        displayEmpty
        onChange={(e) => {
          const next = e.target.value;
          onChange(next ? next : undefined);
        }}
        inputProps={{ "aria-label": label }}
        sx={{ fontSize: 12 }}
      >
        {native ? (
          <>
            <option value="">{nextLabel}</option>
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.title || t("builder.questionCard.untitledSection")}
              </option>
            ))}
            <option value={SUBMIT_SECTION_TARGET}>{submitLabel}</option>
          </>
        ) : (
          [
            <MenuItem key="__next__" value="" sx={{ fontSize: 13 }}>
              {nextLabel}
            </MenuItem>,
            ...sections.map((section) => (
              <MenuItem
                key={section.id}
                value={section.id}
                sx={{ fontSize: 13 }}
              >
                {section.title || t("builder.questionCard.untitledSection")}
              </MenuItem>
            )),
            <MenuItem
              key={SUBMIT_SECTION_TARGET}
              value={SUBMIT_SECTION_TARGET}
              sx={{ fontSize: 13 }}
            >
              {submitLabel}
            </MenuItem>,
          ]
        )}
      </Select>
    </FormControl>
  );
};
