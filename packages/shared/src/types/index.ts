/**
 * Shared types for pi-paperclip-email-bridge.
 * All cross-package interfaces live here.
 */

export type Provider = "outlook" | "gmail";

/**
 * Configuration for a single email account.
 */
export interface AccountConfig {
  /** Unique identifier used in tool parameters and token-cache keys. */
  id: string;
  /** Mail provider. */
  provider: Provider;
  /** Human-readable email address — used only for display / logging. */
  email: string;
}

/**
 * A normalised email message returned by both Outlook and Gmail clients.
 */
export interface EmailMessage {
  id: string;
  conversationId?: string;
  subject: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  date: string; // ISO-8601
  bodyText: string; // Plain-text (HTML already stripped)
  bodyHtml?: string; // Sanitised HTML (optional)
  hasAttachments: boolean;
  isRead: boolean;
  importance?: "low" | "normal" | "high";
  labels?: string[]; // Gmail labels / Outlook categories
}

export interface EmailAddress {
  name?: string;
  address: string;
}

/**
 * A mail folder (Outlook) or label (Gmail).
 */
export interface MailFolder {
  id: string;
  name: string;
  unreadCount?: number;
  totalCount?: number;
  /** Child folders, if any. */
  children?: MailFolder[];
}

/**
 * Parameters common to both provider search clients.
 */
export interface SearchParams {
  query: string;
  folder?: string;
  maxResults?: number;
  after?: string; // ISO-8601
  before?: string; // ISO-8601
  hasAttachment?: boolean;
  isUnread?: boolean;
}

/**
 * Structured reply / send payload.
 */
export interface ReplyParams {
  messageId: string;
  body: string;
  /** If true, reply to all recipients. */
  replyAll?: boolean;
  /** Forward to these additional recipients instead of replying. */
  forwardTo?: EmailAddress[];
  subject?: string; // used when forwarding
}

/**
 * Generic tool result wrapper compatible with PI and Paperclip.
 */
export interface ToolResult<T = unknown> {
  isError: boolean;
  content: T | string;
}

/**
 * OAuth token bundle persisted to keytar.
 */
export interface TokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  scope?: string;
}
