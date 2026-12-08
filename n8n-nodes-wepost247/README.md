# @wepost247/n8n-nodes-wepost247

[n8n](https://n8n.io) community node for [WePost247](https://wepost247.com): post to Instagram, Facebook, YouTube,
LinkedIn, Threads, Pinterest, Bluesky, Mastodon, Telegram, Discord, Slack, WordPress and more from a workflow.

## Install

In n8n: Settings → Community Nodes → Install → `@wepost247/n8n-nodes-wepost247`.

## Credentials

Create a **WePost247 API** credential with an API key from the WePost247 dashboard (Settings → API keys).

## Operations

- **Post → Create**: text, photos, a video or a document (by https link) to the platforms you pick, now, at a time
  (with time zone), or in the profile's next free queue slot. Optional: description, first comment, external id,
  idempotency key, any per-platform option as JSON.
- **Post → Get Status**: results per platform (request id or job id).
- **Post → List Scheduled** and **Cancel Scheduled**.
- **Profile → List**: profiles and their connected accounts.

To react to finished posts, point a WePost247 webhook (Settings → Webhook) at an n8n **Webhook** node.

Docs: https://wepost247.com/docs/ · MIT licence. WePost247 is a service of Khiyan Dev Private Limited.
