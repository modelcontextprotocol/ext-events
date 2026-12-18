import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkTables,
  examples,
  generateSchema,
  jsonExamples,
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
  assert.equal(validateExamples(markdown, schema), 23);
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
  assert.throws(() => validateExamples(added, schema), /has 20 JSON examples; scripts\/schema\.mjs lists 19/);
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
  const notice = markdown.replace("| `io.modelcontextprotocol.events.gap`", "| `example.gap`");
  assert.throws(() => checkTables(notice, schema, types), /CloudEventsWebhookBody: envelope example.gap/);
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

test("webhook profiles cannot fall back to the other profile's credentials", () => {
  const delivery = valid("WebhookDelivery");
  const base = { mode: "webhook", url: "https://router.example.com/incidents" };
  const secret = `whsec_${Buffer.alloc(32).toString("base64")}`;
  assert.ok(delivery({ ...base, profile: "cloudevents" }));
  assert.ok(!delivery(base), "omission still requires a signing secret");
  assert.ok(!delivery({ ...base, profile: "cloudevents", secret }));
  assert.ok(!delivery({ ...base, profile: "cloudevents", url: "http://router.example.com" }));
  for (const profile of [null, "unknown"]) {
    assert.ok(!delivery({ ...base, profile, secret }));
    assert.ok(!delivery({ ...base, profile }));
  }
});

test("CloudEvents examples agree on the advertised profile and routing type", () => {
  const messages = jsonExamples(markdown).flatMap(({ text }) => jsonValues(text).map((v) => JSON.parse(v)));
  const settings = messages.find((m) => m.result?.capabilities).result.capabilities.extensions["io.modelcontextprotocol/events"];
  const { name, delivery } = messages.find((m) => m.method === "events/subscribe" && m.params.delivery.profile).params;
  assert.ok(settings.webhookProfiles.includes(delivery.profile));
  const descriptor = messages.flatMap((m) => m.events ?? []).find((e) => e.name === name);
  assert.ok(descriptor.delivery.includes("webhook"));
  const post = messages.find((m) => m.specversion === "1.0");
  assert.equal(post.type, descriptor.cloudEventsType ?? descriptor.name);
});

test("unsubscribe accepts the selected profile but not an unknown one", () => {
  const cancel = valid("UnsubscribeEventsRequestParams");
  const target = { url: "https://router.example.com/incidents", profile: "cloudevents" };
  const _meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
  const request = { name: "incident.created", delivery: target, _meta };
  assert.ok(cancel(request));
  assert.ok(!cancel({ ...request, delivery: { ...target, profile: "unknown" } }));
});

test("CloudEvents notices cannot be mistaken for ordinary occurrences", () => {
  const body = valid("CloudEventsWebhookBody");
  const base = {
    specversion: "1.0", source: "urn:example:incidents", id: "evt_1",
    time: "2026-02-19T16:00:00Z", datacontenttype: "application/json", mcpsubscriptionid: "sub_1",
  };
  const gap = { ...base, type: "io.modelcontextprotocol.events.gap", data: { cursor: "fresh" } };
  const ended = { ...base, type: "io.modelcontextprotocol.events.terminated", data: { error: { code: -32024, message: "Forbidden" } } };
  for (const notice of [gap, ended]) {
    assert.ok(body(notice));
    assert.ok(body({ ...notice, dataschema: null }));
    assert.ok(body({ ...notice, mcpcursor: null }), "JSON null decodes as absent");
    assert.ok(!body({ ...notice, mcpcursor: "fresh" }), "notices have no top-level watermark");
    assert.ok(!body({ ...notice, mcpcursor: "" }), "an empty string is still a cursor");
    assert.ok(valid("WebhookBody")(notice));
    assert.ok(!valid("CloudEventOccurrence")(notice));
    assert.ok(!body({ ...notice, data: {} }));
    assert.ok(!body({ ...notice, mcpsubscriptionid: undefined }));
  }
  assert.ok(!body({ type: "gap", cursor: "fresh" }));
  const event = { ...base, type: "incident.created", data: { incidentId: "INC-1" } };
  assert.ok(body(event));
  assert.ok(body({ ...event, mcpcursor: "" }));
  assert.ok(body({ ...event, mcpcursor: null }));
  assert.ok(!body({ ...event, data_base64: "e30=" }));
  assert.ok(body({ ...event, dataschema: null }));
  assert.ok(!body({ ...event, dataschema: "relative/path" }));
  assert.ok(!body([event]));
});
