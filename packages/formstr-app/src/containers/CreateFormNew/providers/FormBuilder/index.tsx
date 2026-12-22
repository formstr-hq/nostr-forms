import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import {
  FormInitData,
  IFormBuilderContext,
  RelayItem,
  SectionData,
} from "./typeDefs";
import { generateQuestion } from "../../utils";
import { makeTag } from "../../../../utils/utility";
import { HEADER_MENU_KEYS } from "../../components/Header/config";
import { IFormSettings } from "../../components/FormSettings/types";
import { bytesToHex } from "@noble/hashes/utils.js";
import { getPublicKey } from "nostr-tools";
import { useNavigate } from "react-router-dom";
import { useProfileContext } from "../../../../hooks/useProfileContext";
import { notificationForm } from "../../../../services/emailNotifications";
import { createForm } from "../../../../nostr/createForm";
import {
  getItem,
  LOCAL_STORAGE_KEYS,
  setItem,
} from "../../../../utils/localStorage";
import { AnswerSettings, Field, Tag } from "../../../../nostr/types";
import { useSnackbar } from "../../../../providers/SnackbarProvider";
import { ProcessedFormData } from "../../components/AIFormGeneratorModal/aiProcessor";
import {
  sampleBackgrounds,
  sampleThankYouScreens,
} from "../../components/FormSettings/constants";
import { getDefaultRelays } from "../../../../nostr/common";
import { useTranslation } from "react-i18next";

const LOCAL_STORAGE_CUSTOM_RELAYS_KEY = "formstr:customRelays";

export const FormBuilderContext = React.createContext<IFormBuilderContext>({
  questionsList: [],
  initializeForm: () => null,
  saveForm: () => Promise.resolve(),
  editQuestion: () => null,
  addQuestion: () => null,
  deleteQuestion: () => null,
  questionIdInFocus: undefined,
  setQuestionIdInFocus: () => null,
  formSettings: { titleImageUrl: "", formId: "" },
  updateFormSetting: () => null,
  updateFormTitleImage: () => null,
  closeSettingsOnOutsideClick: () => null,
  closeMenuOnOutsideClick: () => null,
  isRightSettingsOpen: false,
  isLeftMenuOpen: false,
  setIsLeftMenuOpen: () => null,
  toggleSettingsWindow: () => null,
  formName: "",
  updateFormName: () => null,
  updateQuestionsList: () => null,
  getFormSpec: () => [],
  saveDraft: () => null,
  selectedTab: HEADER_MENU_KEYS.BUILDER,
  setSelectedTab: () => {},
  bottomElementRef: null,
  relayList: [],
  editList: null,
  setEditList: () => null,
  viewList: null,
  setViewList: () => null,
  isRelayManagerModalOpen: false,
  toggleRelayManagerModal: () => null,
  addRelayToList: () => null,
  editRelayInList: () => null,
  deleteRelayFromList: () => null,
  isAiModalOpen: false,
  setIsAiModalOpen: () => null,
  handleAIFormGenerated: () => null,
  isImportModalVisible: false,
  setIsImportModalVisible: () => null,
  sections: [],
  addSection: () => ({ id: "", title: "", questionIds: [] }),
  updateSection: () => {},
  removeSection: () => {},
  moveQuestionToSection: () => {},
  getSectionForQuestion: () => null,
  reorderSections: () => {},
});

const createInitialFormSettings = (
  t: (key: string, options?: Record<string, unknown>) => string,
): IFormSettings => ({
  titleImageUrl: sampleBackgrounds[0],
  description: t("builder.initialDescription"),
  thankYouPage: true,
  formId: makeTag(6),
  encryptForm: true,
  viewKeyInUrl: true,
  sections: [],
  cardTransparency: 1,
  formstrBranding: true,
  thankYouScreenImageUrl: sampleThankYouScreens[0],
  disablePreview: false,
});

const getDefaultSectionTitle = (
  t: (key: string, options?: Record<string, unknown>) => string,
  sectionNumber: number,
) => t("builder.defaults.sectionTitle", { number: sectionNumber });

