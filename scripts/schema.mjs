import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fromMarkdown } from "mdast-util-from-markdown";
import * as TJS from "typescript-json-schema";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = new URL("../", import.meta.url);
export const schemaPath = new URL("schema/beta/schema.json", root);
const typesPath = new URL("schema/beta/schema.ts", root);
export const specPath = new URL("specification/beta/events/events.mdx", root);
const specName = "specification/beta/events/events.mdx";
export const schemaId =
  "https://modelcontextprotocol.io/ext-events/beta/schema.json";
const EXTENSION = "io.modelcontextprotocol/events";

// Base definitions the specification's examples and envelopes refer to.
const baseSymbols = ["JSONRPCErrorResponse", "SubscriptionsListenRequest"];

/**
 * The specification's JSON examples, in order. Each entry names the heading
 * the block sits under and what every JSON value in it must validate as:
 * a `$defs` name, or `[name, path]` to validate only the value at `path`
 * (for an example that shows a fragment of a larger message).
 * Adding, removing or moving an example fails the check until this list
 * says what it is.
 */
export const examples = [
  ["### Capability Negotiation", [["EventsCapability", ["result", "capabilities", "extensions", EXTENSION]]]],
  ["### Capability Negotiation", [["EventsCapability", ["params", "_meta", "io.modelcontextprotocol/clientCapabilities", "extensions", EXTENSION]]]],
  ["#### Request: `events/list`", ["ListEventsRequestParams"]],
  ["#### Response", ["ListEventsResult"]],
  ["#### Request: `events/poll`", ["PollEventsRequestParams"]],
  ["#### Response", ["PollEventsResult"]],
  ["#### Request: `events/stream`", ["StreamEventsRequest"]],
  ["#### Event delivery", ["EventsActiveNotification", "EventNotification", "EventsErrorNotification", "StreamEventsResultResponse"]],
  ["#### Subscribing: `events/subscribe`", ["SubscribeEventsRequest"]],
  ["#### Subscribing: `events/subscribe`", ["SubscribeEventsResult"]],
  ["#### Webhook event delivery", ["DefaultWebhookBody"]],
  ["#### Webhook delivery status", ["SubscribeEventsResult"]],
  ["#### Webhook delivery status", ["SubscribeEventsResult"]],
  ["#### Webhook delivery status", ["SubscribeEventsResult"]],
  ["#### CloudEvents webhook profile", ["SubscribeEventsRequest"]],
  ["##### Event representation", ["CloudEventOccurrence"]],
  ["#### Unsubscribing: `events/unsubscribe`", ["UnsubscribeEventsRequest"]],
  ["### Subscription Termination", ["EventsTerminatedNotification", "DefaultWebhookBody"]],
  ["#### Custom headers from subscription arguments", [["EventType", null, { wrap: true }]]],
];

// Placeholders the specification writes in place of real values.
const placeholders = new Map([
  ["whsec_<base64-of-24-to-64-random-bytes>", `whsec_${Buffer.alloc(32, 1).toString("base64")}`],
]);

// The per-request `_meta` every request carries, which the examples leave out.
const requestMeta = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": { extensions: { [EXTENSION]: {} } },
};

/** JSONC to JSON: drop comments and trailing commas outside strings. */
export function stripJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else if (c === ",") {
      const rest = text.slice(i + 1).match(/^\s*(\/\/[^\n]*\s*)*/)[0];
      if (!/^[}\]]/.test(text.slice(i + 1 + rest.length))) out += c;
    } else {
      out += c;
    }
  }
  return out;
}

/** Every top-level JSON value in a block (some blocks show several messages). */
export function jsonValues(text) {
  const source = stripJsonc(text);
  const values = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      while (++i < source.length && source[i] !== '"') if (source[i] === "\\") i++;
    } else if (c === "{" || c === "[") {
      if (depth++ === 0) start = i;
    } else if (c === "}" || c === "]") {
      if (--depth === 0) values.push(source.slice(start, i + 1));
    }
  }
  return values;
}

export function codeBlocks(markdown) {
  const blocks = [];
  let heading = "";
  for (const node of fromMarkdown(markdown).children) {
    if (node.type === "heading") {
      heading = `${"#".repeat(node.depth)} ${markdown.slice(node.children[0].position.start.offset, node.position.end.offset)}`;
    }
    if (node.type === "code") blocks.push({ ...node, heading });
  }
  return blocks;
}

