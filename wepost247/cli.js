#!/usr/bin/env node
'use strict';

// WePost247 command line (phase 6 W-f): `npx wepost247 <command>`.
// Key from WEPOST247_API_KEY (or MULTIPOST_API_KEY); base URL from
// WEPOST247_BASE_URL (default https://wepost247.com). Output is JSON on stdout;
// errors go to stderr with exit code 1 (2 for wrong usage).

const { parseArgs } = require('node:util');
const { Multipost, MultipostError } = require('./index.js');

const HELP = `WePost247 command line: post to every social network from one place.

Usage: wepost247 <command> [options]

Commands
  me                                   Plan, limits and usage of the workspace
  profiles                             Profiles and their connected accounts
  post --profile P --to a,b --text T   Post now (or later with --at / --queue)
       [--photo URL_OR_FILE ...]         Photos (up to the platform limit)
       [--video URL_OR_FILE]             One video
       [--document URL_OR_FILE]          One document (LinkedIn, Telegram)
       [--title T] [--description D]     Headline instead of --text / long body (YouTube, articles)
       [--at 2027-01-05T09:00] [--tz Europe/Berlin]   Schedule
       [--queue]                         Next free queue slot
       [--option key=value ...]          Any per-platform option, e.g. --option youtube_privacy=unlisted
       [--idempotency-key K]             Safe retries
  status <request_id|job_id>           Result of a post
  scheduled                            Posts waiting to go out
  cancel <job_id>                      Cancel a scheduled post
  queue <profile> [--count N]          Next free queue times

Environment
  WEPOST247_API_KEY    API key from the dashboard (Settings -> API keys)
  WEPOST247_BASE_URL   Optional, default https://wepost247.com

Docs: https://wepost247.com/docs/sdks
`;

function usage(msg) {
  if (msg) process.stderr.write(`${msg}\n\n`);
  process.stderr.write(HELP);
  process.exit(2);
}

// "photo.jpg" -> { path }, "https://..." -> URL string.
function media(v) {
  return /^https?:\/\//i.test(v) ? v : { path: v };
}

function options(list) {
  const out = {};
  for (const kv of list || []) {
    const i = kv.indexOf('=');
    if (i < 1) usage(`--option needs key=value: ${kv}`);
    out[kv.slice(0, i)] = kv.slice(i + 1);
  }
  return out;
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { process.stdout.write(HELP); return; }
  if (cmd === '--version' || cmd === '-v') {
    let version = '0.0.0';
    try { version = require('./package.json').version; } catch { /* running from the repository */ }
    process.stdout.write(`${version}\n`);
    return;
  }
  const { values: v, positionals: pos } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      profile: { type: 'string' },
      to: { type: 'string' },
      text: { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
      photo: { type: 'string', multiple: true },
      video: { type: 'string' },
      document: { type: 'string' },
      at: { type: 'string' },
      tz: { type: 'string' },
      queue: { type: 'boolean' },
      option: { type: 'string', multiple: true },
      'idempotency-key': { type: 'string' },
      count: { type: 'string' },
    },
  });
  const apiKey = process.env.WEPOST247_API_KEY || process.env.MULTIPOST_API_KEY;
  if (!apiKey) usage('Set WEPOST247_API_KEY to your API key (dashboard: Settings -> API keys).');
  const wp = new Multipost({ apiKey, baseUrl: process.env.WEPOST247_BASE_URL || process.env.MULTIPOST_BASE_URL || undefined });

  let out;
  switch (cmd) {
    case 'me': out = await wp.me(); break;
    case 'profiles': out = await wp.listProfiles(); break;
    case 'status': {
      const id = pos[0];
      if (!id) usage('status needs a request_id or job_id');
      // Request ids and job ids look alike: the request id first, then the job id.
      try {
        out = await wp.status({ requestId: id });
      } catch (err) {
        if (!(err instanceof MultipostError) || err.status !== 404) throw err;
        out = await wp.status({ jobId: id });
      }
      break;
    }
    case 'scheduled': out = await wp.listScheduled(); break;
    case 'cancel': if (!pos[0]) usage('cancel needs a job_id'); out = await wp.cancelScheduled(pos[0]); break;
    case 'queue': if (!pos[0]) usage('queue needs a profile'); out = await wp.queuePreview(pos[0], v.count ? Number(v.count) : undefined); break;
    case 'post': {
      if (!v.profile || !v.to) usage('post needs --profile and --to (comma-separated platforms)');
      if (!v.text && !v.title) usage('post needs --text');
      if (v.at && v.queue) usage('use --at or --queue, not both');
      const common = {
        user: v.profile,
        platforms: v.to.split(',').map((s) => s.trim()).filter(Boolean),
        text: v.text || v.title,
        ...(v.at ? { scheduledDate: v.at } : {}),
        ...(v.tz ? { timezone: v.tz } : {}),
        ...(v.queue ? { addToQueue: true } : {}),
        ...(v['idempotency-key'] ? { idempotencyKey: v['idempotency-key'] } : {}),
        extra: { ...(v.description ? { description: v.description } : {}), ...options(v.option) },
      };
      const kinds = [v.photo && v.photo.length, v.video, v.document].filter(Boolean).length;
      if (kinds > 1) usage('use photos, a video or a document, not several');
      if (v.photo && v.photo.length) out = await wp.uploadPhotos({ ...common, photos: v.photo.map(media) });
      else if (v.video) out = await wp.uploadVideo({ ...common, video: media(v.video) });
      else if (v.document) out = await wp.uploadDocument({ ...common, document: media(v.document) });
      else out = await wp.uploadText(common);
      break;
    }
    default: usage(`Unknown command: ${cmd}`);
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((err) => {
    if (err instanceof MultipostError) process.stderr.write(`Error: ${err.code} (HTTP ${err.status})\n`);
    else process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  });
}

module.exports = { main, HELP };
