'use strict';
// n8n credential: a WePost247 API key (mp_...) and the base URL.
class WePost247Api {
  constructor() {
    this.name = 'wePost247Api';
    this.displayName = 'WePost247 API';
    this.documentationUrl = 'https://wepost247.com/docs/authentication';
    this.icon = 'file:wepost247.svg';
    this.properties = [
      {
        displayName: 'API Key',
        name: 'apiKey',
        type: 'string',
        typeOptions: { password: true },
        default: '',
        required: true,
        description: 'An API key (mp_…) from the WePost247 dashboard: Settings → API keys',
      },
      {
        displayName: 'Base URL',
        name: 'baseUrl',
        type: 'string',
        default: 'https://wepost247.com',
        description: 'Change only for testing',
      },
    ];
    this.authenticate = {
      type: 'generic',
      properties: {
        headers: { Authorization: '=Apikey {{$credentials.apiKey}}' },
      },
    };
    this.test = {
      request: {
        baseURL: '={{$credentials.baseUrl}}',
        url: '/api/uploadposts/me',
      },
    };
  }
}

module.exports = { WePost247Api };
