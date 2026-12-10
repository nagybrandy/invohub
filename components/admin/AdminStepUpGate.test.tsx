// components/admin/AdminStepUpGate.test.tsx
import * as React from "react";
import { Text as RNText, TextInput } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { AdminStepUpGate } from "@/components/admin/AdminStepUpGate";
import { apiFetch } from "@/lib/api/client";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("@/lib/api/client", () => ({
  apiFetch: jest.fn(),
  ApiError: jest.requireActual("@/lib/api/client").ApiError,
}));
jest.mock("@/components/ui/button", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/card", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/vstack", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/heading", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/text", () => require("@/__tests__/mocks/gluestack-ui"));
jest.mock("@/components/ui/input", () => {
  const { TextInput: RNInput, View } = require("react-native");
  return {
    Input: (p: { children?: React.ReactNode }) => <View>{p.children}</View>,
    InputField: (p: object) => <RNInput {...p} />,
  };
});

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
const ApiErrorCtor = jest.requireActual("@/lib/api/client").ApiError;

async function render() {
  let tree: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <AdminStepUpGate>
        <RNText>SECRET ADMIN CONTENT</RNText>
      </AdminStepUpGate>,
    );
    await Promise.resolve();
    await Promise.resolve();
  });
  return tree!;
}

const press = async (tree: TestRenderer.ReactTestRenderer, testID: string) => {
  await act(async () => {
    tree.root.findAll((n) => n.props.testID === testID && typeof n.props.onPress === "function")[0].props.onPress();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => jest.clearAllMocks());

describe("AdminStepUpGate", () => {
  it("shows the admin content when this session is already verified", async () => {
    mockApi.mockResolvedValueOnce({ verified: true });
    const tree = await render();
    expect(JSON.stringify(tree.toJSON())).toContain("SECRET ADMIN CONTENT");
  });

  it("hides the content and asks for a code otherwise; send then verify unlocks it", async () => {
    mockApi.mockResolvedValueOnce({ verified: false });
    const tree = await render();
    expect(JSON.stringify(tree.toJSON())).not.toContain("SECRET ADMIN CONTENT");

    mockApi.mockResolvedValueOnce({ sent: true });
    await press(tree, "admin-step-up-send");
    expect(mockApi).toHaveBeenLastCalledWith("/api/admin/step-up", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "send" }) }));

    await act(async () => {
      tree.root.findByType(TextInput).props.onChangeText("123456");
    });
    mockApi.mockResolvedValueOnce({ verified: true });
    await press(tree, "admin-step-up-verify");
    expect(mockApi).toHaveBeenLastCalledWith("/api/admin/step-up", expect.objectContaining({ body: JSON.stringify({ action: "verify", code: "123456" }) }));
    expect(JSON.stringify(tree.toJSON())).toContain("SECRET ADMIN CONTENT");
  });

  it("shows an error for a wrong code and stays locked", async () => {
    mockApi.mockResolvedValueOnce({ verified: false });
    const tree = await render();
    await act(async () => {
      tree.root.findByType(TextInput).props.onChangeText("000000");
    });
    mockApi.mockRejectedValueOnce(new ApiErrorCtor("wrong_code", 400));
    await press(tree, "admin-step-up-verify");
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("admin.stepUp.error.wrong_code");
    expect(json).not.toContain("SECRET ADMIN CONTENT");
  });
});
