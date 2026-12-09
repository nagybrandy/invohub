import TestRenderer, { act } from "react-test-renderer";
import { SecureFormCard, SECURE_FORM_FIELDS } from "@/components/assistant/cards/SecureFormCard";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/lib/theme/icon-colors", () => ({
  useIconColors: () => ({ primary: "#1", muted: "#2", destructive: "#3", ok: "#4", warn: "#5" }),
}));
jest.mock("@/lib/ui/focus-element", () => ({ focusElement: jest.fn() }));
jest.mock("@/lib/assistant/secure-update", () => ({ submitSecureUpdate: jest.fn() }));
for (const m of ["box", "hstack", "text", "pressable", "vstack", "button", "heading"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}
jest.mock("@/components/ui/input", () => {
  const { View, TextInput } = require("react-native");
  return { Input: View, InputField: TextInput };
});

const byId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAllByProps({ testID: id });
const mounted: TestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}
afterEach(() => act(() => void mounted.splice(0).forEach((m) => m.unmount())));
const type = (r: TestRenderer.ReactTestRenderer, id: string, v: string) => act(() => byId(r, id)[0].props.onChangeText(v));

describe("SecureFormCard", () => {
  it("masks secret fields and sets autoComplete properly", () => {
    const r = render(<SecureFormCard kind="login_password" onResult={jest.fn()} />);
    expect(byId(r, "assistant-secure-currentPassword")[0].props.secureTextEntry).toBe(true);
    expect(byId(r, "assistant-secure-currentPassword")[0].props.autoComplete).toBe("current-password");
    expect(byId(r, "assistant-secure-newPassword")[0].props.autoComplete).toBe("new-password");
    const email = render(<SecureFormCard kind="login_email" onResult={jest.fn()} />);
    expect(byId(email, "assistant-secure-newEmail")[0].props.autoComplete).toBe("email");
    expect(byId(email, "assistant-secure-newEmail")[0].props.secureTextEntry).toBe(false);
    for (const f of SECURE_FORM_FIELDS.nav_credentials.filter((x) => x.secret)) expect(f.name).toMatch(/Password|Key/);
  });

  it("submits the values to the injected submit, wipes them, and reports only the outcome", async () => {
    const submit = jest.fn(async () => "updated" as const);
    const onResult = jest.fn();
    const r = render(<SecureFormCard kind="nav_credentials" onResult={onResult} submit={submit} />);
    type(r, "assistant-secure-navTechnicalUser", "tech1");
    type(r, "assistant-secure-navTechnicalPassword", "pw-123");
    await act(async () => {
      await byId(r, "assistant-secure-submit")[0].props.onPress();
    });
    expect(submit).toHaveBeenCalledWith("nav_credentials", { navTechnicalUser: "tech1", navTechnicalPassword: "pw-123" });
    // The chat only learns the kind and the result, never a value.
    expect(onResult).toHaveBeenCalledWith("nav_credentials", "updated");
    expect(JSON.stringify(onResult.mock.calls)).not.toContain("pw-123");
    expect(JSON.stringify(r.toJSON())).not.toContain("pw-123");
    expect(byId(r, "assistant-secure-done").length).toBeGreaterThan(0);
  });

  it("on failure keeps the form usable with a generic alert and no value left in state", async () => {
    const submit = jest.fn(async () => "failed" as const);
    const r = render(<SecureFormCard kind="nav_credentials" onResult={jest.fn()} submit={submit} />);
    type(r, "assistant-secure-navXmlSignKey", "k");
    await act(async () => {
      await byId(r, "assistant-secure-submit")[0].props.onPress();
    });
    expect(byId(r, "assistant-secure-failed")[0].props.accessibilityRole).toBe("alert");
    expect(byId(r, "assistant-secure-navXmlSignKey")[0].props.value).toBe("");
  });

  it("login_password validates length and confirmation locally before any request", async () => {
    const submit = jest.fn();
    const r = render(<SecureFormCard kind="login_password" onResult={jest.fn()} submit={submit} />);
    type(r, "assistant-secure-currentPassword", "old");
    type(r, "assistant-secure-newPassword", "short");
    type(r, "assistant-secure-confirmPassword", "short");
    await act(async () => {
      await byId(r, "assistant-secure-submit")[0].props.onPress();
    });
    expect(submit).not.toHaveBeenCalled();
    expect(byId(r, "assistant-secure-invalid").length).toBeGreaterThan(0);
  });

  it("the confirmation field is not sent to the endpoint", async () => {
    const submit = jest.fn(async () => "updated" as const);
    const r = render(<SecureFormCard kind="login_password" onResult={jest.fn()} submit={submit} />);
    type(r, "assistant-secure-currentPassword", "old");
    type(r, "assistant-secure-newPassword", "newpassword1");
    type(r, "assistant-secure-confirmPassword", "newpassword1");
    await act(async () => {
      await byId(r, "assistant-secure-submit")[0].props.onPress();
    });
    expect(submit).toHaveBeenCalledWith("login_password", { currentPassword: "old", newPassword: "newpassword1" });
  });
});
