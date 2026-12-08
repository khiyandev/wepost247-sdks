# wepost247

Official Python SDK for [WePost247](https://wepost247.com): post to Instagram, Facebook, YouTube, LinkedIn, Threads,
Pinterest, Bluesky, Mastodon, Telegram, Discord, Slack, WordPress and more with one API call.

- Standard library only, no dependencies. Python 3.9 or newer.
- Every API endpoint: profiles, connecting accounts, posting text, photos, video and documents, scheduling, the queue,
  drafts, webhooks, editing and unpublishing posts, white-label connect links.

## Install

```sh
pip install wepost247
```

## Quick start

Get an API key in the dashboard (Settings → API keys).

```python
import os
from wepost247 import WePost247, WePost247Error

wp = WePost247(api_key=os.environ["WEPOST247_API_KEY"])

post = wp.upload_text(user="my-brand", platforms=["bluesky", "linkedin"], text="We just shipped v2!")
print(post["results"])

wp.upload_photos(
    user="my-brand",
    platforms=["instagram", "pinterest"],
    text="Launch day",
    photos=["https://example.com/a.jpg", {"path": "./b.jpg"}],
    scheduled_date="2027-01-05T09:00",
    extra={"timezone": "Europe/London"},
)

try:
    wp.upload_text(user="nobody", platforms=["threads"], text="Hi")
except WePost247Error as err:
    print(err.status, err.code)  # 404 profile_not_found
```

Error codes are listed at [wepost247.com/docs/errors](https://wepost247.com/docs/errors).

## Links

- Documentation: https://wepost247.com/docs/
- API reference (OpenAPI): https://wepost247.com/openapi.json
- Support: support@wepost247.com

MIT licence. WePost247 is a service of Khiyan Dev Private Limited.
