# Notes Assistant Client

This client is a Next.js chat app that talks to the local MCP notes server.

## What it does

- Renders a chat UI in [app/page.tsx](app/page.tsx)
- Handles chat requests in [app/api/chat/route.ts](app/api/chat/route.ts)
- Uses MCP tool calls for:
	- `create_note`
	- `list_notes`
	- `read_note`
	- `delete_note`

## Prerequisites

- Node.js 20+
- MCP server running on `http://localhost:3001/mcp`
- Ollama running locally (default `http://localhost:11434`)

## Ollama setup

```powershell
ollama serve
ollama pull mistral
```

Optional environment variables for the client:

```powershell
$env:OLLAMA_BASE_URL="http://localhost:11434"
$env:OLLAMA_MODEL="mistral"
```

## Run locally

From [server](../server):

```powershell
npm install
npm run dev
```

From [client](.):

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

## API quick test

Create a note via the Next.js chat route:

```powershell
$create = '{"messages":[{"role":"user","content":"Create a note called Demo Note with hello from test"}]}'
curl.exe -s -X POST "http://localhost:3000/api/chat" -H "Content-Type: application/json" --data-raw $create
```

List notes:

```powershell
$list = '{"messages":[{"role":"user","content":"List all my notes"}]}'
curl.exe -s -X POST "http://localhost:3000/api/chat" -H "Content-Type: application/json" --data-raw $list
```
