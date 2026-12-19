This repository holds the forms implementation on the [nostr-protocol](https://github.com/nostr-protocol/nostr)

## Setup

### Prerequisites

1. Node
2. Yarn
3. [NIP-07 Signer Extension](https://github.com/nostr-protocol/nips/blob/master/07.md) or [NIP-46 Remote Signer](https://github.com/nostr-protocol/nips/blob/master/46.md)

### Setup Instructions

```sh
git clone https://github.com/abh3po/nostr-forms.git

cd nostr-forms

yarn
```

### Starting the dev server

```sh
yarn workspace @formstr/web-app start
```

### Building the web-app

```sh
yarn workspace @formstr/web-app build
```

## Email notifications for responses

Publish the form, then open **Form details → Email notifications**. You can also use **Settings → Notifications** when editing a published form. Sign in, choose **Load my email settings**, approve the Nostr requests, select an active Mailster address and choose **Enable**. Use **Send test email** and **Check latest status** to verify publication. A published job confirms Nail accepted the email. Check the mailbox for delivery.

The app calls `/api/notifications` on `https://relay.formstr.app` by default. To use a different deployment, set `REACT_APP_NOTIFICATION_RELAY_URL` to its public HTTP(S) base URL before starting or building the app. For example, for a local relay on port 8008 set these in `packages/formstr-app/.env.local`.

```dotenv
REACT_APP_NOTIFICATION_RELAY_URL=http://localhost:8008
REACT_APP_DEFAULT_RELAYS=ws://localhost:8008
```

The same relay must receive the form and its responses. Match its public `info.relay_url` to the signed request URL, enable the notification API and worker, and set the relay's `NOTIFICATION_CORS_ORIGIN` to the exact web app origin (for example, `http://localhost:3000`). Keep all Nail credentials on the server.

The client signs each request with the active account. Initial registration also signs the settings locally with the form key when the account differs from the form signer. Each editor manages their own subscription. Email addresses and subscription settings stay out of published events and drafts. Existing Nostr notifications are independent.

## How to reach the devs

- If you have any questions about formstr, or just want to reach out to us, feel free to ping us on our [support channel](https://signal.group/#CjQKIGHSAUZqAspMgPv4oLE9dQVxjDo8NevFguBeaWsTeIJmEhB3FRStllZVHqpXsMhZ7NwF)
- Or follow us on our nostr handle: npub1qu7dsd44275lms4x9snnwvnnmgx926nsppmr7lcw9dlj36n4fltqgs7p98

### Setup:

1. `yarn install`
2. `yarn workspace @formstr/web-app`
