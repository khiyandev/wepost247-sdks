'use strict';
// n8n node for WePost247: post to every social network from a workflow.
// Plain JavaScript, no build step, no runtime dependencies.

const show = (resource, operation) => ({ show: { resource: [resource], operation: [operation] } });

const PLATFORMS = ['bluesky', 'devto', 'discord', 'facebook', 'hashnode', 'instagram', 'lemmy', 'linkedin', 'listmonk', 'mastodon',
  'nostr', 'pinterest', 'slack', 'telegram', 'threads', 'whop', 'wordpress', 'x', 'youtube'];

function parseJsonParam(value, name) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { throw new Error(`${name} is not valid JSON`); }
}

function list(value) {
  return (Array.isArray(value) ? value : String(value || '').split(/[,\n]/)).map((v) => String(v).trim()).filter(Boolean);
}

// WePost247 errors are { success: false, error: "<code>" }.
function apiError(e) {
  const res = e && (e.response || (e.cause && e.cause.response));
  let body = res && (res.body !== undefined ? res.body : res.data);
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* keep text */ } }
  if (body && typeof body.error === 'string') {
    const status = res.status || res.statusCode || e.httpCode;
    return Object.assign(new Error(`WePost247 ${body.error}${status ? ` (HTTP ${status})` : ''}`), {
      code: body.error, status, description: 'Error codes: https://wepost247.com/docs/errors',
    });
  }
  return e;
}

class WePost247 {
  constructor() {
    this.description = {
      displayName: 'WePost247',
      name: 'wePost247',
      icon: 'file:wepost247.svg',
      group: ['output'],
      version: 1,
      subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
      description: 'Post, schedule and queue social media posts with WePost247',
      defaults: { name: 'WePost247' },
      inputs: ['main'],
      outputs: ['main'],
      credentials: [{ name: 'wePost247Api', required: true }],
      properties: [
        {
          displayName: 'Resource',
          name: 'resource',
          type: 'options',
          noDataExpression: true,
          options: [
            { name: 'Post', value: 'post' },
            { name: 'Profile', value: 'profile' },
          ],
          default: 'post',
        },
        {
          displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
          displayOptions: { show: { resource: ['post'] } },
          options: [
            { name: 'Create', value: 'create', action: 'Create a post', description: 'Post now, at a time, or in the next queue slot' },
            { name: 'Get Status', value: 'status', action: 'Get the status of a post', description: 'Results per platform' },
            { name: 'List Scheduled', value: 'scheduled', action: 'List scheduled posts', description: 'Posts waiting to go out' },
            { name: 'Cancel Scheduled', value: 'cancel', action: 'Cancel a scheduled post', description: 'Cancel a post that has not gone out yet' },
          ],
          default: 'create',
        },
        {
          displayName: 'Operation', name: 'operation', type: 'options', noDataExpression: true,
          displayOptions: { show: { resource: ['profile'] } },
          options: [{ name: 'List', value: 'list', action: 'List profiles', description: 'Profiles and their connected accounts' }],
          default: 'list',
        },
        // --- post: create ---
        {
          displayName: 'Profile', name: 'profile', type: 'string', default: '', required: true, displayOptions: show('post', 'create'),
          description: 'Profile username (a brand or client) whose connected accounts post',
        },
        {
          displayName: 'Platforms', name: 'platforms', type: 'multiOptions', default: [], required: true, displayOptions: show('post', 'create'),
          options: PLATFORMS.map((p) => ({ name: p, value: p })),
        },
        {
          displayName: 'Text', name: 'text', type: 'string', typeOptions: { rows: 4 }, default: '', required: true, displayOptions: show('post', 'create'),
          description: 'The post text (the headline for YouTube and articles)',
        },
        {
          displayName: 'Media', name: 'media', type: 'options', default: 'none', displayOptions: show('post', 'create'),
          options: [
            { name: 'None (Text Only)', value: 'none' },
            { name: 'Photos', value: 'photos' },
            { name: 'Video', value: 'video' },
            { name: 'Document', value: 'document' },
          ],
        },
        {
          displayName: 'Media URLs', name: 'mediaUrls', type: 'string', default: '',
          displayOptions: { show: { resource: ['post'], operation: ['create'], media: ['photos', 'video', 'document'] } },
          description: 'https link(s); for photos, several separated by commas or new lines',
        },
        {
          displayName: 'When', name: 'when', type: 'options', default: 'now', displayOptions: show('post', 'create'),
          options: [
            { name: 'Now', value: 'now' },
            { name: 'At a Time', value: 'schedule' },
            { name: 'Next Free Queue Slot', value: 'queue' },
          ],
        },
        {
          displayName: 'Date and Time', name: 'scheduledDate', type: 'string', default: '',
          displayOptions: { show: { resource: ['post'], operation: ['create'], when: ['schedule'] } },
          placeholder: '2027-01-05T09:00', description: 'ISO 8601; without an offset it is local time in the time zone below',
        },
        {
          displayName: 'Additional Fields', name: 'additional', type: 'collection', placeholder: 'Add Field', default: {}, displayOptions: show('post', 'create'),
          options: [
            { displayName: 'Time Zone', name: 'timezone', type: 'string', default: '', placeholder: 'Europe/London' },
            { displayName: 'Description', name: 'description', type: 'string', typeOptions: { rows: 4 }, default: '', description: 'Long text: YouTube description, article body' },
            { displayName: 'First Comment', name: 'first_comment', type: 'string', default: '' },
            { displayName: 'External ID', name: 'external_id', type: 'string', default: '', description: 'Your own id, echoed in webhooks and history' },
            { displayName: 'Idempotency Key', name: 'idempotencyKey', type: 'string', default: '', description: 'Retry safely: the same key never posts twice' },
            {
              displayName: 'Platform Options (JSON)', name: 'options', type: 'json', default: '{}',
              description: 'Any per-platform option, e.g. {"youtube_privacy": "unlisted", "visibility": "PUBLIC"}. List: https://wepost247.com/docs/posting',
            },
          ],
        },
        // --- post: status / cancel ---
        {
          displayName: 'Request ID or Job ID', name: 'postId', type: 'string', default: '', required: true, displayOptions: show('post', 'status'),
        },
        {
          displayName: 'Job ID', name: 'jobId', type: 'string', default: '', required: true, displayOptions: show('post', 'cancel'),
        },
        {
          displayName: 'Profile', name: 'scheduledProfile', type: 'string', default: '', displayOptions: show('post', 'scheduled'),
          description: 'Only this profile (optional)',
        },
      ],
    };
  }

