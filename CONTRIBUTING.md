# Contributing

## How to Participate

This Working Group welcomes contributions from anyone interested in server-initiated notifications and event-driven patterns in MCP. You can participate by:

- Joining discussions in the [#tasks-events-wg Discord channel](https://discord.com/channels/1358869848138059966/1479499641304387624) (info on joining the Discord server [here](https://modelcontextprotocol.io/community/communication#discord))
- Opening or commenting on [GitHub Discussions](https://github.com/modelcontextprotocol/modelcontextprotocol/discussions) in the main MCP repo
- Sharing experimental findings from your own implementations
- Contributing to proposals and reference implementations

## Communication Channels

| Channel | Purpose | Response Expectation |
| :--- | :--- | :--- |
| [Discord #tasks-events-wg](https://discord.com/channels/1358869848138059966/1479499641304387624) | Quick questions, coordination, async discussion | Best effort |
| [GitHub Discussions](https://github.com/modelcontextprotocol/modelcontextprotocol/discussions) | Meeting notes, long-form technical proposals, experimental findings | Weekly triage |
| This repository | Living reference for proposals, findings, and reference implementations | Updated after meetings |

## Meetings

The WG holds a weekly 30-minute working session for technical discussion and proposal review. Scheduling is posted in the [#tasks-events-wg Discord channel](https://discord.com/channels/1358869848138059966/1479499641304387624).

Meeting norms:

- Agendas published 24 hours in advance
- Notes published within 48 hours

## Decision-Making

As a Working Group, we operate by **consensus** within the scope defined by our [charter](https://modelcontextprotocol.io/community/working-groups/tasks-events). Spec changes require WG consensus followed by Core Maintainer approval through the SEP process. See the charter's Authority & Decision Rights table for specifics.

## Contribution Guidelines

### Proposals and Findings

When adding experimental findings or new proposals:

- Include enough detail for others to reproduce or evaluate
- Note which clients, servers, and transports were tested
- Be explicit about what worked, what didn't, and what remains untested
- Attribute community input with GitHub handles and link to the source where possible

### Schema Validation

Run `npm ci` and then `npm run check:schema` before submitting a change to the specification or the schema. It type-checks `schema/beta/schema.ts`, checks that `schema/beta/schema.json` is current, validates each JSON example in the specification against the definition `scripts/schema.mjs` names for it, and checks the specification's field, envelope and error tables against the types. CI runs the same command on pull requests.

When you add, remove or move a JSON example, update the `examples` list in `scripts/schema.mjs` to say what it is. When you change a wire shape, change `schema.ts` in the same pull request and run `npm run generate:schemas`. The base protocol types are vendored at the commit pinned in `scripts/fetch-spec-types.mjs`; `npm run fetch:spec-types` reproduces them, and a repin is its own reviewed change.

### Filing Issues

Use GitHub Issues for:

- Proposing new approaches or use cases
- Reporting gaps in documentation
- Tracking action items from meetings
