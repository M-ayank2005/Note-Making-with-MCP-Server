import { NextRequest, NextResponse } from "next/server";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type McpTool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
};

type ToolCallPlan = {
  toolName: "create_note" | "list_notes" | "read_note" | "delete_note";
  args: Record<string, string>;
  summary: string;
};

const MCP_SERVER = process.env.MCP_SERVER_URL ?? "http://localhost:3001/mcp";
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "mistral";

type OllamaPlan = {
  action: ToolCallPlan["toolName"] | "none";
  args?: Record<string, string>;
  summary?: string;
  assistantMessage?: string;
};

function extractTextContent(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const texts = content
    .map((item) => {
      if (item && typeof item === "object" && "text" in item && typeof item.text === "string") {
        return item.text;
      }
      return "";
    })
    .filter(Boolean);
  return texts.join("\n");
}

async function mcpRequest(body: Record<string, unknown>) {
  const response = await fetch(MCP_SERVER, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`MCP HTTP ${response.status}: ${raw}`);
  }

  // MCP streamable HTTP can return SSE for regular requests.
  const dataLine = raw
    .split("\n")
    .find((line) => line.startsWith("data:"));

  const payload = dataLine ? dataLine.slice(5).trim() : raw;
  const parsed = JSON.parse(payload) as { result?: unknown; error?: { message?: string } };

  if (parsed.error) {
    throw new Error(parsed.error.message ?? "Unknown MCP error");
  }

  return parsed.result;
}

async function initializeMcp() {
  await mcpRequest({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "notes-assistant-client", version: "1.0.0" },
    },
  });
}

async function listTools(): Promise<McpTool[]> {
  const result = (await mcpRequest({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {},
  })) as { tools?: McpTool[] };

  return result.tools ?? [];
}

async function callTool(toolName: string, args: Record<string, string>): Promise<string> {
  const result = (await mcpRequest({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: toolName,
      arguments: args,
    },
  })) as { content?: unknown };

  return extractTextContent(result.content);
}

function parseListedNotes(listText: string): Array<{ id: string; title: string }> {
  return listText
    .split("\n")
    .map((line) => line.trim())
    .map((line) => {
      const m = line.match(/^\[([^\]]+)\]\s+(.+?)\s+[-\u2014]/);
      if (!m) return null;
      return { id: m[1], title: m[2] };
    })
    .filter((x): x is { id: string; title: string } => Boolean(x));
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

