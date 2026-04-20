# OAuth Setup Guide

This guide walks you through setting up OAuth2 credentials for both
Microsoft (Outlook/Hotmail/Live) and Google (Gmail) accounts.

---

## 1. Microsoft — Azure AD App Registration

The same Azure AD app registration handles all personal Microsoft accounts
(@live.co.uk, @hotmail.com, @outlook.com, etc.).

### Step 1: Create an App Registration

1. Sign in to the [Azure Portal](https://portal.azure.com).
2. Navigate to **Azure Active Directory → App registrations → New registration**.
3. Fill in:
   - **Name**: `pi-paperclip-email-bridge`
   - **Supported account types**: Select **"Personal Microsoft accounts only"**
     (or "Accounts in any organizational directory and personal Microsoft accounts"
     if you also need work accounts).
   - **Redirect URI**: Leave blank for now (device flow doesn't need one).
4. Click **Register**. Note the **Application (client) ID** — this is your
   `OUTLOOK_CLIENT_ID`.

### Step 2: Configure API Permissions

1. Go to **API permissions → Add a permission → Microsoft Graph → Delegated**.
2. Add:
   - `Mail.Read`
   - `Mail.ReadWrite`
   - `Mail.Send`
   - `offline_access`
3. Click **Grant admin consent** (only required for organisational tenants).

### Step 3: Enable Public Client Flow

1. Go to **Authentication → Advanced settings**.
2. Set **Allow public client flows** to **Yes**.
3. Save.

### Step 4: Update .env

```
OUTLOOK_CLIENT_ID=<your Application (client) ID>
OUTLOOK_TENANT_ID=consumers
```

> **WSL2 note**: The device-code URL printed to your terminal must be opened
> in your **Windows** browser. WSL2 cannot open a browser automatically.

---

## 2. Google — Gmail OAuth2 Setup

Each Gmail account can use the same OAuth2 Client ID and Secret.

### Step 1: Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com).
2. Click **New Project** and give it a name (e.g. `pi-email-bridge`).
3. Select the project.

### Step 2: Enable Gmail API

1. Go to **APIs & Services → Enable APIs and Services**.
2. Search for **Gmail API** and click **Enable**.

### Step 3: Configure OAuth Consent Screen

1. Go to **APIs & Services → OAuth consent screen**.
2. Select **External** (for personal Gmail accounts).
3. Fill in App name, support email, developer email.
4. Add scopes:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/gmail.modify`
5. Add your Gmail addresses as **Test users**.
6. Save.

### Step 4: Create OAuth2 Credentials

1. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
2. Application type: **Desktop app**.
3. Name: `pi-email-bridge-desktop`.
4. Click **Create**. Download the JSON.
5. Note `client_id` and `client_secret`.

### Step 5: Update .env

```
GMAIL_CLIENT_ID=<your_client_id>.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=<your_client_secret>
```

---

## 3. First Authentication

Run the test-auth script to authenticate all accounts:

```bash
node scripts/test-auth.ts
```

For each account, a device-code URL and user code will be printed. Visit the
URL in a browser and enter the code. After all accounts are authenticated,
tokens are stored in the OS keychain.

---

## 4. Verify Authentication

```bash
# Quick smoke test — reads the inbox subject of the first account
node -e "
import('@pi-email-bridge/pi-extension/dist/tools/email-search.js').then(async m => {
  const result = await m.emailSearch({ accountId: 'live1', query: 'inbox', maxResults: 3 });
  console.log(result);
});
"
```
