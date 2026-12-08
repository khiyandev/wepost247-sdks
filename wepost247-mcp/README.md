# @wepost247/mcp

Local [Model Context Protocol](https://modelcontextprotocol.io) server for [WePost247](https://wepost247.com):
let Claude, Cursor or any MCP client post, schedule and check social media posts through your WePost247 workspace.

> Easiest: the **hosted** server `https://wepost247.com/mcp` needs nothing installed. Add it as a custom connector in
> Claude or ChatGPT and sign in. Use this package when you want the server on your own computer, for example to post
> local files.

## Claude Code

```sh
claude mcp add wepost247 --env WEPOST247_API_KEY=mp_... -- npx -y @wepost247/mcp
```

## Claude Desktop, Cursor and others

```json
{
  "mcpServers": {
    "wepost247": {
      "command": "npx",
      "args": ["-y", "@wepost247/mcp"],
      "env": { "WEPOST247_API_KEY": "mp_..." }
    }
  }
}
```

## Settings

| Variable | Meaning |
|---|---|
| `WEPOST247_API_KEY` | API key from the dashboard (Settings → API keys). Required. |
| `WEPOST247_BASE_URL` | Optional; default `https://wepost247.com`. |
| `WEPOST247_MEDIA_DIR` | Optional. Local files are refused unless this is set; then only images and videos inside that one folder can be posted, so a prompt cannot make the assistant upload private files. |

The key acts as the workspace owner: use a key of a workspace you are happy for the assistant to post from.
Tools and details: https://wepost247.com/docs/mcp

MIT licence. WePost247 is a service of Khiyan Dev Private Limited.
