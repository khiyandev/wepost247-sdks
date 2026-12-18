"""Minimal Python SDK for the multipost HTTP API.

Standard library only (urllib.request, json, uuid, mimetypes, os):
no dependencies, no build step. Python 3.9+.

Thin client: every method maps to one API endpoint, using the exact
form/JSON field names the server expects.
"""

import json
import mimetypes
import os
import urllib.error
import urllib.parse
import urllib.request
import uuid

DEFAULT_BASE_URL = "https://wepost247.com"
DEFAULT_TIMEOUT = 300

# Platforms the API posts to (same names as the API's `platform` field).
PLATFORMS = (
    "bluesky",
    "mastodon",
    "telegram",
    "discord",
    "devto",
    "hashnode",
    "wordpress",
    "youtube",
    "linkedin",
    "facebook",
    "instagram",
    "pinterest",
    "slack",
    "lemmy",
    "listmonk",
    "whop",
    "nostr",
    "threads",
    "x",
)

_IMAGE_MIME_BY_EXT = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".heic": "image/heic",
}

_DOCUMENT_MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

_VIDEO_MIME_BY_EXT = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
}

_CHUNK_SIZE = 65536


class MultipostError(Exception):
    """Raised on any non-2xx response.

    Attributes: status (HTTP code), code (the API ``error`` string),
    body (decoded JSON, or raw text when the body is not JSON).
    """

    def __init__(self, status, code, body):
        super().__init__("multipost request failed (status %s, code %s)" % (status, code))
        self.status = status
        self.code = code
        self.body = body


def _post_fields(user=None, platforms=None, text=None, description=None,
                 overrides=None, scheduled_date=None, timezone=None,
                 photos=None, video=None, extra=None):
    """Optional post fields for edits and drafts: only what is given is sent."""
    body = {}
    if user is not None:
        body["user"] = user
    if platforms is not None:
        body["platforms"] = list(platforms)
    if text is not None:
        body["title"] = text
    if description is not None:
        body["description"] = description
    for platform, title in (overrides or {}).items():
        body["%s_title" % platform] = title
    if scheduled_date is not None:
        body["scheduled_date"] = scheduled_date
    if timezone is not None:
        body["timezone"] = timezone
    if photos is not None:
        body["photos"] = list(photos)
    if video is not None:
        body["video"] = video
    if extra:
        body.update(extra)
    return body


def _field_str(value):
    if value is True:
        return "true"
    if value is False:
        return "false"
    return str(value)


def _mime_for(filename, table, fallback):
    ext = os.path.splitext(str(filename).lower())[1]
    return table.get(ext) or mimetypes.guess_type(filename)[0] or fallback