/** The JSON examples: `jsonc` blocks and the bodies of webhook POST examples. */
export function jsonExamples(markdown) {
  return codeBlocks(markdown).flatMap((block) => {
    if (block.lang === "jsonc") return [{ block, text: block.value }];
    if (!block.lang && /^POST https:/.test(block.value)) {
      return [{ block, text: block.value.slice(block.value.indexOf("\n\n") + 2) }];
    }
    return [];
  });
}

export function generateSchema() {
  const program = TJS.getProgramFromFiles([fileURLToPath(typesPath)], {
    strictNullChecks: true,
    skipLibCheck: true,
  });
  // Use the base protocol's generator and integer-number convention.
  const generator = TJS.buildGenerator(program, {
    required: true,
    defaultNumberType: "integer",
    skipLibCheck: true,
    validationKeywords: ["not"],
  });
  if (!generator) throw new Error("Cannot type-check the schema");
  const own = generator
    .getUserSymbols()
    .filter((name) => generator.getSymbols(name).some((s) => s.fullyQualifiedName.includes("schema\".")));
  const generated = generator.getSchemaForSymbols([...own, ...baseSymbols]);
  const modern = modernSchema(generated);
  delete modern.$schema;
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: schemaId,
    title: "MCP Events Extension (Beta)",
    description:
      "Wire types for io.modelcontextprotocol/events, based on MCP 2026-07-28. Validate a named $defs entry, not the schema container itself.",
    ...modern,
  };
}

// The generator puts definitions at the root. Rewrite reference values only:
// global text replacement also corrupts properties called "definitions" and
// string constants containing "#/definitions/".
export function modernSchema(generated) {
  function references(value) {
    if (Array.isArray(value)) return value.map(references);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"].includes(key)
          ? Object.fromEntries(Object.entries(child).map(([name, schema]) => [name, references(schema)]))
          : ["const", "enum", "default", "examples"].includes(key)
            ? child
            : key === "$ref" && typeof child === "string"
              ? child.replace(/^#\/definitions\//, "#/$defs/")
              : references(child),
      ]),
    );
  }
  const { definitions, ...rest } = generated;
  return { ...references(rest), $defs: references(definitions) };
}

export function validators(schema) {
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema(schema);
  return (name) => {
    const validate = ajv.getSchema(`${schema.$id}#/$defs/${name}`);
    if (!validate) throw new Error(`Missing schema definition: ${name}`);
    return validate;
  };
}

function prepare(message, name) {
  const value = JSON.parse(JSON.stringify(message), (_, v) => (placeholders.has(v) ? placeholders.get(v) : v));
  if (name.endsWith("RequestParams")) value._meta ??= requestMeta;
  if (name.endsWith("Request") && value.params) value.params._meta ??= requestMeta;
  return value;
}

export function validateExamples(markdown, schema, expected = examples) {
  const getValidator = validators(schema);
  const found = jsonExamples(markdown);
  if (found.length !== expected.length) {
    throw new Error(
      `${specName} has ${found.length} JSON examples; scripts/schema.mjs lists ${expected.length}. Update \`examples\` to say what each one is.`,
    );
  }
  let count = 0;
  found.forEach(({ block, text }, i) => {
    const [heading, kinds] = expected[i];
    const location = `${specName}:${block.position.start.line}`;
    if (block.heading !== heading) {
      throw new Error(`${location}: expected an example under "${heading}", found one under "${block.heading}"`);
    }
    const values = jsonValues(text);
    if (values.length !== kinds.length) {
      throw new Error(`${location}: expected ${kinds.length} JSON value(s), found ${values.length}`);
    }
    values.forEach((raw, k) => {
      const [name, path, opts] = Array.isArray(kinds[k]) ? kinds[k] : [kinds[k]];
      let message;
      try {
        message = JSON.parse(opts?.wrap ? `{${stripJsonc(text)}}` : raw);
      } catch (error) {
        throw new Error(`${location}: ${error.message}`);
      }
      if (opts?.wrap) {
        // A descriptor fragment: check the field it shows against EventType.
        const validate = getValidator(name);
        const sample = { name: "x", description: "x", delivery: ["poll"], payloadSchema: {}, ...message };
        if (!validate(sample)) throw new Error(`${location} (${name}): ${JSON.stringify(validate.errors)}`);
        count++;
        return;
      }
      const target = path ? path.reduce((v, key) => v?.[key], message) : message;
      if (target === undefined) throw new Error(`${location}: nothing at ${path.join(".")}`);
      const validate = getValidator(name);
      if (!validate(prepare(target, name))) {
        throw new Error(`${location} (${name}): ${JSON.stringify(validate.errors)}`);
      }
      count++;
    });
  });
  return count;
}

