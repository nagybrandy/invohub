// components/assistant/AiConsentCard.test.tsx
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
for (const m of ["box", "heading", "pressable", "text", "button"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { AiConsentCard } from "./AiConsentCard";

function render(onAgree: () => Promise<void>, onDecline = jest.fn()) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<AiConsentCard onAgree={onAgree} onDecline={onDecline} />);
  });
  const byId = (id: string) => r.root.findAll((n) => n.props?.testID === id);
  const text = () => JSON.stringify(r.toJSON());
  return { r, byId, text, onDecline };
}

describe("AiConsentCard", () => {
  it("names the provider, what is sent and links the privacy policy", () => {
    const { text, byId } = render(jest.fn());
    for (const k of ["title", "body", "what", "who", "training", "withdraw", "privacyLink"]) {
      expect(text()).toContain(`assistant.consent.${k}`);
    }
    expect(byId("assistant-consent-privacy").length).toBeGreaterThan(0);
  });

  it("agree calls onAgree; a failure shows an error and keeps the card", async () => {
    const onAgree = jest.fn().mockRejectedValueOnce(new Error("x"));
    const { byId, text } = render(onAgree);
    await act(async () => {
      byId("assistant-consent-agree")[0].props.onPress();
    });
    expect(onAgree).toHaveBeenCalled();
    expect(text()).toContain("assistant.consent.failed");
  });

  it("decline closes without agreeing", () => {
    const onAgree = jest.fn();
    const { byId, onDecline } = render(onAgree);
    act(() => byId("assistant-consent-decline")[0].props.onPress());
    expect(onDecline).toHaveBeenCalled();
    expect(onAgree).not.toHaveBeenCalled();
  });
});