class _MultipartStream:
    """Seek-free request body that streams files from disk in chunks.

    http.client sends any object with a ``read()`` method in blocks, so
    videos are never read fully into memory. ``__len__`` supplies the
    exact Content-Length.
    """

    def __init__(self, boundary, fields, files):
        # fields: list of (name, value:str); files: list of
        # (fieldname, filename, content_type, path|None, data|None).
        self._segments = []
        self._length = 0
        for name, value in fields:
            head = (
                "--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n"
                % (boundary, name)
            ).encode()
            chunk = head + _field_str(value).encode("utf-8") + b"\r\n"
            self._segments.append(("bytes", chunk))
            self._length += len(chunk)
        for fieldname, filename, content_type, fpath, data in files:
            head = (
                "--%s\r\nContent-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\n"
                "Content-Type: %s\r\n\r\n" % (boundary, fieldname, filename, content_type)
            ).encode()
            self._segments.append(("bytes", head))
            self._length += len(head)
            if fpath is not None:
                size = os.path.getsize(fpath)
                self._segments.append(("file", fpath))
                self._length += size
            else:
                self._segments.append(("bytes", data))
                self._length += len(data)
            self._segments.append(("bytes", b"\r\n"))
            self._length += 2
        closing = ("--%s--\r\n" % boundary).encode()
        self._segments.append(("bytes", closing))
        self._length += len(closing)
        self._index = 0
        self._offset = 0
        self._handle = None

    def __len__(self):
        return self._length

    def _close_handle(self):
        if self._handle is not None:
            try:
                self._handle.close()
            except OSError:
                pass
            self._handle = None

    def read(self, size=-1):
        out = bytearray()
        remaining = None if size is None or size < 0 else size
        while self._index < len(self._segments) and (remaining is None or remaining > 0):
            kind, payload = self._segments[self._index]
            if kind == "bytes":
                chunk = payload[self._offset :]
                if remaining is not None:
                    chunk = chunk[:remaining]
                out += chunk
                self._offset += len(chunk)
                if remaining is not None:
                    remaining -= len(chunk)
                if self._offset >= len(payload):
                    self._index += 1
                    self._offset = 0
            else:  # file segment, streamed from disk in chunks
                if self._handle is None:
                    self._handle = open(payload, "rb")
                    if self._offset:
                        self._handle.seek(self._offset)
                want = _CHUNK_SIZE if remaining is None else min(_CHUNK_SIZE, remaining)
                chunk = self._handle.read(want)
                if not chunk:
                    self._close_handle()
                    self._index += 1
                    self._offset = 0
                    continue
                out += chunk
                self._offset += len(chunk)
                if remaining is not None:
                    remaining -= len(chunk)
        return bytes(out)


def _media_parts(item, field, images):
    """Normalize one media item to a ("text"|"file", ...) tuple.

    A media item is a URL string, {"path": ...} for a local file, or
    {"data": bytes, "filename": ..., "content_type": ...} for inline data.
    """
    if isinstance(item, str):
        if not item:
            raise ValueError("%s URL must be a non-empty string" % field)
        return ("text", item)
    if isinstance(item, dict):
        if isinstance(item.get("path"), str):
            fallback = "image/jpeg" if images else "video/mp4"
            table = _IMAGE_MIME_BY_EXT if images else _VIDEO_MIME_BY_EXT
            content_type = item.get("content_type") or _mime_for(item["path"], table, fallback)
            return ("file", os.path.basename(item["path"]), content_type, item["path"], None)
        if item.get("data") is not None:
            if not item.get("filename"):
                raise ValueError("%s item with data requires a filename" % field)
            data = item["data"]
            if isinstance(data, str):
                data = data.encode("utf-8")
            else:
                data = bytes(data)
            fallback = "image/jpeg" if images else "video/mp4"
            table = _IMAGE_MIME_BY_EXT if images else _VIDEO_MIME_BY_EXT
            content_type = item.get("content_type") or _mime_for(item["filename"], table, fallback)
            return ("file", item["filename"], content_type, None, data)
    raise ValueError(
        "%s item must be a URL string, {'path': ...}, or "
        "{'data': ..., 'filename': ..., 'content_type': ...}" % field
    )


