import { act, fireEvent, render, screen } from "@testing-library/react";
import { initI18n } from "../../../../i18n";
import {
  emailNotifications,
  type NotificationForm,
} from "../../../../services/emailNotifications";
import { EmailNotifications } from "./EmailNotifications";

let mockAccount: string | undefined;
jest.mock("../../../../hooks/useProfileContext", () => ({
  useProfileContext: () => ({ pubkey: mockAccount, requestPubkey: jest.fn() }),
}));
jest.mock("../../../../signer", () => ({
  signerManager: { getSigner: () => Promise.resolve({}) },
}));
jest.mock("../../../../services/emailNotifications", () => ({
  emailNotifications: jest.fn(),
}));

const form = { resourceId: "30168:form:test" } as NotificationForm;
const address = "alice@example.org";
const subscription = { id: "one", recipient: address, enabled: true };
const api = {
  current: jest.fn(),
  getMailsterEligibility: jest.fn(),
  save: jest.fn(),
  disable: jest.fn(),
  test: jest.fn(),
  status: jest.fn(),
};
beforeAll(async () => {
  await initI18n();
});
beforeEach(() => {
  mockAccount = "alice";
  (emailNotifications as jest.Mock).mockReturnValue(api);
});
const click = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await act(() => {
    fireEvent.click(button);
    return Promise.resolve();
  });
};

it("only loads on request and lets the user enable, test and check status", async () => {
  api.getMailsterEligibility.mockResolvedValue([address]);
  api.save.mockResolvedValue(subscription);
  api.test.mockResolvedValue({ status: "pending" });
  api.status.mockResolvedValue({ latest: { status: "published" } });
  render(<EmailNotifications form={form} />);
  expect(emailNotifications).not.toHaveBeenCalled();
  await click("Load my email settings");
  await click("Enable");
  expect(await screen.findByText("Enabled for " + address)).toBeInTheDocument();
  expect(api.save).toHaveBeenCalledWith(address, undefined);
  await click("Send test email");
  expect(await screen.findByText(/Test email queued/)).toBeInTheDocument();
  await click("Check latest status");
  expect(
    await screen.findByText(/Inbox delivery is unconfirmed/),
  ).toBeInTheDocument();
});

it("keeps Disable available during a directory outage", async () => {
  api.current.mockResolvedValue(subscription);
  api.getMailsterEligibility.mockRejectedValue(
    new Error("ELIGIBILITY_UNAVAILABLE"),
  );
  api.disable.mockResolvedValue({ ...subscription, enabled: false });
  render(<EmailNotifications form={form} />);
  await click("Load my email settings");
  expect(
    await screen.findByText(/temporarily unavailable/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Send test email" }),
  ).toBeDisabled();
  await click("Disable");
  expect(
    await screen.findByText(/Email notifications disabled/),
  ).toBeInTheDocument();
  expect(api.disable).toHaveBeenCalledWith("one");
});

it("clears private settings when the account changes and blocks ineligible accounts", async () => {
  api.current.mockResolvedValueOnce(subscription);
  api.getMailsterEligibility
    .mockResolvedValueOnce([address])
    .mockResolvedValueOnce([]);
  const { rerender } = render(<EmailNotifications form={form} />);
  await click("Load my email settings");
  expect(await screen.findByText("Enabled for " + address)).toBeInTheDocument();
  mockAccount = "bob";
  rerender(<EmailNotifications form={form} />);
  expect(screen.queryByText(/alice@example.org/)).not.toBeInTheDocument();
  await click("Load my email settings");
  expect(
    await screen.findByText(/need an active Mailster address/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Enable" }),
  ).not.toBeInTheDocument();
  mockAccount = undefined;
  rerender(<EmailNotifications form={form} />);
  expect(screen.getByText(/Sign in to manage/)).toBeInTheDocument();
});
