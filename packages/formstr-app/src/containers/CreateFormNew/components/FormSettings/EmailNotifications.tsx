import {
  Alert,
  Button,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useProfileContext } from "../../../../hooks/useProfileContext";
import { signerManager } from "../../../../signer";
import {
  emailNotifications,
  type NotificationForm,
  type Subscription,
} from "../../../../services/emailNotifications";

export function EmailNotifications({ form }: { form: NotificationForm }) {
  const { t } = useTranslation();
  const { pubkey, requestPubkey } = useProfileContext();
  if (!pubkey) {
    return (
      <Button onClick={() => void requestPubkey()}>
        {t("emailNotifications.login")}
      </Button>
    );
  }
  return (
    <Settings key={pubkey + form.resourceId} account={pubkey} form={form} />
  );
}

type Client = ReturnType<typeof emailNotifications>;

function Settings({
  account,
  form,
}: {
  account: string;
  form: NotificationForm;
}) {
  const { t } = useTranslation();
  const [subscription, setSubscription] = useState<Subscription>();
  const [addresses, setAddresses] = useState<string[]>();
  const [recipient, setRecipient] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function run(action: (client: Client) => Promise<void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const signer = await signerManager.getSigner();
      await action(emailNotifications(signer, account, form, controller));
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      const key = /^[A-Z_]+$/.test(code) ? code : "UNAVAILABLE";
      setError(
        t([
          `emailNotifications.errors.${key}`,
          "emailNotifications.errors.UNAVAILABLE",
        ]),
      );
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  async function load(client: Client) {
    setAddresses(undefined);
    const current = await client.current();
    setSubscription(current);
    setLoaded(true);
    // Keep Disable available even when the Mailster directory is down.
    const active = await client.getMailsterEligibility();
    setAddresses(active);
    setRecipient(
      current && active.includes(current.recipient)
        ? current.recipient
        : active[0] || "",
    );
  }

  const enabled = subscription?.enabled;
  const valid = addresses?.includes(recipient);
  const saved = enabled && subscription.recipient === recipient;
  return (
    <Stack spacing={1.5} sx={{ my: 1.5, textAlign: "left" }} aria-busy={busy}>
      <Typography variant="body2">
        {t("emailNotifications.description")}
      </Typography>
      {loaded && (
        <Typography variant="body2">
          {enabled
            ? t("emailNotifications.enabled", {
                address: subscription.recipient,
              })
            : t("emailNotifications.off")}
        </Typography>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="info">{notice}</Alert>}
      {addresses &&
        (addresses.length === 0 ? (
          <Alert severity="warning">
            {t("emailNotifications.errors.SUBSCRIPTION_REQUIRED")}
          </Alert>
        ) : (
          <>
            {enabled && !addresses.includes(subscription.recipient) && (
              <Alert severity="warning">
                {t("emailNotifications.errors.INVALID_RECIPIENT")}
              </Alert>
            )}
            <TextField
              select
              fullWidth
              size="small"
              label={t("emailNotifications.recipient")}
              value={recipient}
              disabled={busy}
              onChange={(e) => {
                setRecipient(e.target.value);
                setNotice("");
              }}
            >
              {addresses.map((address) => (
                <MenuItem key={address} value={address}>
                  {address}
                </MenuItem>
              ))}
            </TextField>
          </>
        ))}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap" }}>
        {valid && !saved && (
          <Button
            disabled={busy}
            variant="contained"
            onClick={() =>
              void run(async (client) => {
                setSubscription(await client.save(recipient, subscription));
                setNotice(t("emailNotifications.saved"));
              })
            }
          >
            {t(enabled ? "common.actions.save" : "common.actions.enable")}
          </Button>
        )}
        {subscription && enabled && (
          <>
            <Button
              disabled={busy || !saved || !valid}
              onClick={() =>
                void run(async (client) => {
                  await client.test(subscription.id);
                  setNotice(t("emailNotifications.queued"));
                })
              }
            >
              {t("emailNotifications.test")}
            </Button>
            <Button
              disabled={busy}
              color="error"
              onClick={() =>
                void run(async (client) => {
                  setSubscription(await client.disable(subscription.id));
                  setNotice(t("emailNotifications.disabled"));
                })
              }
            >
              {t("common.actions.disable")}
            </Button>
          </>
        )}
        {subscription && (
          <Button
            disabled={busy}
            onClick={() =>
              void run(async (client) => {
                const { latest } = await client.status(subscription.id);
                setNotice(
                  t(`emailNotifications.status.${latest?.status || "none"}`),
                );
              })
            }
          >
            {t("emailNotifications.check")}
          </Button>
        )}
        <Button
          disabled={busy}
          variant={loaded ? "text" : "outlined"}
          onClick={() => void run(load)}
        >
          {t(
            busy
              ? "common.status.loading"
              : loaded
              ? "emailNotifications.refresh"
              : "emailNotifications.load",
          )}
        </Button>
      </Stack>
    </Stack>
  );
}