async function getOllamaPlan(userText: string, tools: McpTool[]): Promise<OllamaPlan | null> {
  const toolDescriptions = tools
    .map((tool) => `- ${tool.name}: ${tool.description ?? "No description"}`)
    .join("\n");

  const systemPrompt = [
    "You are a notes assistant that must decide whether to call one MCP tool.",
    "Available actions: create_note, list_notes, read_note, delete_note, none.",
    "Return strict JSON only with keys:",
    "action: one of create_note|list_notes|read_note|delete_note|none",
    "args: object with string values",
    "summary: one sentence about the plan",
    "assistantMessage: natural language response to the user",
    "If user asks to create a note, provide title and content in args.",
    "If user asks to read/delete by title and no ID is available, put title in args.id.",
    "If unsure, set action to none.",
    "Available tools:",
    toolDescriptions,
    `User message: ${userText}`,
  ].join("\n");

  const response = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt: systemPrompt,
      stream: false,
      format: "json",
      options: {
        temperature: 0.1,
      },
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Ollama HTTP ${response.status}`);
  }

  const payload = (await response.json()) as { response?: string };
  if (!payload.response) return null;

  const parsed = JSON.parse(payload.response) as OllamaPlan;
  if (!parsed || !parsed.action) return null;
  return parsed;
}

function inferPlan(userText: string): ToolCallPlan | null {
  const text = userText.trim();

  if (/(list|show|what).*(notes?)/i.test(text)) {
    return { toolName: "list_notes", args: {}, summary: "Listing your notes." };
  }

  if (/(create|add|make).*(note)/i.test(text)) {
    const titleMatch =
      text.match(/(?:called|titled)\s+["']?([^"'\n]+)["']?/i) ??
      text.match(/note\s+(?:about|for)\s+["']?([^"'\n]+)["']?/i);

    const contentMatch = text.match(/(?:with|content\s*[:\-])\s+(.+)/i);

    const title = titleMatch?.[1]?.trim() || "Untitled";
    const content = contentMatch?.[1]?.trim() || text;

    return {
      toolName: "create_note",
      args: { title, content },
      summary: `Creating note '${title}'.`,
    };
  }

  if (/(delete|remove).*(note)/i.test(text)) {
    const idMatch = text.match(/[0-9a-f]{8,}/i);
    const targetMatch = text.match(/(?:called|titled|named)\s+["']?([^"'\n]+)["']?/i);

    if (idMatch) {
      return {
        toolName: "delete_note",
        args: { id: idMatch[0] },
        summary: `Deleting note ${idMatch[0]}.`,
      };
    }

    return {
      toolName: "delete_note",
      args: { id: targetMatch?.[1]?.trim() || "" },
      summary: "Finding and deleting the matching note.",
    };
  }

  if (/(read|open|show).*(note)/i.test(text)) {
    const idMatch = text.match(/[0-9a-f]{8,}/i);
    const targetMatch = text.match(/(?:called|titled|named)\s+["']?([^"'\n]+)["']?/i);

    if (idMatch) {
      return {
        toolName: "read_note",
        args: { id: idMatch[0] },
        summary: `Reading note ${idMatch[0]}.`,
      };
    }

    return {
      toolName: "read_note",
      args: { id: targetMatch?.[1]?.trim() || "" },
      summary: "Finding and reading the matching note.",
    };
  }

  return null;
}

async function resolveByTitleIfNeeded(plan: ToolCallPlan) {
  if (!(plan.toolName === "read_note" || plan.toolName === "delete_note")) return plan;
  const rawId = plan.args.id;
  const looksLikeId = /^[0-9a-f]{8,}$/i.test(rawId);
  if (looksLikeId) return plan;

  const listText = await callTool("list_notes", {});
  const notes = parseListedNotes(listText);
  const wanted = normalize(rawId);

  const best = notes.find((n) => normalize(n.title).includes(wanted));
  if (!best) return plan;

  return {
    ...plan,
    args: { id: best.id },
    summary: `${plan.summary} Matched title '${rawId}' to ID ${best.id}.`,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { messages?: ChatMessage[] };
    const messages = body.messages ?? [];
    const last = messages[messages.length - 1];

    if (!last || last.role !== "user") {
      return NextResponse.json({ error: "Missing user message" }, { status: 400 });
    }

    await initializeMcp();
    const tools = await listTools();

    const toolLog: string[] = [`Discovered ${tools.length} tool(s) from MCP server.`];
    let ollamaPlan: OllamaPlan | null = null;
    try {
      ollamaPlan = await getOllamaPlan(last.content, tools);
      if (ollamaPlan) {
        toolLog.push(`Ollama model '${OLLAMA_MODEL}' generated plan.`);
      }
    } catch {
      toolLog.push("Ollama unavailable. Falling back to built-in planner.");
    }

    const planFromOllama =
      ollamaPlan && ollamaPlan.action !== "none"
        ? {
            toolName: ollamaPlan.action,
            args: ollamaPlan.args ?? {},
            summary: ollamaPlan.summary ?? "Running requested note action.",
          }
        : null;

    const plan = planFromOllama ?? inferPlan(last.content);

    if (!plan) {
      return NextResponse.json({
        response:
          ollamaPlan?.assistantMessage ??
          "I can manage notes with these actions: create, list, read, and delete. Try: 'Create a note called Standup with blockers and next steps'.",
        toolLog,
      });
    }

    const resolvedPlan = await resolveByTitleIfNeeded(plan);
    toolLog.push(`Plan: ${resolvedPlan.summary}`);

    const result = await callTool(resolvedPlan.toolName, resolvedPlan.args);
    toolLog.push(`Tool call: ${resolvedPlan.toolName}`);

    return NextResponse.json({
      response:
        ollamaPlan?.assistantMessage && ollamaPlan.assistantMessage.trim().length > 0
          ? `${ollamaPlan.assistantMessage}\n\n${result || "Done."}`
          : result || "Done.",
      toolLog,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
