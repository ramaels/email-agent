/**
 * Paperclip Plugin UI — settings panel for the Unified Email Bridge.
 *
 * Renders a minimal configuration display showing connected accounts.
 * The Paperclip runtime renders this component inside its settings pane.
 */

import React from "react";
import type { AccountConfig } from "@pi-email-bridge/shared";

interface Props {
  accounts?: AccountConfig[];
  defaultAccount?: string;
}

const PROVIDER_LABELS: Record<string, string> = {
  outlook: "Outlook / Microsoft",
  gmail: "Gmail / Google",
};

const AccountRow: React.FC<{ account: AccountConfig; isDefault: boolean }> = ({
  account,
  isDefault,
}) => (
  <tr>
    <td style={{ padding: "4px 8px", fontFamily: "monospace" }}>
      {account.id}
    </td>
    <td style={{ padding: "4px 8px" }}>
      {PROVIDER_LABELS[account.provider] ?? account.provider}
    </td>
    <td style={{ padding: "4px 8px" }}>{account.email}</td>
    <td style={{ padding: "4px 8px" }}>
      {isDefault ? <strong>default</strong> : "—"}
    </td>
  </tr>
);

export const EmailBridgeSettings: React.FC<Props> = ({
  accounts = [],
  defaultAccount = "",
}) => (
  <div style={{ fontFamily: "sans-serif", fontSize: 14, padding: 16 }}>
    <h3 style={{ marginTop: 0 }}>Unified Email Bridge</h3>
    <p style={{ color: "#555" }}>
      {accounts.length} account(s) configured. Tokens are stored in the OS
      keychain via <code>keytar</code> and are never written to disk in plain
      text.
    </p>
    {accounts.length > 0 ? (
      <table
        style={{
          borderCollapse: "collapse",
          width: "100%",
          border: "1px solid #ddd",
        }}
      >
        <thead style={{ background: "#f5f5f5" }}>
          <tr>
            <th style={{ padding: "6px 8px", textAlign: "left" }}>ID</th>
            <th style={{ padding: "6px 8px", textAlign: "left" }}>Provider</th>
            <th style={{ padding: "6px 8px", textAlign: "left" }}>Email</th>
            <th style={{ padding: "6px 8px", textAlign: "left" }}>Role</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((acc) => (
            <AccountRow
              key={acc.id}
              account={acc}
              isDefault={acc.id === defaultAccount}
            />
          ))}
        </tbody>
      </table>
    ) : (
      <p style={{ color: "#e00" }}>
        No accounts configured. See{" "}
        <code>packages/pi-extension/src/config/accounts.ts</code>.
      </p>
    )}
    <p style={{ marginTop: 16, fontSize: 12, color: "#888" }}>
      To re-authenticate an account, use the{" "}
      <code>email_revoke_access</code> tool, then trigger any email tool for
      that account — a new device-code flow will start automatically.
    </p>
  </div>
);

export default EmailBridgeSettings;
