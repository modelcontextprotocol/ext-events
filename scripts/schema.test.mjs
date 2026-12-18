import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkTables,
  examples,
  generateSchema,
  jsonValues,
  specPath,
  stripJsonc,
  validateExamples,
  validators,
} from "./schema.mjs";

const markdown = readFileSync(specPath, "utf8");
const types = readFileSync(new URL("../schema/beta/schema.ts", import.meta.url), "utf8");
const schema = generateSchema();
const valid = validators(schema);

test("every JSON example in the specification validates", () => {
  assert.equal(validateExamples(markdown, schema), 21);
});

test("the field, envelope and error tables agree with schema.ts", () => {
  checkTables(markdown, schema, types);
});

test("a broken example fails with its line in the specification", () => {
  const broken = markdown.replace('"hasMore": false,', "");
  assert.throws(() => validateExamples(broken, schema), /events\.mdx:\d+ \(PollEventsResult\).*hasMore/);
});

test("a new example cannot pass unclassified", () => {
  const added = markdown.replace("### Ordering and Delivery Guarantees", '```jsonc\n{ "x": 1 }\n```\n\n### Ordering and Delivery Guarantees');
  assert.throws(() => validateExamples(added, schema), /has 18 JSON examples; scripts\/schema\.mjs lists 17/);
});

test("an example moved under another heading fails", () => {
  const moved = examples.map((e, i) => (i === 3 ? ["#### Lifecycle", e[1]] : e));
  assert.throws(() => validateExamples(markdown, schema, moved), /expected an example under "#### Lifecycle"/);
});

test("table drift fails: a field's optionality, a new envelope, an error code", () => {
  const optional = markdown.replace(/(\| `eventId` +\| string +\| )yes/, "$1no ");
  assert.throws(() => checkTables(optional, schema, types), /eventId is optional in the table/);
  const envelope = markdown.replace("| `gap`  ", "| `gone` ");
  assert.throws(() => checkTables(envelope, schema, types), /envelope gone is not in the schema/);
  const code = markdown.replace("| `Forbidden`             | `-32024` |", "| `Forbidden`             | `-32099` |");
  assert.throws(() => checkTables(code, schema, types), /Forbidden \(-32099\)/);
});

test("JSONC: comments and trailing commas go, URLs and strings stay", () => {
  const text = '{\n  "url": "https://a.example/b", // a comment\n  "s": "x // y",\n  "list": [1, 2,],\n}';
  assert.deepEqual(JSON.parse(stripJsonc(text)), { url: "https://a.example/b", s: "x // y", list: [1, 2] });
  assert.equal(jsonValues('// one\n{"a":1}\n\n// two\n{"b":"}"}').length, 2);
});

test("schema constraints from the prose hold", () => {
  const delivery = valid("WebhookDelivery");
  const secret = `whsec_${Buffer.alloc(24).toString("base64")}`;
  assert.ok(delivery({ mode: "webhook", url: "https://x.example/h", secret }));
  assert.ok(!delivery({ mode: "webhook", url: "http://x.example/h", secret }), "callback must be https");
  assert.ok(!delivery({ mode: "webhook", url: "https://x.example/h", secret: "hunter2" }), "secret must be whsec_");
  assert.ok(!delivery({ mode: "webhook", url: "https://x.example/h", secret: `whsec_${Buffer.alloc(8).toString("base64")}` }), "at least 24 bytes");
  const type = valid("EventType");
  const base = { name: "a", description: "b", inputSchema: { type: "object" }, payloadSchema: {} };
  assert.ok(type({ ...base, delivery: ["push"] }));
  assert.ok(!type({ ...base, delivery: [] }), "delivery is non-empty");
  assert.ok(!type({ ...base, delivery: ["email"] }), "delivery modes are poll, push, webhook");
  const active = valid("EventsActiveNotification");
  const params = { cursor: null, truncated: false, heartbeatMs: 30000 };
  assert.ok(!active({ jsonrpc: "2.0", method: "notifications/events/active", params: { ...params, _meta: {} } }), "push notifications carry the subscription id");
  assert.ok(active({ jsonrpc: "2.0", method: "notifications/events/active", params: { ...params, _meta: { "io.modelcontextprotocol/subscriptionId": 7 } } }));
});