/** Rows of the Markdown table whose header row starts with `first`. */
export function table(markdown, first) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`| ${first} `));
  if (start < 0) throw new Error(`${specName}: no table starting with "${first}"`);
  const rows = [];
  for (let i = start + 2; i < lines.length && lines[i].startsWith("|"); i++) {
    rows.push(lines[i].slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()));
  }
  return rows;
}

const unquote = (cell) => cell.replace(/^`|`$/g, "");

/** The field tables and the error code table agree with the schema. */
export function checkTables(markdown, schema, types) {
  const problems = [];

  const occurrence = schema.$defs.EventOccurrence;
  const fields = table(markdown, "Field").map(([field, , required]) => [unquote(field), required === "yes"]);
  const documented = new Map(fields);
  for (const [field, required] of documented) {
    if (!occurrence.properties[field]) problems.push(`EventOccurrence: table field ${field} is not in the schema`);
    else if (required !== (occurrence.required ?? []).includes(field)) {
      problems.push(`EventOccurrence: ${field} is ${required ? "required" : "optional"} in the table but not in the schema`);
    }
  }
  for (const field of Object.keys(occurrence.properties)) {
    if (!documented.has(field)) problems.push(`EventOccurrence: schema field ${field} is not in the table`);
  }

  for (const [body, header] of [["DefaultWebhookBody", "`type`"], ["CloudEventsWebhookBody", "CloudEvents `type`"]]) {
    const envelopes = new Set(table(markdown, header).map(([type]) => unquote(type)));
    const schemaEnvelopes = new Set(
      schema.$defs[body].anyOf
        .map((ref) => schema.$defs[ref.$ref.split("/").pop()].properties.type?.const)
        .filter(Boolean),
    );
    for (const t of envelopes) if (!schemaEnvelopes.has(t)) problems.push(`${body}: envelope ${t} is not in the schema`);
    for (const t of schemaEnvelopes) if (!envelopes.has(t)) problems.push(`${body}: schema envelope ${t} is not in the table`);
  }

  const constants = new Map(
    [...types.matchAll(/export const ([A-Z_]+) = (-\d+);/g)].map(([, name, code]) => [name, Number(code)]),
  );
  const constantName = (name) => name.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase();
  for (const [name, code] of table(markdown, "Name").map(([n, c]) => [unquote(n), Number(unquote(c))])) {
    if (code === -32602) continue; // InvalidParams is JSON-RPC's own code
    const constant = constantName(name);
    if (constants.get(constant) !== code) problems.push(`Errors: ${name} (${code}) has no matching ${constant} constant`);
    constants.delete(constant);
  }
  for (const [constant] of constants) problems.push(`Errors: ${constant} is not in the error table`);

  if (problems.length) throw new Error(`${specName} and schema.ts disagree:\n  ${problems.join("\n  ")}`);
}

function main() {
  const markdown = readFileSync(specPath, "utf8");
  const types = readFileSync(typesPath, "utf8");
  const schema = generateSchema();
  const content = JSON.stringify(schema, null, 2) + "\n";
  const count = validateExamples(markdown, schema);
  checkTables(markdown, schema, types);
  if (process.argv.includes("--write")) {
    writeFileSync(schemaPath, content);
    console.log("Generated schema/beta/schema.json");
  } else if (readFileSync(schemaPath, "utf8").replaceAll("\r\n", "\n") !== content) {
    // A Windows checkout with core.autocrlf has CRLF line endings.
    throw new Error("schema.json is out of date. Run npm run generate:schemas");
  }
  console.log(`Checked ${count} JSON examples and the field, envelope and error tables`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
