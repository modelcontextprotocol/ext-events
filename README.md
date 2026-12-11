# Tasks and Events Working Group

> ⚠️ **Experimental** — This repository is an incubation space for the Tasks and Events Working Group. Contents are exploratory and do not represent official MCP specifications or recommendations.

## Mission

The Tasks and Events Working Group exists to define how MCP servers proactively notify clients of state changes. Today, clients learn about server-side updates by polling or holding an SSE connection open. This WG will specify a standardized callback mechanism — webhooks or similar — that lets servers push notifications when new data is available, with defined ordering guarantees that hold across all transports.

See the full [Working Group Charter](https://modelcontextprotocol.io/community/working-groups/tasks-events) for scope, authority, and operations.

## Scope

### In Scope

- **Specification work:** SEPs defining the trigger/callback mechanism, subscription lifecycle, delivery semantics, and event ordering guarantees
- **Reference implementations:** SDK components demonstrating server-initiated notifications and client-side callback handling
- **Cross-cutting concerns:** Coordination with the Transports WG on transport-specific delivery behavior, and with the Agents WG where task completion notifications intersect with event triggers
- **Documentation:** Specification sections covering event-driven patterns and migration guidance from polling-based approaches

### Out of Scope

- Changes to the transport wire format or session model (owned by the Transports WG)
- General-purpose pub/sub infrastructure beyond what the MCP protocol requires
- Modifications to existing notification primitives (`notifications/resources/updated`, `notifications/tools/list_changed`, etc.) that do not relate to proactive server-initiated delivery

## Related Groups

| Group | Overlap |
| :--- | :--- |
| Transports WG | Delivery and ordering guarantees depend on transport capabilities; callback semantics must be coherent across stdio, Streamable HTTP, and future transports |
| Agents WG | [SEP-1686 (Tasks)](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/1686) identifies webhook-style task completion notifications as a future consideration; this WG owns that mechanism |

## Leadership

| Role | Name | Organization | GitHub |
| :--- | :--- | :--- | :--- |
| Lead | Clare Liguori | Amazon Web Services | [@clareliguori](https://github.com/clareliguori) |
| Lead | Peter Alexander | - | [@poita](https://github.com/poita) |
| Lead | Luca Chang | Amazon Web Services | [@LucaButBoring](https://github.com/LucaButBoring) |
| Lead | Caitie McCaffrey | Microsoft | [@CaitieM20](https://github.com/CaitieM20) |

## Repository Contents

| Extension | Stage | Specification | SEP |
| :--- | :--- | :--- | :--- |
| Events (`io.modelcontextprotocol/events`) | Beta | [`specification/beta/events/`](specification/beta/events/events.mdx) | [SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md) |

## Machine-readable schema

[`schema/beta/schema.ts`](schema/beta/schema.ts) exports the wire types of the Beta Events specification. [`schema/beta/schema.json`](schema/beta/schema.json) is generated from it with the base protocol's `typescript-json-schema` generator and integer-number convention. It uses JSON Schema 2020-12 and the identifier `https://modelcontextprotocol.io/ext-events/beta/schema.json`. A Beta revision may make breaking changes under the same identifier; pin to a commit of this repository if you need fixed content.

The JSON file is a container of named `$defs`, like the core MCP schema. Validate a specific definition (for example `#/$defs/PollEventsResult` or `#/$defs/WebhookBody`), not the container. It includes the base definitions it refers to, so validation runs offline.

The [specification](specification/beta/events/events.mdx) remains normative. CI validates every JSON example in it against a named definition, and checks the event occurrence table, the webhook envelope table and the error code table against the types. This is structural validation only: cursor semantics, signatures, ordering and the other prose requirements still need conformance tests.

This repository will hold proposals, reference implementations, and experimental findings as the WG's work progresses. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to participate.
