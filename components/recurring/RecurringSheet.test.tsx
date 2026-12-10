import TestRenderer, { act } from "react-test-renderer";
import { RecurringSheet, type RecurringSheetProps } from "@/components/recurring/RecurringSheet";
import { ApiError } from "@/lib/api/client";
import type { RecurringTemplate } from "@/lib/recurring/client-types";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: "hu" },
  }),
}));
jest.mock("@/lib/api/client", () => ({ ApiError: jest.requireActual("@/lib/api/client").ApiError }));
jest.mock("@/components/ui/box", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/hstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/button-spinner"));
jest.mock("@/components/ui/sheet", () => require("@/__tests__/mocks/sheet"));
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return {
    Input: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    InputField: (props: Record<string, unknown>) => <TextInput {...props} />,
  };
});
jest.mock("@/components/ui/date-field", () => {
  const { TextInput } = require("react-native");
  return { DateField: ({ onChange, ...rest }: { onChange: (v: string) => void } & Record<string, unknown>) => <TextInput {...rest} onChangeText={onChange} /> };
});
jest.mock("@/components/ui/segmented-control", () => {
  const { Pressable, View } = require("react-native");
  return {
    SegmentedControl: ({ options, onChange, testID }: { options: { value: string; testID?: string }[]; onChange: (v: string) => void; testID?: string }) => (
      <View testID={testID}>
        {options.map((o) => (
          <Pressable key={o.value} testID={o.testID} onPress={() => onChange(o.value)} />
        ))}
      </View>
    ),
  };
});
jest.mock("@/components/layout/FormField", () => {
  const { View, Text } = require("react-native");
  return { FormField: ({ children, error }: { children: React.ReactNode; error?: string }) => <View>{children}{error ? <Text testID="field-error">{error}</Text> : null}</View> };
});

const TODAY = "2026-12-06";
const source = { id: "inv1", clientName: "Kovács Kft.", issueDate: "2026-12-06" };

function setup(props: Partial<RecurringSheetProps> = {}) {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const onClose = jest.fn();
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<RecurringSheet open onClose={onClose} source={source} today={TODAY} onSubmit={onSubmit} {...props} />);
  });
  const byId = (id: string) => r.root.findAllByProps({ testID: id })[0];
  const has = (id: string) => r.root.findAllByProps({ testID: id }).length > 0;
  const press = (id: string) => act(() => void byId(id).props.onPress());
  const type = (id: string, v: string) =>
    act(() => void r.root.findAllByProps({ testID: id }).find((n) => typeof n.props.onChangeText === "function")!.props.onChangeText(v));
  const text = () => JSON.stringify(r.toJSON());
  const save = async () => {
    await act(async () => {
      await byId("recurring-sheet-save").props.onPress();
    });
  };
  return { r, onSubmit, onClose, byId, has, press, type, text, save };
}

describe("RecurringSheet (create)", () => {
  it("defaults to monthly from the source date + one interval and shows the next 3 runs", () => {
    const { text } = setup();
    // source 2026-12-06 monthly -> first run 2027-01-06
    expect(text()).toContain("recurring-preview-2027-01-06");
    expect(text()).toContain("recurring-preview-2027-02-06");
    expect(text()).toContain("recurring-preview-2027-03-06");
    expect(text()).toContain("recurring.draftNote");
    expect(text()).toContain("Kovács Kft.");
  });

  it("the preview updates when frequency, start date or the end rule change", () => {
    const { press, type, text, has } = setup();
    press("recurring-frequency-quarterly");
    expect(has("recurring-preview-2027-03-06")).toBe(true);
    expect(has("recurring-preview-2027-02-06")).toBe(false);
    type("recurring-start-date", "2027-01-15");
    expect(has("recurring-preview-2027-01-15")).toBe(true);
    expect(has("recurring-preview-2027-04-15")).toBe(true);
    press("recurring-end-count");
    type("recurring-end-count", "2");
    expect(has("recurring-preview-2027-04-15")).toBe(true);
    expect(has("recurring-preview-2027-07-15")).toBe(false);
    expect(text()).not.toContain("recurring.previewEmpty");
  });

  it("shows the month-end hint only for start days 29-31", () => {
    const { type, has } = setup();
    expect(has("recurring-month-end-hint")).toBe(false);
    type("recurring-start-date", "2027-01-31");
    expect(has("recurring-month-end-hint")).toBe(true);
    expect(has("recurring-preview-2027-02-28")).toBe(true);
    type("recurring-start-date", "2027-01-28");
    expect(has("recurring-month-end-hint")).toBe(false);
  });

  it("end date XOR count: only the chosen end rule is submitted", async () => {
    const { press, type, save, onSubmit } = setup();
    press("recurring-end-date");
    type("recurring-end-date", "2027-12-31");
    await save();
    expect(onSubmit).toHaveBeenLastCalledWith({ frequency: "monthly", startDate: "2027-01-06", endDate: "2027-12-31", maxOccurrences: null });
    press("recurring-end-count");
    type("recurring-end-count", "12");
    await save();
    expect(onSubmit).toHaveBeenLastCalledWith({ frequency: "monthly", startDate: "2027-01-06", endDate: null, maxOccurrences: 12 });
    press("recurring-end-none");
    await save();
    expect(onSubmit).toHaveBeenLastCalledWith({ frequency: "monthly", startDate: "2027-01-06", endDate: null, maxOccurrences: null });
  });

  it("a start date in the past is refused inline and nothing is submitted", async () => {
    const { type, save, onSubmit, byId } = setup();
    type("recurring-start-date", "2026-12-01");
    expect(byId("field-error")).toBeDefined();
    await save();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("an end before the start is refused with the endBeforeStart message", async () => {
    const { press, type, save, onSubmit, byId } = setup();
    press("recurring-end-date");
    type("recurring-end-date", "2026-12-30");
    expect(byId("recurring-sheet-error").props.children).toContain("recurring.errors.endBeforeStart");
    await save();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("an API error shows the mapped message inline and keeps the sheet open", async () => {
    const { onSubmit, save, byId, onClose } = setup();
    onSubmit.mockRejectedValueOnce(new ApiError("sourceNotAllowed", 422, "sourceNotAllowed"));
    await save();
    expect(byId("recurring-sheet-error").props.accessibilityRole).toBe("alert");
    expect(JSON.stringify(byId("recurring-sheet-error").props.children)).toContain("recurring.errors.sourceNotAllowed");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("an unknown failure maps to the generic message", async () => {
    const { onSubmit, save, byId } = setup();
    onSubmit.mockRejectedValueOnce(new Error("network"));
    await save();
    expect(JSON.stringify(byId("recurring-sheet-error").props.children)).toContain("recurring.errors.generic");
  });
});

describe("RecurringSheet (edit)", () => {
  const template = {
    id: "t1",
    clientName: "Berlin GmbH",
    frequency: "quarterly",
    startDate: "2026-10-01",
    endDate: null,
    maxOccurrences: 4,
    occurrencesCreated: 1,
  } as RecurringTemplate;

  it("is pre-filled from the template; an unchanged past start date is not an error", async () => {
    const { text, save, onSubmit } = setup({ source: undefined, template });
    expect(text()).toContain("recurring.sheet.editTitle");
    expect(text()).toContain("Berlin GmbH");
    await save();
    expect(onSubmit).toHaveBeenCalledWith({ frequency: "quarterly", startDate: "2026-10-01", endDate: null, maxOccurrences: 4 });
  });
});
