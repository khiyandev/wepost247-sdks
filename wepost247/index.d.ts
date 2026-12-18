// Hand-written types for the WePost247 JavaScript SDK (no build step).

/** Platforms the API posts to. */
export type Platform =
  'bluesky'
  | 'mastodon'
  | 'telegram'
  | 'discord'
  | 'devto'
  | 'hashnode'
  | 'wordpress'
  | 'youtube'
  | 'linkedin'
  | 'facebook'
  | 'instagram'
  | 'pinterest'
  | 'slack'
  | 'lemmy'
  | 'listmonk'
  | 'whop'
  | 'nostr'
  | 'threads'
  | 'x';
export const PLATFORMS: readonly Platform[];

export interface MultipostOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

/** A photo/video source: a remote URL, a local file, or inline data. */
export type MediaItem =
  | string
  | { path: string; contentType?: string }
  | { data: Buffer | Blob; filename: string; contentType?: string };

export interface UploadOptions {
  user: string;
  platforms: Platform[];
  text: string;
  /** Per-platform title overrides: { telegram: '...' } -> `telegram_title`. */
  overrides?: Record<string, string>;
  /** Per-platform descriptions: { youtube: '...' } -> `youtube_description`. */
  descriptions?: Record<string, string>;
  /** Comment posted right after publishing (LinkedIn, Bluesky, X). */
  firstComment?: string;
  /** Your own reference (<= 255 chars): filterable in history, echoed in webhooks. */
  externalId?: string;
  /** Your own request id (1-128 of A-Z a-z 0-9 . _ : -); must be unused. */
  requestId?: string;
  /** ISO date string for a scheduled post. Mutually exclusive with addToQueue. */
  scheduledDate?: string;
  /** IANA zone used to read a scheduledDate that has no Z/offset. */
  timezone?: string;
  addToQueue?: boolean;
  asyncUpload?: boolean;
  idempotencyKey?: string;
  /** Any other API field: description, platform options (share_to_feed, tags,
   * linkedin_poll_options, bluesky_threadgate, parse_mode, ...). Objects are sent as JSON. */
  extra?: Record<string, unknown>;
}

export interface UploadTextOptions extends UploadOptions {}
export interface UploadPhotosOptions extends UploadOptions {
  photos: MediaItem[];
}
export interface UploadVideoOptions extends UploadOptions {
  video: MediaItem;
}
export interface UploadDocumentOptions extends UploadOptions {
  /** LinkedIn: PDF/PPT/PPTX/DOC/DOCX up to 100 MB; Telegram: any file up to 50 MB. */
  document: MediaItem;
}

export interface StatusOptions {
  jobId?: string;
  requestId?: string;
}

export interface UnpublishOptions extends StatusOptions {
  platforms?: string[];
}

export interface EditPostOptions extends StatusOptions {
  platform: string;
  text?: string;
  title?: string;
  description?: string;
}

export interface ConnectLinkOptions {
  redirectUrl?: string;
  logoImage?: string;
  redirectButtonText?: string;
  connectTitle?: string;
  connectDescription?: string;
  platforms?: string[];
  showCalendar?: boolean;
  readonlyCalendar?: boolean;
  language?: 'auto' | 'en' | 'es' | 'de' | 'fr' | 'pt' | 'pl' | 'tr' | 'hi';
  connectTheme?: 'light' | 'dark';
  brandColor?: string;
}

export interface HistoryOptions {
  limit?: number;
  offset?: number;
  /** 1-based page (offset = (page - 1) * limit). */
  page?: number;
  platform?: string;
  status?: 'pending' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
  profile?: string;
  requestId?: string;
  externalId?: string;
  jobId?: string;
  /** ISO dates on created_at; at most 2 months apart. */
  start?: string;
  end?: string;
}

export interface ScheduledQuery {
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  profile?: string;
}

/** Fields for editScheduled / createDraft / updateDraft; all optional. */
export interface PostFields {
  user?: string;
  platforms?: string[];
  text?: string;
  description?: string;
  overrides?: Record<string, string>;
  scheduledDate?: string;
  timezone?: string;
  /** Drafts only: https URLs (uploaded files are not kept in drafts). */
  photos?: string[];
  video?: string;
  extra?: Record<string, unknown>;
}

export interface Preferences {
  week_start?: 'sunday' | 'monday';
  default_timezone?: string | null;
}

export interface QueueSettings {
  timezone?: string;
  /** Empty or left out: the default times 09:00, 12:00 and 17:00 every day. */
  slots?: Array<{ weekday: number; time: string }>;
  /** 1-100, default 1. Left out: unchanged. */
  maxPostsPerSlot?: number;
}

export class MultipostError extends Error {
  /** HTTP status code. */
  status: number;
  /** The API `error` string (e.g. 'profile_not_found'). */
  code: string;
  /** Decoded response body (parsed JSON or raw text). */
  body: unknown;
  constructor(status: number, code: string, body: unknown);
}

