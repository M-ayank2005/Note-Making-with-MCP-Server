import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { Request, Response } from "express";
import cors from "cors";
import { z } from "zod";
import { randomUUID } from "crypto";

const app = express();
app.use(cors());
app.use(express.json());

// ─── In-memory notes store (we'll swap to a DB later) ───────────────────────
interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}
const notes = new Map<string, Note>();

function createMcpServer() {
  const server = new McpServer({
    name: "notes-server",
    version: "1.0.0",
  });

  server.tool(
    "create_note",
    "Create a new note with a title and content",
    {
      title: z.string().describe("The note title"),
      content: z.string().describe("The note body text"),
    },
    async ({ title, content }) => {
      const id = randomUUID();
      const note: Note = { id, title, content, createdAt: new Date().toISOString() };
      notes.set(id, note);

      return {
        content: [{ type: "text", text: `Note created! ID: ${id}\nTitle: ${title}` }],
      };
    }
  );

  server.tool(
    "list_notes",
    "List all existing notes",
    {},
    async () => {
      if (notes.size === 0) {
        return { content: [{ type: "text", text: "No notes yet." }] };
      }
      const list = [...notes.values()]
        .map((n) => `[${n.id}] ${n.title} - ${n.createdAt}`)
        .join("\n");

      return { content: [{ type: "text", text: list }] };
    }
  );

  server.tool(
    "read_note",
    "Read the full content of a specific note by ID",
    { id: z.string().describe("The note ID") },
    async ({ id }) => {
      const note = notes.get(id);
      if (!note) {
        return { content: [{ type: "text", text: `No note found with ID: ${id}` }] };
      }
      return {
        content: [{
          type: "text",
          text: `Title: ${note.title}\nCreated: ${note.createdAt}\n\n${note.content}`,
        }],
      };
    }
  );

  server.tool(
    "delete_note",
    "Delete a note by ID",
    { id: z.string().describe("The note ID to delete") },
    async ({ id }) => {
      const existed = notes.delete(id);
      return {
        content: [{
          type: "text",
          text: existed ? `Note ${id} deleted.` : `Note ${id} not found.`,
        }],
      };
    }
  );

  server.resource(
    "notes-list",
    "notes://list",
    { mimeType: "application/json" },
    async () => ({
      contents: [{
        uri: "notes://list",
        text: JSON.stringify([...notes.values()], null, 2),
      }],
    })
  );

  return server;
}

// ─── HTTP Transport endpoint ─────────────────────────────────────────────────
app.post("/mcp", async (req: Request, res: Response) => {
  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get("/health", (_req, res) => res.json({ status: "ok", notes: notes.size }));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`MCP Notes Server running on http://localhost:${PORT}`);
  console.log(`MCP endpoint: http://localhost:${PORT}/mcp`);
});