  async execute() {
    const items = this.getInputData();
    const out = [];
    const creds = await this.getCredentials('wePost247Api');
    const base = String(creds.baseUrl || 'https://wepost247.com').replace(/\/+$/, '');
    const call = async (method, url, body, headers, qs) => {
      try {
        return await this.helpers.httpRequestWithAuthentication.call(this, 'wePost247Api', {
          method, baseURL: base, url, json: true, ...(body ? { body } : {}), ...(headers ? { headers } : {}), ...(qs ? { qs } : {}),
        });
      } catch (e) {
        throw apiError(e);
      }
    };
    const enc = encodeURIComponent;

    for (let i = 0; i < items.length; i++) {
      try {
        const resource = this.getNodeParameter('resource', i);
        const operation = this.getNodeParameter('operation', i);
        let result;
        if (resource === 'profile' && operation === 'list') {
          result = await call('GET', '/api/uploadposts/users');
        } else if (resource === 'post' && operation === 'create') {
          const media = this.getNodeParameter('media', i, 'none');
          const when = this.getNodeParameter('when', i, 'now');
          const add = this.getNodeParameter('additional', i, {});
          const platforms = this.getNodeParameter('platforms', i);
          if (!Array.isArray(platforms) || !platforms.length) throw new Error('Choose at least one platform');
          const body = {
            ...(parseJsonParam(add.options, 'Platform Options') || {}),
            user: this.getNodeParameter('profile', i),
            platform: platforms,
            title: this.getNodeParameter('text', i),
          };
          for (const k of ['timezone', 'description', 'first_comment', 'external_id']) if (add[k]) body[k] = add[k];
          if (when === 'schedule') body.scheduled_date = this.getNodeParameter('scheduledDate', i);
          if (when === 'queue') body.add_to_queue = true;
          let path = '/api/upload_text';
          if (media !== 'none') {
            const urls = list(this.getNodeParameter('mediaUrls', i, ''));
            if (!urls.length) throw new Error('Add at least one media URL');
            if (urls.some((u) => !/^https?:\/\//i.test(u))) throw new Error('Media must be http(s) links');
            if (media === 'photos') { path = '/api/upload_photos'; body.photos = urls; }
            if (media === 'video') { path = '/api/upload'; body.video = urls[0]; }
            if (media === 'document') { path = '/api/upload_document'; body.document = urls[0]; }
          }
          result = await call('POST', path, body, add.idempotencyKey ? { 'Idempotency-Key': add.idempotencyKey } : undefined);
        } else if (resource === 'post' && operation === 'status') {
          // Request ids and job ids look alike: the request id first, then the job id.
          const id = String(this.getNodeParameter('postId', i)).trim();
          try {
            result = await call('GET', '/api/uploadposts/status', undefined, undefined, { request_id: id });
          } catch (e) {
            if (e.status !== 404) throw e;
            result = await call('GET', '/api/uploadposts/status', undefined, undefined, { job_id: id });
          }
        } else if (resource === 'post' && operation === 'scheduled') {
          const p = this.getNodeParameter('scheduledProfile', i, '');
          result = await call('GET', '/api/uploadposts/schedule', undefined, undefined, p ? { profile_username: p } : undefined);
        } else if (resource === 'post' && operation === 'cancel') {
          result = await call('DELETE', `/api/uploadposts/schedule/${enc(this.getNodeParameter('jobId', i))}`);
        } else {
          throw new Error(`Unsupported operation ${resource}.${operation}`);
        }
        out.push({ json: result, pairedItem: { item: i } });
      } catch (e) {
        if (this.continueOnFail()) {
          out.push({ json: { error: e.message, code: e.code }, pairedItem: { item: i } });
          continue;
        }
        throw e;
      }
    }
    return [out];
  }
}

module.exports = { WePost247, PLATFORMS };