export default function FormBuilderProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { showMessage } = useSnackbar();
  const initialFormSettings = useMemo(() => createInitialFormSettings(t), [t]);
  const { userRelays } = useProfileContext();

  const [questionsList, setQuestionsList] = useState<Array<Field>>([
    generateQuestion(),
  ]);
  const [questionIdInFocus, setQuestionIdInFocus] = useState<
    string | undefined
  >();
  const [formSettings, setFormSettings] =
    useState<IFormSettings>(initialFormSettings);
  const [isRightSettingsOpen, setIsRightSettingsOpen] = useState(false);
  const [isLeftMenuOpen, setIsLeftMenuOpen] = useState(false);
  const [formName, setFormName] = useState<string>(t("builder.initialTitle"));
  const bottomElement = useRef<HTMLDivElement>(null);
  const { pubkey: userPubkey } = useProfileContext();
  const [editList, setEditList] = useState<Set<string>>(
    new Set(userPubkey ? [userPubkey] : []),
  );
  const [viewList, setViewList] = useState<Set<string>>(new Set([]));
  const [selectedTab, setSelectedTab] = useState<string>(
    HEADER_MENU_KEYS.BUILDER,
  );
  const [publishedId, setPublishedId] = useState<string>();
  const [secretKey, setSecretKey] = useState<string | null>(null);
  const [viewKey, setViewKey] = useState<string | null | undefined>(null);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isImportModalVisible, setIsImportModalVisible] = useState(false);
  const navigate = useNavigate();
  const [sections, setSections] = useState<SectionData[]>([]);

  const [relayList, setRelayList] = useState<RelayItem[]>([]);
  const [isRelayManagerModalOpen, setIsRelayManagerModalOpen] = useState(false);

  useEffect(() => {
    let baseList: RelayItem[];
    const storedUserManagedRelays = getItem<RelayItem[]>(
      LOCAL_STORAGE_CUSTOM_RELAYS_KEY,
    );

    if (userRelays && userRelays.length > 0) {
      baseList = userRelays.map((url) => {
        const existingStoredRelay = storedUserManagedRelays?.find(
          (r) => r.url === url,
        );
        return existingStoredRelay || { url, tempId: makeTag(6) };
      });
    } else if (storedUserManagedRelays) {
      baseList = storedUserManagedRelays;
    } else {
      baseList = [];
    }

    const defaultRelayUrls = getDefaultRelays();
    const finalRelayList = [...baseList];
    const baseListUrls = new Set(baseList.map((r) => r.url));

    defaultRelayUrls.forEach((defaultUrl) => {
      if (!baseListUrls.has(defaultUrl)) {
        const existingStoredDefault = storedUserManagedRelays?.find(
          (r) => r.url === defaultUrl,
        );
        if (existingStoredDefault) {
          finalRelayList.push(existingStoredDefault);
        } else {
          finalRelayList.push({ url: defaultUrl, tempId: makeTag(6) });
        }
      }
    });

    const uniqueRelayMap = new Map<string, RelayItem>();
    baseList.forEach((relay) => uniqueRelayMap.set(relay.url, relay));
    finalRelayList.forEach((relay) => {
      if (!uniqueRelayMap.has(relay.url)) {
        uniqueRelayMap.set(relay.url, relay);
      }
    });
    const uniqueFinalRelayList = Array.from(uniqueRelayMap.values());

    setRelayList(uniqueFinalRelayList);
  }, [userRelays]);

  // Section management functions
  const addSection = useCallback(
    (title?: string, description = ""): SectionData => {
      const sectionNumber = sections.length + 1;
      const defaultTitle = title || getDefaultSectionTitle(t, sectionNumber);

      const newSection: SectionData = {
        id: makeTag(8),
        title: defaultTitle,
        description,
        questionIds: [],
        order: sections.length,
      };

      setSections((prev) => [...prev, newSection]);

      // Enable sections in form settings if first section
      // if (sections.length === 0) {
      //   updateFormSetting({ enableSections: true });
      // }

      return newSection;
    },
    [sections.length, t],
  );

  const updateSection = useCallback(
    (id: string, updates: Partial<SectionData>) => {
      setSections((prev) =>
        prev.map((section) =>
          section.id === id ? { ...section, ...updates } : section,
        ),
      );
    },
    [],
  );

  const removeSection = useCallback(
    (id: string) => {
      setSections((prev) => {
        const sectionToRemove = prev.find((s) => s.id === id);
        const remaining = prev.filter((section) => section.id !== id);

        // If this was the last section, disable sections feature
        // if (remaining.length === 0) {
        //   updateFormSetting({ enableSections: false });
        //   return remaining;
        // }

        // Renumber the remaining sections
        const renumberedSections = remaining.map((section, index) => {
          const sectionNumber = index + 1;
          const isDefaultTitle = /^Section \d+$/.test(section.title);
          const newTitle = isDefaultTitle
            ? getDefaultSectionTitle(t, sectionNumber)
            : section.title;

          return {
            ...section,
            title: newTitle,
            order: index,
          };
        });

        return renumberedSections;
      });
    },
    [t],
  );

  const moveQuestionToSection = useCallback(
    (questionId: string, sectionId?: string) => {
      setSections((prev) => {
        const updated = prev.map((section) => ({
          ...section,
          questionIds: section.questionIds.filter((qId) => qId !== questionId),
        }));

        if (sectionId) {
          return updated.map((section) => {
            if (section.id === sectionId) {
              return {
                ...section,
                questionIds: [...section.questionIds, questionId],
              };
            }
            return section;
          });
        }

        return updated;
      });
    },
    [],
  );

  const getSectionForQuestion = useCallback(
    (questionId: string): string | null => {
      const section = sections.find((s) => s.questionIds.includes(questionId));
      return section ? section.id : null;
    },
    [sections],
  );

  const reorderSections = useCallback(
    (newOrder: SectionData[]) => {
      setSections(
        newOrder.map((section, index) => {
          const sectionNumber = index + 1;
          const isDefaultTitle = /^Section \d+$/.test(section.title);
          const newTitle = isDefaultTitle
            ? getDefaultSectionTitle(t, sectionNumber)
            : section.title;

          return {
            ...section,
            title: newTitle,
            order: index,
          };
        }),
      );
    },
    [t],
  );

  // Relay management functions
  const toggleRelayManagerModal = useCallback(() => {
    setIsRelayManagerModalOpen((prev) => !prev);
  }, []);

  const addRelayToList = useCallback(
    (url: string) => {
      setRelayList((prevRelayList) => {
        if (prevRelayList.some((relay) => relay.url === url)) {
          showMessage(
            t("builder.relayManager.duplicateUrl", { url }),
            "warning",
          );
          return prevRelayList;
        }
        const newRelay: RelayItem = { url, tempId: makeTag(6) };
        const updatedList = [...prevRelayList, newRelay];
        setItem(
          LOCAL_STORAGE_CUSTOM_RELAYS_KEY,
          updatedList.filter((r) => !getDefaultRelays().includes(r.url)),
        );
        return updatedList;
      });
    },
    [t],
  );

  const editRelayInList = useCallback(
    (tempId: string, newUrl: string) => {
      setRelayList((prevRelayList) => {
        if (
          prevRelayList.some(
            (relay) => relay.url === newUrl && relay.tempId !== tempId,
          )
        ) {
          showMessage(
            t("builder.relayManager.duplicateUrl", { url: newUrl }),
            "warning",
          );
          return prevRelayList;
        }
        const updatedList = prevRelayList.map((relay) =>
          relay.tempId === tempId ? { ...relay, url: newUrl } : relay,
        );
        setItem(
          LOCAL_STORAGE_CUSTOM_RELAYS_KEY,
          updatedList.filter((r) => !getDefaultRelays().includes(r.url)),
        );
        return updatedList;
      });
    },
    [t],
  );

  const deleteRelayFromList = useCallback((tempId: string) => {
    setRelayList((prevRelayList) => {
      const relayToDelete = prevRelayList.find((r) => r.tempId === tempId);
      if (!relayToDelete) return prevRelayList;
      let updatedList = prevRelayList.filter(
        (relay) => relay.tempId !== tempId,
      );
      setItem(
        LOCAL_STORAGE_CUSTOM_RELAYS_KEY,
        updatedList.filter((r) => !getDefaultRelays().includes(r.url)),
      ); // Only store custom relays
      return updatedList;
    });
  }, []);

  const toggleSettingsWindow = () => {
    setIsRightSettingsOpen((open) => !open);
  };

  const closeSettingsOnOutsideClick = () => {
    if (isRightSettingsOpen) toggleSettingsWindow();
  };

  const closeMenuOnOutsideClick = () => {
    if (isLeftMenuOpen) setIsLeftMenuOpen(false);
  };

  const getFormSpec = (): Tag[] => {
    let formSpec: Tag[] = [];
    formSpec.push(["d", formSettings.formId || ""]);
    formSpec.push(["name", formName]);

    const settingsWithSections = {
      ...formSettings,
      sections: sections,
    };
    formSpec.push(["settings", JSON.stringify(settingsWithSections)]);
    formSpec = [...formSpec, ...questionsList];
    return formSpec;
  };

  const saveForm = async (onRelayAccepted?: (url: string) => void) => {
    const formToSave = getFormSpec();
    if (!formSettings.formId) {
      showMessage(t("builder.header.formIdRequired"), "error");
      return;
    }
    const relayUrls = relayList.map((relay) => relay.url);
    const artifacts = await createForm(
      formToSave,
      relayUrls,
      viewList || new Set(),
      editList || new Set(),
      formSettings.encryptForm,
      onRelayAccepted,
      secretKey,
      viewKey,
    );
    const { signingKey, viewKey: formViewKey, acceptedRelays } = artifacts;

    if (acceptedRelays.length === 0) {
      throw new Error(t("builder.save.noRelaysAccepted"));
    }

    navigate("/dashboard", {
      state: {
        pubKey: getPublicKey(signingKey),
        formId: formSettings.formId,
        secretKey: bytesToHex(signingKey),
        viewKey: formSettings.viewKeyInUrl
          ? formViewKey
            ? bytesToHex(formViewKey)
            : null
          : null,
        name: formName,
        relays: acceptedRelays,
        disablePreview: formSettings.disablePreview,
      },
    });
  };

  const saveDraft = () => {
    if (formSettings.formId === "") return;
    type Draft = { formSpec: Tag[]; tempId: string };
    const formSpec = getFormSpec();
    const draftObject = { formSpec, tempId: formSettings.formId! };
    let draftArr = getItem<Draft[]>(LOCAL_STORAGE_KEYS.DRAFT_FORMS) || [];
    const draftIds = draftArr.map((draft: Draft) => draft.tempId);
    if (!draftIds.includes(draftObject.tempId)) {
      draftArr.push(draftObject);
    } else {
      draftArr = draftArr.map((draft: Draft) => {
        if (draftObject.tempId === draft.tempId) {
          return draftObject;
        }
        return draft;
      });
    }
    setItem(LOCAL_STORAGE_KEYS.DRAFT_FORMS, draftArr);
  };

  const editQuestion = (question: Field, tempId: string) => {
    const editedList = questionsList.map((existingQuestion: Field) => {
      if (existingQuestion[1] === tempId) {
        return question;
      }
      return existingQuestion;
    });
    setQuestionsList(editedList);
  };

  const addQuestion = (
    primitive?: string,
    label?: string,
    answerSettings?: AnswerSettings,
  ) => {
    setIsLeftMenuOpen(false);
    const newQuestion = generateQuestion(primitive, label, [], answerSettings);
    setQuestionsList([...questionsList, newQuestion]);

    // If sections are enabled and exist, add to the last section
    if (!!sections.length) {
      const lastSection = sections[sections.length - 1];
      moveQuestionToSection(newQuestion[1], lastSection.id);
    }

    setTimeout(() => {
      bottomElement?.current?.scrollIntoView({ behavior: "smooth" });
    }, 200);
  };

  const deleteQuestion = (tempId: string) => {
    if (questionIdInFocus === tempId) {
      setQuestionIdInFocus(undefined);
    }

    // Remove from sections
    moveQuestionToSection(tempId, undefined);

    setQuestionsList((preQuestions) => {
      return preQuestions.filter((question) => question[1] !== tempId);
    });
  };

  const updateFormSetting = (settings: IFormSettings) => {
    setFormSettings((preSettings) => ({ ...preSettings, ...settings }));
  };

  const updateFormTitleImage = (e: React.FormEvent<HTMLInputElement>) => {
    const imageUrl = e.currentTarget.value;
    updateFormSetting({
      titleImageUrl: imageUrl || "",
    });
  };

  const initializeForm = (form: FormInitData) => {
    let formInitName = form.spec.filter((f) => f[0] === "name")?.[0]?.[1] || "";
    setFormName(formInitName);
    let settingsFromFile = JSON.parse(
      form.spec.filter((f) => f[0] === "settings")?.[0]?.[1] || "{}",
    );
    settingsFromFile = { ...initialFormSettings, ...settingsFromFile };
    // Migrate legacy globalColor into the colors object
    if (settingsFromFile.globalColor && !settingsFromFile.colors?.global) {
      settingsFromFile.colors = {
        ...settingsFromFile.colors,
        global: settingsFromFile.globalColor,
      };
    }

    // Load sections if they exist
    if (settingsFromFile.sections && Array.isArray(settingsFromFile.sections)) {
      setSections(settingsFromFile.sections);
    }

    let fields = form.spec.filter((f) => f[0] === "field") as Field[];
    setFormSettings((currentSettings) => ({
      ...currentSettings,
      ...settingsFromFile,
      formId: form.id,
    }));
    // For encrypted forms, the "allowed" and "p" tags are stored in the outer event tags,
    // not in the encrypted form spec. Use eventTags if provided and spec doesn't have these tags.
    const tagsSource = form.eventTags || form.spec;
    let newViewList = tagsSource
      .filter((f) => f[0] === "allowed")
      .map((t) => t[1]);
    let allKeys = tagsSource.filter((f) => f[0] === "p").map((t) => t[1]);
    let newEditList: string[] = allKeys.filter((p) => !newViewList.includes(p));
    setViewList(new Set(newViewList));
    setEditList(new Set(newEditList));
    setQuestionsList(fields);
    setPublishedId(form.eventTags ? form.id : undefined);
    setSecretKey(form.secret || null);
    setViewKey(form.viewKey);
  };

  const handleAIFormGenerated = (processedData: ProcessedFormData) => {
    try {
      if (processedData.formName) {
        setFormName(processedData.formName);
      }
      if (processedData.description) {
        updateFormSetting({ description: processedData.description });
      }
      if (processedData.fields && processedData.fields.length > 0) {
        setQuestionsList(processedData.fields);
        setQuestionIdInFocus(undefined);
      } else {
        showMessage(
          "AI generated data, but no fields were created.",
          "warning",
        );
      }
    } catch (error) {
      const errorMsg =
        error instanceof Error
          ? error.message
          : "Failed to apply the generated form data.";
      showMessage(errorMsg, "error");
    }
  };

  const publishedForm = useMemo(
    () =>
      secretKey && publishedId
        ? notificationForm(secretKey, publishedId)
        : undefined,
    [secretKey, publishedId],
  );

  return (
    <FormBuilderContext.Provider
      value={{
        notificationForm:
          publishedId === formSettings.formId ? publishedForm : undefined,
        initializeForm,
        questionsList,
        saveForm,
        editQuestion,
        addQuestion,
        deleteQuestion,
        questionIdInFocus,
        setQuestionIdInFocus,
        formSettings,
        updateFormSetting,
        updateFormTitleImage,
        closeSettingsOnOutsideClick,
        closeMenuOnOutsideClick,
        toggleSettingsWindow,
        isRightSettingsOpen,
        isLeftMenuOpen,
        setIsLeftMenuOpen,
        formName,
        updateFormName: setFormName,
        updateQuestionsList: setQuestionsList,
        getFormSpec,
        saveDraft,
        selectedTab,
        setSelectedTab,
        bottomElementRef: bottomElement,
        relayList,
        editList,
        setEditList,
        viewList,
        setViewList,
        isRelayManagerModalOpen,
        toggleRelayManagerModal,
        addRelayToList,
        editRelayInList,
        deleteRelayFromList,
        isAiModalOpen,
        setIsAiModalOpen,
        handleAIFormGenerated,
        isImportModalVisible,
        setIsImportModalVisible,
        sections,
        addSection,
        updateSection,
        removeSection,
        moveQuestionToSection,
        getSectionForQuestion,
        reorderSections,
      }}
    >
      {children}
    </FormBuilderContext.Provider>
  );
}
