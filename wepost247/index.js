'use strict';

// Minimal JavaScript SDK for the multipost HTTP API (Node built-ins only).
// Thin client: every method maps to one API endpoint, field names included.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_BASE_URL = 'https://wepost247.com';

const IMAGE_MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
};

const VIDEO_MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
};

const DOCUMENT_MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

class MultipostError extends Error {
  constructor(status, code, body) {
    super(`multipost request failed (status ${status}, code ${code})`);
    this.name = 'MultipostError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

function mimeFor(filePath, table, fallback) {
  const mime = table[path.extname(String(filePath).toLowerCase())];
  return mime || fallback;
}

// A media item is a URL string, a local file ({ path }), or an inline blob
// ({ data: Buffer|Blob, filename, contentType }). Resolves to either
// { url } or { blob, filename, contentType }; blobs stay file-backed.
async function toMediaPart(item, { field, images, table, fallback: fb }) {
  if (typeof item === 'string') {
    if (!item) throw new Error(`${field} URL must be a non-empty string`);
    return { url: item };
  }
  if (item && typeof item === 'object') {
    if (typeof item.path === 'string') {
      const fallback = fb || (images ? 'image/jpeg' : 'video/mp4');
      const contentType = item.contentType
        || mimeFor(item.path, table || (images ? IMAGE_MIME_BY_EXT : VIDEO_MIME_BY_EXT), fallback);
      let blob = await fs.openAsBlob(item.path);
      if (!blob.type && contentType) blob = blob.slice(0, blob.size, contentType);
      return { blob, filename: path.basename(item.path), contentType: contentType || blob.type };
    }
    if (item.data !== undefined) {
      if (!item.filename) throw new Error(`${field} item with data requires a filename`);
      const blob = item.data instanceof Blob
        ? item.data
        : new Blob([item.data], item.contentType ? { type: item.contentType } : undefined);
      return {
        blob,
        filename: item.filename,
        contentType: item.contentType || blob.type || fb || (images ? 'image/jpeg' : 'video/mp4'),
      };
    }
  }
  throw new Error(`${field} item must be a URL string, { path }, or { data, filename, contentType }`);
}

// Optional post fields (edits and drafts): only what is given is sent.
function postFields({
  user, platforms, text, description, overrides, scheduledDate, timezone, photos, video, extra,
} = {}) {
  const fields = {};
  if (user !== undefined) fields.user = user;
  if (platforms !== undefined) fields.platforms = platforms;
  if (text !== undefined) fields.title = text;
  if (description !== undefined) fields.description = description;
  if (overrides) {
    for (const [platform, title] of Object.entries(overrides)) fields[`${platform}_title`] = title;
  }
  if (scheduledDate !== undefined) fields.scheduled_date = scheduledDate instanceof Date ? scheduledDate.toISOString() : scheduledDate;
  if (timezone !== undefined) fields.timezone = timezone;
  if (photos !== undefined) fields.photos = photos;
  if (video !== undefined) fields.video = video;
  if (extra) Object.assign(fields, extra);
  return fields;
}

class Multipost {
  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, fetch } = {}) {
    if (!apiKey) throw new Error('apiKey is required');
    this.apiKey = apiKey;
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.fetchImpl = fetch || globalThis.fetch;
    if (!this.fetchImpl) throw new Error('no fetch implementation available');
  }

