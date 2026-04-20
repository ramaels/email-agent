/**
 * Shared Outlook types used by auth and client modules.
 */

/** Raw Microsoft Graph message resource (subset of fields we use). */
export interface GraphMessage {
  id: string;
  conversationId?: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  toRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  ccRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  bccRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  receivedDateTime?: string;
  body?: { contentType?: "text" | "html"; content?: string };
  hasAttachments?: boolean;
  isRead?: boolean;
  importance?: "low" | "normal" | "high";
  categories?: string[];
}

/** Raw Graph mail folder resource. */
export interface GraphFolder {
  id: string;
  displayName: string;
  unreadItemCount?: number;
  totalItemCount?: number;
  childFolderCount?: number;
}

/** Graph $batch request item. */
export interface GraphBatchRequest {
  id: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

/** Graph $batch response item. */
export interface GraphBatchResponseItem {
  id: string;
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
}

/** Graph OData list response wrapper. */
export interface GraphListResponse<T> {
  value: T[];
  "@odata.nextLink"?: string;
}

/** Graph search response. */
export interface GraphSearchResponse {
  value: Array<{
    hitsContainers?: Array<{
      hits?: Array<{ resource?: GraphMessage; rank?: number }>;
    }>;
  }>;
}

/** Reply / send mail payload. */
export interface GraphReplyPayload {
  comment?: string;
  message?: {
    subject?: string;
    toRecipients?: Array<{ emailAddress: { name?: string; address: string } }>;
    ccRecipients?: Array<{ emailAddress: { name?: string; address: string } }>;
    body?: { contentType: "text" | "html"; content: string };
  };
}