class Multipost:
    """Client for the multipost HTTP API.

    ``api_key`` is sent as ``Authorization: Apikey <key>``.
    ``timeout`` (seconds, default 300) applies to every request.
    """

    def __init__(self, api_key, base_url=DEFAULT_BASE_URL, timeout=DEFAULT_TIMEOUT):
        if not api_key:
            raise ValueError("api_key is required")
        self.api_key = api_key
        self.base_url = str(base_url).rstrip("/")
        self.timeout = timeout

    def _request(self, path, method="GET", query=None, json_body=None,
                 form=None, idempotency_key=None):
        url = self.base_url + path
        if query:
            qs = urllib.parse.urlencode(
                {k: v for k, v in query.items() if v is not None})
            if qs:
                url += "?" + qs
        headers = {"Authorization": "Apikey %s" % self.api_key}
        if idempotency_key is not None:
            headers["Idempotency-Key"] = str(idempotency_key)
        data = None
        if form is not None:
            fields, files = form
            boundary = uuid.uuid4().hex
            data = _MultipartStream(boundary, fields, files)
            headers["Content-Type"] = "multipart/form-data; boundary=%s" % boundary
            headers["Content-Length"] = str(len(data))
        elif json_body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(json_body).encode("utf-8")
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as res:
                raw = res.read()
                return json.loads(raw.decode("utf-8")) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read()
            try:
                body = json.loads(raw.decode("utf-8")) if raw else None
            except ValueError:
                body = raw.decode("utf-8", "replace") if raw else ""
            code = body.get("error") if isinstance(body, dict) else "unknown_error"
            raise MultipostError(err.code, code or "unknown_error",
                                 body) from None

    # GET /api/uploadposts/me
    def me(self):
        return self._request("/api/uploadposts/me")

    # GET /api/uploadposts/users
    def list_profiles(self):
        return self._request("/api/uploadposts/users")

    # POST /api/uploadposts/users
    def create_profile(self, username, display_name=None):
        body = {"username": username}
        if display_name is not None:
            body["display_name"] = display_name
        return self._request("/api/uploadposts/users", method="POST", json_body=body)

    # DELETE /api/uploadposts/users
    def delete_profile(self, username):
        return self._request("/api/uploadposts/users", method="DELETE",
                             json_body={"username": username})

    # POST /api/uploadposts/users/:platform/credentials
    def connect(self, username, platform, credentials):
        body = {"profile_username": username}
        body.update(credentials)
        return self._request(
            "/api/uploadposts/users/%s/credentials" % urllib.parse.quote(str(platform), safe=""),
            method="POST", json_body=body)

    # DELETE /api/uploadposts/users/social
    def disconnect(self, username, platform):
        return self._request("/api/uploadposts/users/social", method="DELETE",
                             json_body={"profile_username": username,
                                        "social_platform": platform})

    def _upload_fields(self, user, platforms, text, overrides=None,
                       scheduled_date=None, add_to_queue=None,
                       async_upload=None, extra=None):
        if not user:
            raise ValueError("user is required")
        if not platforms:
            raise ValueError("platforms is required")
        if not text:
            raise ValueError("text is required")
        fields = [("user", user)]
        for platform in platforms:
            fields.append(("platform", platform))
        fields.append(("title", text))
        for platform, title in (overrides or {}).items():
            fields.append(("%s_title" % platform, title))
        if scheduled_date is not None:
            fields.append(("scheduled_date", scheduled_date))
        if add_to_queue is not None:
            fields.append(("add_to_queue", "true" if add_to_queue else "false"))
        if async_upload is not None:
            fields.append(("async_upload", "true" if async_upload else "false"))
        # Any other API field (platform options); lists and dicts go as JSON.
        for key, value in (extra or {}).items():
            if isinstance(value, (list, dict)):
                value = json.dumps(value)
            fields.append((key, value))
        return fields

    # POST /api/upload_text
    def upload_text(self, user, platforms, text, overrides=None,
                    scheduled_date=None, add_to_queue=None,
                    async_upload=None, idempotency_key=None, extra=None):
        body = {"user": user, "platform": platforms, "title": text}
        for platform, title in (overrides or {}).items():
            body["%s_title" % platform] = title
        if scheduled_date is not None:
            body["scheduled_date"] = scheduled_date
        if add_to_queue is not None:
            body["add_to_queue"] = add_to_queue
        if async_upload is not None:
            body["async_upload"] = async_upload
        if extra:
            body.update(extra)
        return self._request("/api/upload_text", method="POST",
                             json_body=body, idempotency_key=idempotency_key)

    # POST /api/upload_photos
    def upload_photos(self, user, platforms, text, photos, overrides=None,
                      scheduled_date=None, add_to_queue=None,
                      async_upload=None, idempotency_key=None, extra=None):
        if not photos:
            raise ValueError("photos is required")
        fields = self._upload_fields(user, platforms, text, overrides,
                                     scheduled_date, add_to_queue,
                                     async_upload, extra)
        files = []
        for item in photos:
            kind = _media_parts(item, "photos", True)
            if kind[0] == "text":
                fields.append(("photos", kind[1]))
            else:
                _, filename, content_type, fpath, data = kind
                files.append(("photos", filename, content_type, fpath, data))
        return self._request("/api/upload_photos", method="POST",
                             form=(fields, files),
                             idempotency_key=idempotency_key)

    # POST /api/upload
    def upload_video(self, user, platforms, text, video, overrides=None,
                     scheduled_date=None, add_to_queue=None,
                     async_upload=None, idempotency_key=None, extra=None):
        if video is None:
            raise ValueError("video is required")
        fields = self._upload_fields(user, platforms, text, overrides,
                                     scheduled_date, add_to_queue,
                                     async_upload, extra)
        kind = _media_parts(video, "video", False)
        files = []
        if kind[0] == "text":
            fields.append(("video", kind[1]))
        else:
            _, filename, content_type, fpath, data = kind
            files.append(("video", filename, content_type, fpath, data))
        return self._request("/api/upload", method="POST",
                             form=(fields, files),
                             idempotency_key=idempotency_key)

    # POST /api/upload_document (LinkedIn: PDF/PPT/PPTX/DOC/DOCX; Telegram: any file)
    def upload_document(self, user, platforms, text, document, overrides=None,
                        scheduled_date=None, add_to_queue=None,
                        async_upload=None, idempotency_key=None, extra=None):
        if document is None:
            raise ValueError("document is required")
        fields = self._upload_fields(user, platforms, text, overrides,
                                     scheduled_date, add_to_queue,
                                     async_upload, extra)
        kind = _media_parts(document, "document", False)
        files = []
        if kind[0] == "text":
            fields.append(("document", kind[1]))
        else:
            _, filename, content_type, fpath, data = kind
            if content_type.startswith("video/"):
                content_type = _mime_for(filename, _DOCUMENT_MIME_BY_EXT, "application/octet-stream")
            files.append(("document", filename, content_type, fpath, data))
        return self._request("/api/upload_document", method="POST",
                             form=(fields, files),
                             idempotency_key=idempotency_key)

    # GET /api/uploadposts/pinterest/boards
    def pinterest_boards(self, profile):
        if not profile:
            raise ValueError("profile is required")
        return self._request("/api/uploadposts/pinterest/boards",
                             query={"profile_username": profile})

    # GET /api/uploadposts/status
    def status(self, job_id=None, request_id=None):
        if not job_id and not request_id:
            raise ValueError("job_id or request_id is required")
        return self._request("/api/uploadposts/status",
                             query={"job_id": job_id, "request_id": request_id})

    # GET /api/uploadposts/schedule (all filters optional)
    def list_scheduled(self, from_date=None, to_date=None, limit=None,
                       offset=None, profile=None):
        return self._request("/api/uploadposts/schedule",
                             query={"from": from_date, "to": to_date,
                                    "limit": limit, "offset": offset,
                                    "profile_username": profile})

    # GET /api/uploadposts/schedule/:job_id (one job with its payload)
    def get_scheduled(self, job_id):
        if not job_id:
            raise ValueError("job_id is required")
        return self._request("/api/uploadposts/schedule/%s"
                             % urllib.parse.quote(str(job_id), safe=""))

    # PATCH /api/uploadposts/schedule/:job_id (pending only; media cannot change)
    def edit_scheduled(self, job_id, **fields):
        if not job_id:
            raise ValueError("job_id is required")
        return self._request("/api/uploadposts/schedule/%s"
                             % urllib.parse.quote(str(job_id), safe=""),
                             method="PATCH", json_body=_post_fields(**fields))

    # POST /api/uploadposts/drafts (media by https URL only)
    def create_draft(self, **fields):
        return self._request("/api/uploadposts/drafts", method="POST",
                             json_body=_post_fields(**fields))

    # GET /api/uploadposts/drafts
    def list_drafts(self, profile=None, limit=None, offset=None):
        return self._request("/api/uploadposts/drafts",
                             query={"profile_username": profile,
                                    "limit": limit, "offset": offset})

    # GET /api/uploadposts/drafts/:id
    def get_draft(self, draft_id):
        if not draft_id:
            raise ValueError("draft_id is required")
        return self._request("/api/uploadposts/drafts/%s"
                             % urllib.parse.quote(str(draft_id), safe=""))

    # PATCH /api/uploadposts/drafts/:id (fields left out are kept)
    def update_draft(self, draft_id, **fields):
        if not draft_id:
            raise ValueError("draft_id is required")
        return self._request("/api/uploadposts/drafts/%s"
                             % urllib.parse.quote(str(draft_id), safe=""),
                             method="PATCH", json_body=_post_fields(**fields))

    # DELETE /api/uploadposts/drafts/:id
    def delete_draft(self, draft_id):
        if not draft_id:
            raise ValueError("draft_id is required")
        return self._request("/api/uploadposts/drafts/%s"
                             % urllib.parse.quote(str(draft_id), safe=""),
                             method="DELETE")

    # GET /api/uploadposts/users/preferences
    def get_preferences(self):
        return self._request("/api/uploadposts/users/preferences")

    # POST /api/uploadposts/users/preferences (week_start, default_timezone)
    def set_preferences(self, **prefs):
        return self._request("/api/uploadposts/users/preferences",
                             method="POST", json_body=prefs)

    # DELETE /api/uploadposts/schedule/:job_id
    def cancel_scheduled(self, job_id):
        if not job_id:
            raise ValueError("job_id is required")
        return self._request("/api/uploadposts/schedule/%s" % urllib.parse.quote(str(job_id), safe=""),
                             method="DELETE")

    # GET /api/uploadposts/history (start/end ISO, at most 2 months apart)
    def history(self, limit=None, offset=None, page=None, platform=None,
                status=None, profile=None, request_id=None, job_id=None,
                start=None, end=None, external_id=None):
        return self._request("/api/uploadposts/history",
                             query={"limit": limit, "offset": offset,
                                    "page": page, "platform": platform,
                                    "status": status,
                                    "profile_username": profile,
                                    "request_id": request_id,
                                    "external_id": external_id,
                                    "job_id": job_id,
                                    "start": start, "end": end})

    # GET /api/uploadposts/post-analytics/{request_id} (latest numbers of one post)
    def post_analytics(self, request_id, platform=None):
        if not request_id:
            raise ValueError("request_id is required")
        return self._request("/api/uploadposts/post-analytics/" + urllib.parse.quote(str(request_id), safe=""),
                             query={"platform": platform})

    # POST /api/uploadposts/post-analytics/{request_id}/refresh (daily cap per plan)
    def refresh_post_analytics(self, request_id, platform=None):
        if not request_id:
            raise ValueError("request_id is required")
        return self._request("/api/uploadposts/post-analytics/" + urllib.parse.quote(str(request_id), safe="") + "/refresh",
                             method="POST", json_body={"platform": platform} if platform else {})

    # GET /api/analytics/{profile} (totals of posts published with WePost247; days 7 or 28)
    def profile_analytics(self, profile, days=None, platforms=None):
        if not profile:
            raise ValueError("profile is required")
        if isinstance(platforms, (list, tuple)):
            platforms = ",".join(platforms)
        return self._request("/api/analytics/" + urllib.parse.quote(str(profile), safe=""),
                             query={"days": days, "platforms": platforms})

    # GET /api/uploadposts/comments (replies under a post published with WePost247; Bluesky, Mastodon)
    def get_comments(self, platform, user, request_id=None, post_id=None, post_url=None, comment_id=None, limit=None, depth=None):
        if not platform or not user:
            raise ValueError("platform and user are required")
        if not (request_id or post_id or post_url):
            raise ValueError("request_id, post_id or post_url is required")
        return self._request("/api/uploadposts/comments", query={
            "platform": platform, "user": user, "request_id": request_id, "post_id": post_id, "post_url": post_url,
            "comment_id": comment_id, "limit": limit, "depth": depth})

    # POST /api/uploadposts/comments/create (reply to the post or to one reply in its thread)
    def reply_to_comment(self, platform, user, message, comment_id=None, request_id=None, post_id=None, post_url=None):
        if not platform or not user or not message:
            raise ValueError("platform, user and message are required")
        body = {"platform": platform, "user": user, "message": message}
        for k, v in (("comment_id", comment_id), ("request_id", request_id), ("post_id", post_id), ("post_url", post_url)):
            if v:
                body[k] = v
        return self._request("/api/uploadposts/comments/create", method="POST", json_body=body)

    # DELETE /api/uploadposts/comments/delete (only your own replies)
    def delete_comment(self, platform, user, comment_id):
        if not platform or not user or not comment_id:
            raise ValueError("platform, user and comment_id are required")
        return self._request("/api/uploadposts/comments/delete", method="DELETE",
                             json_body={"platform": platform, "user": user, "comment_id": comment_id})

    # GET /api/uploadposts/webhook
    def get_webhook(self):
        return self._request("/api/uploadposts/webhook")

    # POST /api/uploadposts/posts/retry (re-runs only the failed platforms)
    def retry_post(self, job_id=None, request_id=None):
        if not job_id and not request_id:
            raise ValueError("job_id or request_id is required")
        body = {k: v for k, v in {"job_id": job_id, "request_id": request_id}.items()
                if v is not None}
        return self._request("/api/uploadposts/posts/retry", method="POST",
                             json_body=body)

    # POST /api/uploadposts/posts/unpublish (delete the published post; platforms optional)
    def unpublish_post(self, job_id=None, request_id=None, platforms=None):
        if not job_id and not request_id:
            raise ValueError("job_id or request_id is required")
        body = {k: v for k, v in {"job_id": job_id, "request_id": request_id,
                                  "platforms": platforms}.items() if v is not None}
        return self._request("/api/uploadposts/posts/unpublish", method="POST",
                             json_body=body)

    # POST /api/uploadposts/posts/edit (new text of a published post on one platform)
    def edit_post(self, platform, job_id=None, request_id=None, text=None,
                  title=None, description=None):
        if not job_id and not request_id:
            raise ValueError("job_id or request_id is required")
        body = {k: v for k, v in {"job_id": job_id, "request_id": request_id,
                                  "platform": platform, "text": text, "title": title,
                                  "description": description}.items() if v is not None}
        return self._request("/api/uploadposts/posts/edit", method="POST",
                             json_body=body)

    # POST /api/uploadposts/users/generate-jwt (white-label connect page link, 48 h).
    # Options use the API names: redirect_url, logo_image, redirect_button_text,
    # connect_title, connect_description, platforms, show_calendar,
    # readonly_calendar, language, connect_theme, brand_color.
    def generate_jwt(self, username, **options):
        body = {"username": username}
        body.update({k: v for k, v in options.items() if v is not None})
        return self._request("/api/uploadposts/users/generate-jwt", method="POST",
                             json_body=body)

    # GET /api/uploadposts/users/validate-jwt
    def validate_jwt(self, token):
        return self._request("/api/uploadposts/users/validate-jwt", query={"token": token})

    # DELETE /api/uploadposts/users/generate-jwt (revoke one link)
    def revoke_jwt(self, token):
        return self._request("/api/uploadposts/users/generate-jwt", method="DELETE",
                             json_body={"token": token})

    # POST /api/uploadposts/users/:username/revoke-links
    def revoke_connect_links(self, username):
        return self._request("/api/uploadposts/users/%s/revoke-links"
                             % urllib.parse.quote(username, safe=""), method="POST")

    # POST /api/uploadposts/oauth/:platform/start (Connect API: your own connect page)
    def connect_start(self, platform, profile, redirect_url):
        return self._request("/api/uploadposts/oauth/%s/start"
                             % urllib.parse.quote(platform, safe=""), method="POST",
                             json_body={"profile_username": profile,
                                        "redirect_url": redirect_url})

    # PUT /api/uploadposts/webhook (events: optional list; default all)
    def set_webhook(self, url, events=None):
        body = {"url": url}
        if events is not None:
            body["events"] = list(events)
        return self._request("/api/uploadposts/webhook", method="PUT",
                             json_body=body)

    # POST /api/uploadposts/webhook/test
    def test_webhook(self):
        return self._request("/api/uploadposts/webhook/test", method="POST",
                             json_body={})

    # POST /api/uploadposts/webhook/rotate-secret (the new secret is shown once)
    def rotate_webhook_secret(self):
        return self._request("/api/uploadposts/webhook/rotate-secret",
                             method="POST", json_body={})

    # POST /api/uploadposts/webhook/resume (after it was paused for failing)
    def resume_webhook(self):
        return self._request("/api/uploadposts/webhook/resume",
                             method="POST", json_body={})

    # GET /api/uploadposts/webhooks/deliveries
    def list_webhook_deliveries(self, status=None, event=None, limit=None,
                                offset=None):
        return self._request("/api/uploadposts/webhooks/deliveries",
                             query={"status": status, "event": event,
                                    "limit": limit, "offset": offset})

    # POST /api/uploadposts/webhooks/deliveries/:id/redeliver
    def redeliver_webhook(self, delivery_id):
        if not delivery_id:
            raise ValueError("delivery_id is required")
        return self._request(
            "/api/uploadposts/webhooks/deliveries/%s/redeliver"
            % urllib.parse.quote(str(delivery_id), safe=""), method="POST",
            json_body={})

    # DELETE /api/uploadposts/webhook
    def delete_webhook(self):
        return self._request("/api/uploadposts/webhook", method="DELETE")

    # GET /api/uploadposts/queue/settings
    def get_queue(self, username):
        return self._request("/api/uploadposts/queue/settings",
                             query={"profile_username": username})

    # PUT /api/uploadposts/queue/settings
    # slots empty or None: the default times 09:00, 12:00 and 17:00 every day.
    def set_queue(self, username, timezone=None, slots=None, max_posts_per_slot=None):
        body = {"profile_username": username, "timezone": timezone, "slots": slots}
        if max_posts_per_slot is not None:
            body["max_posts_per_slot"] = max_posts_per_slot
        return self._request("/api/uploadposts/queue/settings", method="PUT",
                             json_body=body)

    # POST /api/uploadposts/bulk: up to 100 scheduled/queued posts, all or nothing.
    # posts: list of dicts (text, media_urls, media_ids, platforms,
    # profile_username, scheduled_date or add_to_queue, timezone, options).
    def bulk_schedule(self, posts, profile=None, platforms=None, timezone=None):
        if not posts:
            raise ValueError("posts must be a non-empty list")
        return self._request("/api/uploadposts/bulk", method="POST",
                             json_body={"posts": list(posts), "profile_username": profile,
                                        "platforms": platforms, "timezone": timezone})

    # GET /api/uploadposts/queue/preview
    def queue_preview(self, username, count=None):
        return self._request("/api/uploadposts/queue/preview",
                             query={"profile_username": username, "count": count})



# Public names of the wepost247 package (the source file is multipost.py).
__version__ = "0.3.0"
WePost247 = Multipost
WePost247Error = MultipostError
