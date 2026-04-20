/**
 * Gmail API types used by auth and client modules.
 */

/** Gmail API message resource (subset). */
export interface GmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  payload?: GmailMessagePart;
  internalDate?: string; // epoch ms as string
}

export interface GmailMessagePart {
  mimeType?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string; size?: number };
  parts?: GmailMessagePart[];
}

/** Gmail message list response. */
export interface GmailListResponse {
  messages?: Array<{ id: string; threadId?: string }>;
  nextPageToken?: string;
  resultSizeEstimate?: number;
}

/** Gmail label resource. */
export interface GmailLabel {
  id: string;
  name: string;
  messagesUnread?: number;
  messagesTotal?: number;
  type?: "system" | "user";
}

/** Gmail draft resource. */
export interface GmailDraft {
  id: string;
  message?: GmailMessage;
}

/** Gmail send / reply payload (RFC 2822 base64url-encoded). */
export interface GmailSendPayload {
  raw: string;
}
