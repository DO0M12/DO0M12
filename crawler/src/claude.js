// Sends one source (web page text, PDF, image) to Claude and returns a
// structured report. Bundled by esbuild into extension/lib/claude.js.
import Anthropic from "@anthropic-ai/sdk";

const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title", "source_type", "one_line", "executive_summary", "key_points",
    "key_facts", "sections", "notable_quotes", "entities", "focus_answer",
    "open_questions",
  ],
  properties: {
    title: { type: "string", description: "Short, specific document title, e.g. 'Qualcomm 10-Q, Q4 FY2026'" },
    source_type: { type: "string", description: "e.g. news article, SEC filing, research paper, product page" },
    one_line: { type: "string", description: "One-sentence TL;DR" },
    executive_summary: { type: "string", description: "2-4 short paragraphs separated by blank lines" },
    key_points: { type: "array", items: { type: "string" } },
    key_facts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "value", "where"],
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          where: { type: "string", description: "Page number or section where it appears" },
        },
      },
    },
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "summary"],
        properties: { heading: { type: "string" }, summary: { type: "string" } },
      },
    },
    notable_quotes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "where"],
        properties: { quote: { type: "string" }, where: { type: "string" } },
      },
    },
    entities: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "type", "note"],
        properties: { name: { type: "string" }, type: { type: "string" }, note: { type: "string" } },
      },
    },
    focus_answer: { type: "string", description: "Answer to the reader's question, or empty string if none was asked" },
    open_questions: { type: "array", items: { type: "string" } },
  },
};

const INSTRUCTIONS = `You are "Crawler". Read the attached source in full and produce a research report about it.

- Be concrete: prefer exact numbers, dates, names and amounts over generalities.
- key_facts: the 5-20 most important figures or facts. In "where", give the page number for PDFs ("p. 4") or the section heading for web pages.
- sections: follow the source's own structure; one entry per major part.
- notable_quotes: verbatim sentences only, copied exactly. Leave the list empty if nothing stands out.
- entities: the people, companies, products and places that matter.
- open_questions: what a careful reader would want to check next.
- Only report what the source says. If something is unclear or missing, say so rather than guessing.`;

export async function analyze({ apiKey, model, effort, source, focus, onProgress }) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  const content = [];
  if (source.kind === "pdf") {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: source.base64 },
      title: source.title || undefined,
    });
  } else if (source.kind === "image") {
    content.push({
      type: "image",
      source: { type: "base64", media_type: source.mediaType, data: source.base64 },
    });
  } else {
    content.push({
      type: "document",
      source: { type: "text", media_type: "text/plain", data: source.text },
      title: source.title || undefined,
    });
  }

  let prompt = INSTRUCTIONS;
  if (source.url) prompt += `\n\nSource URL: ${source.url}`;
  if (source.title) prompt += `\nSource title: ${source.title}`;
  prompt += focus
    ? `\n\nThe reader's question (answer it in focus_answer, citing pages/sections): ${focus}`
    : `\n\nNo specific question was asked; set focus_answer to "".`;
  content.push({ type: "text", text: prompt });

  const stream = client.beta.messages.stream({
    model,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort, format: { type: "json_schema", schema: REPORT_SCHEMA } },
    messages: [{ role: "user", content }],
  });

  let chars = 0;
  stream.on("text", (delta) => {
    chars += delta.length;
    onProgress?.(chars);
  });

  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") {
    throw new Error("Claude declined to process this source.");
  }
  if (message.stop_reason === "max_tokens") {
    throw new Error("The report was cut off (output limit reached). Try a narrower question or a shorter document.");
  }
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { report: JSON.parse(text), model: message.model, usage: message.usage };
}