  async _request(pathname, { method = 'GET', query, json, form, idempotencyKey } = {}) {
    let url = `${this.baseUrl}${pathname}`;
    if (query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) qs.append(k, String(v));
      }
      const s = qs.toString();
      if (s) url += `?${s}`;
    }
    const headers = { Authorization: `Apikey ${this.apiKey}` };
    if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey);
    let body;
    if (form !== undefined) {
      body = form;
    } else if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }
    const res = await this.fetchImpl(url, { method, headers, body });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      throw new MultipostError(res.status, (data && data.error) || 'unknown_error', data === null ? text : data);
    }
    return data;
  }

  // GET /api/uploadposts/me
  me() {
    return this._request('/api/uploadposts/me');
  }

  // GET /api/uploadposts/users
  listProfiles() {
    return this._request('/api/uploadposts/users');
  }

  // POST /api/uploadposts/users
  createProfile(username, displayName) {
    const body = { username };
    if (displayName !== undefined) body.display_name = displayName;
    return this._request('/api/uploadposts/users', { method: 'POST', json: body });
  }

  // DELETE /api/uploadposts/users
  deleteProfile(username) {
    return this._request('/api/uploadposts/users', { method: 'DELETE', json: { username } });
  }

  // POST /api/uploadposts/users/:platform/credentials
  connect(username, platform, credentials) {
    return this._request(`/api/uploadposts/users/${encodeURIComponent(platform)}/credentials`, {
      method: 'POST',
      json: { profile_username: username, ...credentials },
    });
  }

  // DELETE /api/uploadposts/users/social
  disconnect(username, platform) {
    return this._request('/api/uploadposts/users/social', {
      method: 'DELETE',
      json: { profile_username: username, social_platform: platform },
    });
  }

  _uploadFields({
    user, platforms, text, overrides, descriptions, firstComment, externalId, requestId,
    scheduledDate, timezone, addToQueue, asyncUpload, extra,
  }) {
    if (!user) throw new Error('user is required');
    if (!platforms || platforms.length === 0) throw new Error('platforms is required');
    if (!text) throw new Error('text is required');
    const fields = { user, platform: platforms, title: text };
    if (overrides) {
      for (const [platform, title] of Object.entries(overrides)) {
        fields[`${platform}_title`] = title;
      }
    }
    if (scheduledDate !== undefined) fields.scheduled_date = scheduledDate instanceof Date ? scheduledDate.toISOString() : scheduledDate;
    if (timezone !== undefined) fields.timezone = timezone;
    if (addToQueue !== undefined) fields.add_to_queue = addToQueue;
    if (asyncUpload !== undefined) fields.async_upload = asyncUpload;
    if (descriptions) {
      for (const [platform, d] of Object.entries(descriptions)) fields[`${platform}_description`] = d;
    }
    if (firstComment !== undefined) fields.first_comment = firstComment;
    if (externalId !== undefined) fields.external_id = externalId;
    if (requestId !== undefined) fields.request_id = requestId;
    // Any other API field (platform options such as share_to_feed, tags, ...).
    if (extra) Object.assign(fields, extra);
    return fields;
  }

  _appendFields(form, fields) {
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined || v === null) continue;
      // Objects and lists of objects (user_tags, reply_markup) go as one JSON field.
      if ((typeof v === 'object' && !Array.isArray(v)) || (Array.isArray(v) && v.some((x) => x && typeof x === 'object'))) {
        form.append(k, JSON.stringify(v));
        continue;
      }
      for (const item of Array.isArray(v) ? v : [v]) {
        form.append(k, typeof item === 'string' ? item : String(item));
      }
    }
  }

  // POST /api/upload_text
  uploadText({ idempotencyKey, ...opts } = {}) {
    return this._request('/api/upload_text', {
      method: 'POST',
      json: this._uploadFields(opts),
      idempotencyKey,
    });
  }

  // POST /api/upload_photos
  async uploadPhotos({ photos, idempotencyKey, ...opts } = {}) {
    if (!Array.isArray(photos) || photos.length === 0) throw new Error('photos is required');
    const fields = this._uploadFields(opts);
    const form = new FormData();
    this._appendFields(form, fields);
    for (const item of photos) {
      const part = await toMediaPart(item, { field: 'photos', images: true });
      if (part.url !== undefined) form.append('photos', part.url);
      else form.append('photos', part.blob, part.filename);
    }
    return this._request('/api/upload_photos', { method: 'POST', form, idempotencyKey });
  }

  // POST /api/upload
  async uploadVideo({ video, idempotencyKey, ...opts } = {}) {
    if (video === undefined) throw new Error('video is required');
    const fields = this._uploadFields(opts);
    const form = new FormData();
    this._appendFields(form, fields);
    const part = await toMediaPart(video, { field: 'video', images: false });
    if (part.url !== undefined) form.append('video', part.url);
    else form.append('video', part.blob, part.filename);
    return this._request('/api/upload', { method: 'POST', form, idempotencyKey });
  }

  // POST /api/upload_document (LinkedIn: PDF/PPT/PPTX/DOC/DOCX; Telegram: any file)
  async uploadDocument({ document, idempotencyKey, ...opts } = {}) {
    if (document === undefined) throw new Error('document is required');
    const fields = this._uploadFields(opts);
    const form = new FormData();
    this._appendFields(form, fields);
    const part = await toMediaPart(document, {
      field: 'document', images: false, table: DOCUMENT_MIME_BY_EXT, fallback: 'application/octet-stream',
    });
    if (part.url !== undefined) form.append('document', part.url);
    else form.append('document', part.blob, part.filename);
    return this._request('/api/upload_document', { method: 'POST', form, idempotencyKey });
  }

  // GET /api/uploadposts/pinterest/boards
  pinterestBoards(profile) {
    if (!profile) throw new Error('profile is required');
    return this._request('/api/uploadposts/pinterest/boards', { query: { profile_username: profile } });
  }

  // GET /api/uploadposts/status
  status({ jobId, requestId } = {}) {
    if (!jobId && !requestId) throw new Error('jobId or requestId is required');
    return this._request('/api/uploadposts/status', {
      query: { job_id: jobId, request_id: requestId },
    });
  }

  // GET /api/uploadposts/schedule (all filters optional)
  listScheduled({
    from, to, limit, offset, profile,
  } = {}) {
    return this._request('/api/uploadposts/schedule', {
      query: {
        from, to, limit, offset, profile_username: profile,
      },
    });
  }

  // GET /api/uploadposts/schedule/:jobId (one job with its payload)
  getScheduled(jobId) {
    if (!jobId) throw new Error('jobId is required');
    return this._request(`/api/uploadposts/schedule/${encodeURIComponent(jobId)}`);
  }

  // PATCH /api/uploadposts/schedule/:jobId (pending only; media cannot change)
  editScheduled(jobId, opts = {}) {
    if (!jobId) throw new Error('jobId is required');
    return this._request(`/api/uploadposts/schedule/${encodeURIComponent(jobId)}`, {
      method: 'PATCH', json: postFields(opts),
    });
  }

  // POST /api/uploadposts/drafts (media by URL only)
  createDraft(opts = {}) {
    return this._request('/api/uploadposts/drafts', { method: 'POST', json: postFields(opts) });
  }

  // GET /api/uploadposts/drafts
  listDrafts({ profile, limit, offset } = {}) {
    return this._request('/api/uploadposts/drafts', { query: { profile_username: profile, limit, offset } });
  }

  // GET /api/uploadposts/drafts/:id
  getDraft(id) {
    if (!id) throw new Error('id is required');
    return this._request(`/api/uploadposts/drafts/${encodeURIComponent(id)}`);
  }

  // PATCH /api/uploadposts/drafts/:id (fields left out are kept)
  updateDraft(id, opts = {}) {
    if (!id) throw new Error('id is required');
    return this._request(`/api/uploadposts/drafts/${encodeURIComponent(id)}`, {
      method: 'PATCH', json: postFields(opts),
    });
  }

  // DELETE /api/uploadposts/drafts/:id
  deleteDraft(id) {
    if (!id) throw new Error('id is required');
    return this._request(`/api/uploadposts/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // GET /api/uploadposts/users/preferences
  getPreferences() {
    return this._request('/api/uploadposts/users/preferences');
  }

  // POST /api/uploadposts/users/preferences ({ week_start, default_timezone })
  setPreferences(prefs = {}) {
    return this._request('/api/uploadposts/users/preferences', { method: 'POST', json: prefs });
  }

  // DELETE /api/uploadposts/schedule/:jobId
  cancelScheduled(jobId) {
    if (!jobId) throw new Error('jobId is required');
    return this._request(`/api/uploadposts/schedule/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
  }

  // GET /api/uploadposts/history (start/end ISO, at most 2 months apart)
  history({
    limit, offset, page, platform, status, profile, requestId, externalId, jobId, start, end,
  } = {}) {
    return this._request('/api/uploadposts/history', {
      query: {
        limit,
        offset,
        page,
        platform,
        status,
        profile_username: profile,
        request_id: requestId,
        external_id: externalId,
        job_id: jobId,
        start,
        end,
      },
    });
  }

  // GET /api/uploadposts/post-analytics/{request_id} (latest numbers of one post)
  postAnalytics(requestId, { platform } = {}) {
    if (!requestId) throw new Error('requestId is required');
    return this._request(`/api/uploadposts/post-analytics/${encodeURIComponent(requestId)}`, { query: { platform } });
  }

  // POST /api/uploadposts/post-analytics/{request_id}/refresh (read again now; daily cap per plan)
  refreshPostAnalytics(requestId, { platform } = {}) {
    if (!requestId) throw new Error('requestId is required');
    return this._request(`/api/uploadposts/post-analytics/${encodeURIComponent(requestId)}/refresh`, {
      method: 'POST', json: platform ? { platform } : {},
    });
  }

  // GET /api/analytics/{profile} (totals of posts published with WePost247; days 7 or 28)
  profileAnalytics(profile, { days, platforms } = {}) {
    if (!profile) throw new Error('profile is required');
    return this._request(`/api/analytics/${encodeURIComponent(profile)}`, {
      query: { days, platforms: Array.isArray(platforms) ? platforms.join(',') : platforms },
    });
  }

  // GET /api/uploadposts/comments (replies under a post published with WePost247; Bluesky, Mastodon)
  getComments({ platform, user, requestId, postId, postUrl, commentId, limit, depth } = {}) {
    if (!platform || !user) throw new Error('platform and user are required');
    if (!requestId && !postId && !postUrl) throw new Error('requestId, postId or postUrl is required');
    return this._request('/api/uploadposts/comments', {
      query: {
        platform, user, request_id: requestId, post_id: postId, post_url: postUrl, comment_id: commentId, limit, depth,
      },
    });
  }

  // POST /api/uploadposts/comments/create (reply to the post or to one reply in its thread)
  replyToComment({ platform, user, message, commentId, requestId, postId, postUrl } = {}) {
    if (!platform || !user || !message) throw new Error('platform, user and message are required');
    return this._request('/api/uploadposts/comments/create', {
      method: 'POST',
      json: {
        platform, user, message, comment_id: commentId, request_id: requestId, post_id: postId, post_url: postUrl,
      },
    });
  }

  // DELETE /api/uploadposts/comments/delete (only your own replies)
  deleteComment({ platform, user, commentId } = {}) {
    if (!platform || !user || !commentId) throw new Error('platform, user and commentId are required');
    return this._request('/api/uploadposts/comments/delete', { method: 'DELETE', json: { platform, user, comment_id: commentId } });
  }

  // GET /api/uploadposts/webhook
  getWebhook() {
    return this._request('/api/uploadposts/webhook');
  }

  // POST /api/uploadposts/posts/retry (re-runs only the failed platforms)
  retryPost({ jobId, requestId } = {}) {
    if (!jobId && !requestId) throw new Error('jobId or requestId is required');
    return this._request('/api/uploadposts/posts/retry', {
      method: 'POST', json: { job_id: jobId, request_id: requestId },
    });
  }

  // POST /api/uploadposts/posts/unpublish (delete the published post; platforms optional)
  unpublishPost({ jobId, requestId, platforms } = {}) {
    if (!jobId && !requestId) throw new Error('jobId or requestId is required');
    return this._request('/api/uploadposts/posts/unpublish', {
      method: 'POST', json: { job_id: jobId, request_id: requestId, platforms },
    });
  }

  // POST /api/uploadposts/posts/edit (new text of a published post on one platform)
  editPost({
    jobId, requestId, platform, text, title, description,
  } = {}) {
    if (!jobId && !requestId) throw new Error('jobId or requestId is required');
    if (!platform) throw new Error('platform is required');
    return this._request('/api/uploadposts/posts/edit', {
      method: 'POST',
      json: {
        job_id: jobId, request_id: requestId, platform, text, title, description,
      },
    });
  }

  // POST /api/uploadposts/users/generate-jwt (white-label connect page link, 48 h)
  generateJwt(username, {
    redirectUrl, logoImage, redirectButtonText, connectTitle, connectDescription, platforms,
    showCalendar, readonlyCalendar, language, connectTheme, brandColor,
  } = {}) {
    return this._request('/api/uploadposts/users/generate-jwt', {
      method: 'POST',
      json: {
        username,
        redirect_url: redirectUrl,
        logo_image: logoImage,
        redirect_button_text: redirectButtonText,
        connect_title: connectTitle,
        connect_description: connectDescription,
        platforms,
        show_calendar: showCalendar,
        readonly_calendar: readonlyCalendar,
        language,
        connect_theme: connectTheme,
        brand_color: brandColor,
      },
    });
  }

  // GET /api/uploadposts/users/validate-jwt
  validateJwt(token) {
    return this._request('/api/uploadposts/users/validate-jwt', { query: { token } });
  }

  // DELETE /api/uploadposts/users/generate-jwt (revoke one link)
  revokeJwt(token) {
    return this._request('/api/uploadposts/users/generate-jwt', { method: 'DELETE', json: { token } });
  }

  // POST /api/uploadposts/users/:username/revoke-links (revoke every link of a profile)
  revokeConnectLinks(username) {
    return this._request(`/api/uploadposts/users/${encodeURIComponent(username)}/revoke-links`, { method: 'POST' });
  }

  // POST /api/uploadposts/oauth/:platform/start (Connect API: your own connect page)
  connectStart(platform, { profile, redirectUrl } = {}) {
    if (!platform) throw new Error('platform is required');
    return this._request(`/api/uploadposts/oauth/${encodeURIComponent(platform)}/start`, {
      method: 'POST', json: { profile_username: profile, redirect_url: redirectUrl },
    });
  }

  // PUT /api/uploadposts/webhook (events: optional list; default all)
  setWebhook(url, { events } = {}) {
    return this._request('/api/uploadposts/webhook', { method: 'PUT', json: { url, events } });
  }

  // POST /api/uploadposts/webhook/test
  testWebhook() {
    return this._request('/api/uploadposts/webhook/test', { method: 'POST' });
  }

  // POST /api/uploadposts/webhook/rotate-secret (the new secret is shown once)
  rotateWebhookSecret() {
    return this._request('/api/uploadposts/webhook/rotate-secret', { method: 'POST' });
  }

  // GET /api/uploadposts/webhooks/deliveries
  listWebhookDeliveries({
    status, event, limit, offset,
  } = {}) {
    return this._request('/api/uploadposts/webhooks/deliveries', {
      query: {
        status, event, limit, offset,
      },
    });
  }

  // POST /api/uploadposts/webhooks/deliveries/:id/redeliver
  redeliverWebhook(deliveryId) {
    if (!deliveryId) throw new Error('deliveryId is required');
    return this._request(
      `/api/uploadposts/webhooks/deliveries/${encodeURIComponent(deliveryId)}/redeliver`, { method: 'POST' });
  }

  // POST /api/uploadposts/webhook/resume (after it was paused for failing)
  resumeWebhook() {
    return this._request('/api/uploadposts/webhook/resume', { method: 'POST' });
  }

  // DELETE /api/uploadposts/webhook
  deleteWebhook() {
    return this._request('/api/uploadposts/webhook', { method: 'DELETE' });
  }

  // GET /api/uploadposts/queue/settings
  getQueue(username) {
    return this._request('/api/uploadposts/queue/settings', { query: { profile_username: username } });
  }

  // PUT /api/uploadposts/queue/settings
  setQueue(username, { timezone, slots, maxPostsPerSlot } = {}) {
    return this._request('/api/uploadposts/queue/settings', {
      method: 'PUT',
      json: {
        profile_username: username, timezone, slots, max_posts_per_slot: maxPostsPerSlot,
      },
    });
  }

  // POST /api/uploadposts/bulk: up to 100 scheduled/queued posts, all or nothing.
  // posts: [{ text, media_urls?, media_ids?, platforms?, profile_username?, scheduled_date? | add_to_queue?, timezone?, options? }]
  // profile / platforms / timezone are defaults for posts without their own.
  bulkSchedule(posts, { profile, platforms, timezone } = {}) {
    if (!Array.isArray(posts) || !posts.length) throw new Error('posts must be a non-empty array');
    return this._request('/api/uploadposts/bulk', {
      method: 'POST', json: { posts, profile_username: profile, platforms, timezone },
    });
  }

  // GET /api/uploadposts/queue/preview
  queuePreview(username, count) {
    return this._request('/api/uploadposts/queue/preview', {
      query: { profile_username: username, count },
    });
  }
}

// Platforms the API posts to (same names as the API's `platform` field).
const PLATFORMS = Object.freeze(['bluesky', 'mastodon', 'telegram', 'discord', 'devto', 'hashnode', 'wordpress', 'youtube', 'linkedin', 'facebook', 'instagram', 'pinterest', 'slack', 'lemmy', 'listmonk', 'whop', 'nostr', 'threads', 'x']);

// WePost247 / WePost247Error are the public names (0.1.1); Multipost / MultipostError stay for older code.
module.exports = {
  WePost247: Multipost, WePost247Error: MultipostError, Multipost, MultipostError, DEFAULT_BASE_URL, PLATFORMS,
};
