# wepost247

Official Node.js SDK and command line for [WePost247](https://wepost247.com): post to Instagram, Facebook, YouTube,
LinkedIn, Threads, Pinterest, Bluesky, Mastodon, Telegram, Discord, Slack, WordPress and more with one API call.

- No dependencies. Node.js 18.17 or newer.
- Every API endpoint: profiles, connecting accounts, posting text, photos, video and documents, scheduling, the queue,
  drafts, webhooks, editing and unpublishing posts, white-label connect links.
- TypeScript types included.
- GitHub Action: [`khiyandev/wepost247-action`](https://github.com/khiyandev/wepost247-action).

## Install

```sh
npm install wepost247
```

## Quick start

Get an API key in the dashboard (Settings → API keys).

```js
const { WePost247, WePost247Error } = require('wepost247');

const wp = new WePost247({ apiKey: process.env.WEPOST247_API_KEY });

// Post now to two networks.
const post = await wp.uploadText({
  user: 'my-brand',                 // the profile
  platforms: ['bluesky', 'linkedin'],
  text: 'We just shipped v2!',
});
console.log(post.results);

// Photos (URLs or local files), scheduled for later.
await wp.uploadPhotos({
  user: 'my-brand',
  platforms: ['instagram', 'pinterest'],
  text: 'Launch day',
  photos: ['https://example.com/a.jpg', { path: './b.jpg' }],
  scheduledDate: '2027-01-05T09:00',
  timezone: 'Europe/London',
});

// Next free slot in the profile's queue.
await wp.uploadText({ user: 'my-brand', platforms: ['threads'], text: 'Tip of the day', addToQueue: true });
```

Errors throw `WePost247Error` with `status` and `code` (for example `plan_limit_uploads` or `profile_not_found`);
the codes are listed at [wepost247.com/docs/errors](https://wepost247.com/docs/errors). Pass `idempotencyKey`
to retry a post safely.

## Command line

```sh
export WEPOST247_API_KEY=mp_...
npx wepost247 profiles
npx wepost247 post --profile my-brand --to bluesky,linkedin --text "We just shipped v2!"
npx wepost247 post --profile my-brand --to instagram --text "Launch day" --photo ./a.jpg --at 2027-01-05T09:00 --tz Europe/London
npx wepost247 status <request_id>
npx wepost247 --help
```

## AI assistants

Use the hosted MCP server `https://wepost247.com/mcp` (sign in, no key), or run the local one with
[`@wepost247/mcp`](https://www.npmjs.com/package/@wepost247/mcp).

## Links

- Documentation: https://wepost247.com/docs/
- API reference (OpenAPI): https://wepost247.com/openapi.json
- Support: support@wepost247.com

MIT licence. WePost247 is a service of Khiyan Dev Private Limited.