export type WebhookEvent =
  | 'upload_completed'
  | 'social_account_connected'
  | 'social_account_disconnected'
  | 'social_account_reauth_required';

export interface WebhookDeliveryQuery {
  status?: 'pending' | 'delivered' | 'retrying' | 'failed' | 'cancelled';
  event?: WebhookEvent | 'test';
  limit?: number;
  offset?: number;
}

export class Multipost {
  constructor(options: MultipostOptions);
  me(): Promise<any>;
  listProfiles(): Promise<any>;
  createProfile(username: string, displayName?: string): Promise<any>;
  deleteProfile(username: string): Promise<any>;
  connect(username: string, platform: string, credentials: Record<string, unknown>): Promise<any>;
  disconnect(username: string, platform: string): Promise<any>;
  uploadText(options: UploadTextOptions): Promise<any>;
  uploadPhotos(options: UploadPhotosOptions): Promise<any>;
  uploadVideo(options: UploadVideoOptions): Promise<any>;
  uploadDocument(options: UploadDocumentOptions): Promise<any>;
  /** Boards of the profile's Pinterest account, for extra.pinterest_board_id. */
  pinterestBoards(profile: string): Promise<any>;
  status(options: StatusOptions): Promise<any>;
  listScheduled(query?: ScheduledQuery): Promise<any>;
  getScheduled(jobId: string): Promise<any>;
  editScheduled(jobId: string, fields: PostFields): Promise<any>;
  createDraft(fields?: PostFields): Promise<any>;
  listDrafts(options?: { profile?: string; limit?: number; offset?: number }): Promise<any>;
  getDraft(id: string): Promise<any>;
  updateDraft(id: string, fields: PostFields): Promise<any>;
  deleteDraft(id: string): Promise<any>;
  getPreferences(): Promise<any>;
  setPreferences(prefs: Preferences): Promise<any>;
  cancelScheduled(jobId: string): Promise<any>;
  history(options?: HistoryOptions): Promise<any>;
  /** Latest numbers of one post per platform (post analytics). */
  postAnalytics(requestId: string, options?: { platform?: string }): Promise<any>;
  /** Read a post's numbers again now (once per 15 min per post; daily cap per plan). */
  refreshPostAnalytics(requestId: string, options?: { platform?: string }): Promise<any>;
  /** Totals of posts published with WePost247 in the last 7 or 28 days. */
  profileAnalytics(profile: string, options?: { days?: 7 | 28; platforms?: string | string[] }): Promise<any>;
  /** Replies under a post published with WePost247 (Bluesky, Mastodon). */
  getComments(options: { platform: 'bluesky' | 'mastodon'; user: string; requestId?: string; postId?: string; postUrl?: string; commentId?: string; limit?: number; depth?: number }): Promise<any>;
  /** Reply to the post (requestId/postId/postUrl) or to one reply in its thread (commentId). */
  replyToComment(options: { platform: 'bluesky' | 'mastodon'; user: string; message: string; commentId?: string; requestId?: string; postId?: string; postUrl?: string }): Promise<any>;
  /** Delete one of your own replies. */
  deleteComment(options: { platform: 'bluesky' | 'mastodon'; user: string; commentId: string }): Promise<any>;
  getWebhook(): Promise<any>;
  retryPost(options: StatusOptions): Promise<any>;
  unpublishPost(options: UnpublishOptions): Promise<any>;
  editPost(options: EditPostOptions): Promise<any>;
  generateJwt(username: string, options?: ConnectLinkOptions): Promise<any>;
  validateJwt(token: string): Promise<any>;
  revokeJwt(token: string): Promise<any>;
  revokeConnectLinks(username: string): Promise<any>;
  connectStart(platform: string, options: { profile: string; redirectUrl: string }): Promise<any>;
  setWebhook(url: string, options?: { events?: WebhookEvent[] }): Promise<any>;
  deleteWebhook(): Promise<any>;
  testWebhook(): Promise<any>;
  rotateWebhookSecret(): Promise<any>;
  resumeWebhook(): Promise<any>;
  listWebhookDeliveries(options?: WebhookDeliveryQuery): Promise<any>;
  redeliverWebhook(deliveryId: string): Promise<any>;
  getQueue(username: string): Promise<any>;
  setQueue(username: string, settings?: QueueSettings): Promise<any>;
  queuePreview(username: string, count?: number): Promise<any>;
  bulkSchedule(posts: BulkPost[], defaults?: { profile?: string; platforms?: string[]; timezone?: string }): Promise<any>;
}

export interface BulkPost {
  text: string;
  media_urls?: string[] | string;
  media_ids?: string[];
  platforms?: string[];
  profile_username?: string;
  scheduled_date?: string;
  add_to_queue?: boolean;
  timezone?: string;
  options?: Record<string, unknown>;
  description?: string;
}

export const DEFAULT_BASE_URL: string;

/** Public names since 0.1.1 (same classes as Multipost / MultipostError). */
export { Multipost as WePost247, MultipostError as WePost247Error };
export type WePost247Options = MultipostOptions;
