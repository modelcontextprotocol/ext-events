# SEP-XXXX: Resource Events

- **Status**: Draft
- **Type**: Extensions Track
- **Extension Identifier**: `io.modelcontextprotocol/resource-events`
- **Created**: 2026-10-31
- **Author(s)**: Larry Maccherone (@lmaccherone)
- **Sponsor**: None (seeking sponsor)
- **PR**: TBD

## Abstract

This extension lets an MCP client keep copies of resources current. A server records each change to its resources at a moment on a timeline, a string that sorts after every moment before it, such as `"108"`. For each change, it sends `mcp.resource.collection.updated`, an event of SEP-3415's Events extension, to each subscription covering a resource the change touched. The event names the collection the subscription watches, each resource in it that changed, with its new revision, and the moment of the event before it on that subscription. It carries none of their contents.

A client keeps a collection with one method, `resources/collection/sync`. Its initial sync reads every resource in the collection, and, given a `delivery`, subscribes in the same step. A client that has accounted for the event before, and already holds each revision this one names, such as the client that made the change, makes no call, and is caught up to the event's moment. Any other syncs again, naming the moment it is caught up to, and gets every change to the collection after it, each as contents or a patch.

Writes use the Filesystems working group's strawman methods, and a resource's revision is the moment it last changed.

An event carries no state, so a lost, repeated or late one does no harm: the next event shows that one went unaccounted for, and the next sync brings whatever it missed. A working prototype builds all of it, as § *Reference Implementation* describes.

A client hears of a change by webhook or by SEP-3415's push delivery over a stream, and syncs when it does. A client that takes no events polls the sync instead, with no subscription at all (§ *Webhooks, push and polling*). The prototype builds webhooks and polling.

We bring this proposal to the Tasks and Events working group for discussion, and are looking for a sponsor.

## References

- **SEP-3415, Events,** [the extension's specification](https://github.com/modelcontextprotocol/ext-events/blob/c77b843/specification/beta/events/events.mdx), at Beta, at commit `c77b843`, from [SEP-3415](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/3415-events-extension.md), Final on 2026-11-19. This extension takes its subscriptions and delivery as they stand, makes a subscription through a method of its own as well as through `events/subscribe` (D28), and sends an event of its own, `mcp.resource.collection.updated` rather than the `mcp.resource.updated` its Open Question 2 sketches.
- **The Filesystems strawman,** [the draft](https://github.com/modelcontextprotocol/experimental-ext-filesystems/blob/386ba00/docs/proposals/resource-operations.md), the Filesystems working group's draft of resource operations, merged from [experimental-ext-filesystems#2](https://github.com/modelcontextprotocol/experimental-ext-filesystems/pull/2) on 2026-11-11 and amended by [experimental-ext-filesystems#6](https://github.com/modelcontextprotocol/experimental-ext-filesystems/pull/6) on 2026-12-05, at commit `386ba00`, which the rest of this proposal calls "the strawman". It adds `resources/stat`, `resources/write` and `resources/delete`. Each resource has a `revision`, a write to an existing resource names the one it expects as `ifMatch`, and a write's result holds a change-set entry for each resource it changed, such as `{uri, effect: "updated", previousRevision, revision}`. This extension takes its `revision` and its change-set entry, and the prototype builds its methods.
- **The Filesystems problem statements,** [experimental-ext-filesystems](https://github.com/modelcontextprotocol/experimental-ext-filesystems/blob/main/docs/problem-statements.md), that working group's framing of its work. Problem Statement 6 asks a proposal to "Decide whether a client can subscribe to a directory", and asks "Does a client need ordering between its write response and the resulting notification?" A collection answers the first (R24), and revisions the second, since a client orders messages by revision rather than arrival (R15). This extension offers both for that group to weigh.
- **MCP 2026-07-28,** [the specification](https://modelcontextprotocol.io/specification/2026-07-28), the revision this extension builds on, for `resources/read`, pagination and `CacheableResult`.
- **SEP-2640, Skills over MCP,** [the extension](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2640-skills-extension.md), Final, which serves a skill's files as resources, such as `skill://pdf-processing/scripts/extract.py`. A client that loaded a skill can watch its files with this extension, as § *Use cases* shows.

## Motivation

**MCP clients want an *efficient* way to keep local copies of resources up to date in near *real time*.** A webhook delivers each change without the client holding a connection open.

Keeping a copy current needs only the newest value, though, not every event on the way to it, so it calls for a different contract than a stream of events, as § *SEP-3415's open question 2* argues. It differs from keeping task state in sync too, as § *Why is this different from task state sync?* says.

A client watching resources today has these problems:

1. **It must hold a stream open or poll.**
   - **Streaming.** Since [SEP-2575](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2575), `notifications/resources/updated` arrives only on a `subscriptions/listen` stream, which load-balanced, edge and serverless infrastructure handles poorly.
   - **Polling.** The polling interval is an uncomfortable trade between ***efficiency*** and ***near real time***.
2. **It can't tell whether it already holds the latest value.** The notification names only the URI, so each one costs a read, even for the client that made the change.
3. **Catching up after a disconnect is inefficient.** Since 2026-07-28 a broken stream can't resume, so a client back from a disconnect must read every resource it watches again.
4. **It can't subscribe to a collection.** `subscriptions/listen` takes resource URIs and no templates, so a client subscribes to every uri individually, and hears of a new one, if at all, only through `notifications/resources/list_changed`, which itself names no resource.
5. **It can't read a collection.** `resources/list` and `resources/templates/list` return no contents, so a client reads each resource with its own `resources/read`. An initial sync brings every resource a uriTemplate covers in one call, with contents, paged as `resources/list` is (R26).

### SEP-3415's open question 2

SEP-3415's Open Question 2 sketches a minimal resource subscription over Events, with "a reserved `mcp.resource.updated` event type whose arguments are `{uri}`", re-expressing core's `notifications/resources/updated`, which names one changed resource. This extension leaves that event to Open Question 2, and sends its own, `mcp.resource.collection.updated`, naming a collection and every resource in it that one change touched (D19).

**However, a resource is state, and a watcher cares only about the latest version, not every change.** A receiver that was down while a ticket was edited, reopened and closed needs only the closed ticket. On SEP-3415's thread on 2026-10-16, Peter Alexander (@pja-ant) [wrote](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3415#issuecomment-6215654779) that watching state and consuming messages "will need different handling and different APIs". The two "should likely share a bunch of the same machinery", he went on, but whether they should share an API "requires some thought and discussion". Here the shared machinery is the event and its delivery, which carry only which resources changed and at which moment, and the different API is the sync, which brings the newest values. SEP-3415 itself points this way: servers "SHOULD keep event payloads minimal", agents that need stronger guarantees should "use tools to read authoritative state", and servers "MAY implement resource watching through events".

### Why is this different from task state sync?

**Task state is closer to a resource than to a stream of messages, but it is still different.** Peter put the two on the same side: "this is very much the same thing (observing task state vs stream of messages)". A task's state, though, is a small record the Tasks extension defines, so its newest value can go whole in the event itself, as SEP-3415's Open Question 4 sketches with an `mcp.task.updated` event carrying `{status, progress?, result?}`. Resources come in collections, which a client watches and catches up on as one. So this proposal starts with resources, and tasks could reuse what it builds. This work also began before the Tasks extension joined this working group, on 2026-10-16.

### Why now?

**MCP is getting webhooks.** SEP-3415's webhook delivery is the catalyst for this work, and this extension takes it as it stands. SEP-3415 was accepted on 2026-11-11 and became Final on 2026-11-19, and clients were taking these webhooks before then: [ChatGPT](https://developers.openai.com/plugins/build/mcp-events) receives Events by webhook on protocol `2026-07-28`, as do the MCP packages of Vercel's AI SDK, Mastra and TanStack AI, in versions released in October 2026, and OpenClaw bundles an opt-in `mcp-events` plugin.

**MCP now serves skills as resources.** [Skills over MCP](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2640-skills-extension.md), SEP-2640, is Final, so every client that adopts it reads resources, and may use a skill only while its files match the manifest it approved. Its group chose resources in part for "a subscription model for updates", as its [decision log](https://github.com/modelcontextprotocol/ext-skills/blob/main/docs/decisions.md) records, which since 2026-07-28 reaches a client only over an open `subscriptions/listen` stream.

### What the working group's charter asks

The Tasks and Events working group's [charter](https://modelcontextprotocol.io/community/triggers-events/charter) asks for a callback mechanism "with defined ordering guarantees that hold across all transports". SEP-3415 guarantees no order across subscriptions, and says "Servers that need stronger guarantees can implement them". A timeline is such a guarantee: it orders a server's changes, which commit in the order of their moments (R5), rather than its events, which still arrive in any order (R15), and it holds whichever transport prompts a sync.

### Use cases

- **A client behind a gateway.** A client on a laptop or in a browser, with no URL a server can reach, names its gateway's URL, as in SEP-3415's forward-proxy deployment.
- **A collection of documents.** A client syncs `https://notes.example/notes/{id}` with a `delivery`, hears of each note created, edited or deleted, and syncs once after a night away.
- **A client that can't take webhooks.** A command-line client polls `resources/collection/sync` for `https://notes.example/notes/{id}`, with no `delivery`, as often as each result's `nextPollMs` asks: one request for the whole collection, and an empty result when nothing changed.
- **A client that passes events to an agent.** A client takes events by SEP-3415's push delivery and hands each to an agent. It keeps no moment of its own, so on each event it makes an initial sync of the collection, and the agent reads what that brought (R28).
- **A skill served over MCP.** A client that loaded `skill://code-review/SKILL.md` syncs `skill://code-review/{+path}` with a `delivery`, hears of each changed file, and can ask for approval again before the model next uses the skill.

§ *Specification* answers each problem § *Motivation* lists. § *Rationale* says why, against the alternatives.

## Specification

**A server records each change to its resources at a moment on a timeline.** A moment is a string that sorts after every moment before it, such as a UTC timestamp fine enough that two changes rarely share a tick (R3). The examples write only a moment's last three digits, so `"107"` stands for `"2026-12-10T15:04:50.000107Z"`. The `tickets` timeline in the examples below begins like this:

| moment | change |
|---|---|
| `"101"` | ticket-3 opened |
| `"107"` | ticket-7 closed as a duplicate of ticket-9, both changed in one atomic step |
| `"108"` | ticket-3 closed |

The server keeps the latest moment and mints each new one later (R5). An event names each resource that changed and its new revision, so a client that already holds that revision makes no call, and a sync brings every change after the moment the client is caught up to. A database's read replica follows its primary's oplog the same way, and wherever it stops, it holds the data as of that point, which may be behind the primary. A sync differs in sending each resource once, as its contents or a patch from an earlier revision, rather than every operation, but the idea is the same.

Rules are numbered R1 and up across the sections below. Each keeps its ID when others are added or removed, so the IDs follow the order the rules were raised, not the order shown, and a gap is from a rule that was dropped, or that binds only how a server is built. The key words MUST, MUST NOT, SHOULD and MAY are to be read as BCP 14 ([RFC 2119](https://www.rfc-editor.org/rfc/rfc2119), [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174)) defines them when, and only when, they appear in capitals.

### Definitions

| Term | Meaning | Example |
|---|---|---|
| server | An MCP server as its clients see it, at one endpoint, however many processes, replicas or database nodes serve it. | replicas sharing one database |
| client | An MCP client, together with the application it runs in, which syncs, subscribes and keeps copies. MCP's architecture calls that application the host, and this proposal says client throughout. | X and Y below |
| uri-specification | A uri, a uriTemplate, or later a uriGlob (§ *uriGlob, later*). A server lists a uri in `resources/list` and a uriTemplate in `resources/templates/list`. | `tickets/{id}` |
| collection | The resources a uri-specification covers. A uri on its own is a collection of one. | every ticket `tickets/{id}` covers, or `tickets/ticket-3` alone |
| timeline | The server's ordered record of the changes to a set of resources. | `tickets` below |
| moment | The point on a timeline at which a change occurred, a string that sorts after every moment before it. | `"108"` |
| latest moment | A timeline's most recent moment. A server stores it, and mints each new moment later than it (R5). | `"107"`, for `tickets` below |
| revision | A moment at which a resource changed, which the Filesystems strawman's fields `revision` and `previousRevision` hold. A resource's revision, with nothing more said, is its latest, as `resources/stat` and `resources/read` report it (R7). | ticket-3's `"101"`, and `"108"` from step 2 |
| tombstone | What a deleted resource leaves: its uri and the moment it was deleted. | ticket-3, deleted at `"111"` |
| copy | The contents a client last received or wrote for a resource, with the resource's revision then. | ticket-3's JSON at `"101"` |
| sync | A `resources/collection/sync` call and its result. | steps 1 and 4 below |
| initial sync | A sync that names no `from`: every resource in the collection, each as a `created` entry with its contents. | step 1 below |
| catch-up | A sync that names a `from`: every change to a uri-specification after that moment, up to the result's `nextFrom`. A client is caught up, on each uri-specification, to the last `nextFrom` it applied in full for it, or to the moment of an event that moved it past that (R11), and holds every change to it at or before that. | step 4 below |

### A simple happy path

Server A lists the uriTemplate `tickets/{id}` in `resources/templates/list`, whose timeline's latest moment is `"107"`: ticket-3 last changed at `"101"`, and ticket-7 and ticket-9 at `"107"`. Two clients, X and Y, hold no copies yet, and each does step 1. Each table shows what the server and each client hold after its step, in bold where the step changed it. The examples leave out JSON-RPC envelopes and core's result fields.

#### Step 1, at `"107"`: X and Y make an initial sync

Each client makes an initial sync of the collection, and names where its events go. The one call brings every ticket that exists, and subscribes.

```jsonc
{
  "method": "resources/collection/sync",
  "params": {
    "uriTemplate": "tickets/{id}",
    "delivery": {
      "mode": "webhook",
      "url": "https://gateway.example/hooks/x",
      "secret": "whsec_..."
    }
  }
}

{
  "changes": [
    {
      "uri": "tickets/ticket-3",
      "effect": "created",
      "revision": "101",
      "contents": {
        "uri": "tickets/ticket-3",
        "mimeType": "application/json",
        "text": "{\"title\":\"Printer jams\",\"status\":\"open\"}"
      }
    }
    // ...and ticket-7 and ticket-9, each at "107"
  ],
  "hasMore": false,
  "nextFrom": "107",
  "nextPollMs": 30000,
  "subscription": {
    "id": "sub_a3f1c8e2b0d49f7e",
    "refreshBefore": "2026-11-03T17:00:00.000Z"
  }
}
```

Each client now holds every ticket, is subscribed, and is caught up to `"107"`, the sync's `nextFrom`. A read the tickets and wrote the subscription in one step, so no change can fall between the two.

| | Server A | Client X | Client Y |
|---|---|---|---|
| latest moment | `"107"` | | |
| subscriptions | **X's, Y's** | | |
| caught up to | | **`"107"`** | **`"107"`** |
| ticket-3 | `"101"`, open | **`"101"`, open** | **`"101"`, open** |
| ticket-7 and ticket-9 | `"107"` | **`"107"`** | **`"107"`** |

- **R22.** A client keeps a collection with `resources/collection/sync`. A sync names a uri-specification, as `uri` or `uriTemplate`, and over Streamable HTTP its request MUST carry `Mcp-Name` holding that `uri` or `uriTemplate`, as `resources/read`'s carries its `uri`. The server MUST authorize it as a `resources/read` of each covered resource (R25), and MUST answer `InvalidParams` (`-32602`), with `data.reason` `"notFound"`, to one naming a uri-specification it neither lists nor covers (R24). A sync with no `from` is an initial sync. Its `changes` hold an entry for each resource in the collection, with `effect` `created`, its `revision` and its `contents`, and its `nextFrom` is the timeline's latest moment. Each resource MUST be as it stood at `nextFrom` or later. A long initial sync comes in pages (R26). A sync's result is a plain result, not a core `CacheableResult` (D12).
  - A uri on its own is a collection of one, and an initial sync of it brings what `resources/read` brings, its contents at their revision (D25), plus a `nextFrom`. A client watching one that keeps the moment it is caught up to SHOULD start with an initial sync too, rather than `resources/read`, since only a sync brings a `nextFrom` to sync from next. A client that keeps no moment can use `resources/read` (R28). A copy's revision can be older than the history the server keeps, so a sync from it could get `momentExpired` (R21), while `nextFrom` is the timeline's latest moment.
- **R18.** A client subscribes by sending a `delivery` in a sync: SEP-3415's webhook delivery, with that SEP's `ttlMs` beside it if the client suggests a lifetime. The server MUST process it under every rule SEP-3415 sets for an `events/subscribe` of `mcp.resource.collection.updated` with the sync's uri-specification as its `arguments`: the principal in the subscription's key, the checks of the callback URL and the secret, the verification handshake and its limits, and the grant. A sync carries no `Mcp-Param-*` headers, even where the event's `inputSchema` marks its arguments with `x-mcp-header`, since SEP-3415 asks for them only on `events/*` requests, and a sync's `Mcp-Name` already carries its uri-specification (R22). It MUST write the subscription, or refresh it, in one atomic step with the read of the result's `nextFrom`, so no change falls between the two. The result's `subscription` holds SEP-3415's `id` and `refreshBefore`, and its `deliveryStatus` when the server reports one. A sync answered with an error MUST NOT write or refresh a subscription. A client new to a uri-specification sends its `delivery` in its initial sync, and refreshes with one in a sync from the moment it is caught up to (R12). It unsubscribes with SEP-3415's `events/unsubscribe`.
  - The server lists the event in `events/list` (R20), so a client MAY subscribe with `events/subscribe` instead, naming the uri-specification as `arguments`: `{uri}`, `{uriTemplate}`, or later `{uriGlob}`. It is the same subscription, with the same `id`. A client that subscribes that way MUST then sync, with no `delivery`, so no change falls between its last sync and the subscription.
  - A client MAY instead take the event by SEP-3415's push delivery, opening `events/stream` with the uri-specification as `arguments`. It MUST then sync, with no `delivery`, so no change falls between its last sync and the stream. R27 rules out SEP-3415's poll mode.

#### Step 2, at `"108"`: Y closes ticket-3

Y closes ticket-3 with the strawman's `resources/write`, sending the whole closed ticket, and its copy's revision as `ifMatch` (R7).

```jsonc
{
  "method": "resources/write",
  "params": {
    "uri": "tickets/ticket-3",
    "ifMatch": "101",
    "contents": {...}
  }
}

{
  "changes": [
    {
      "uri": "tickets/ticket-3",
      "effect": "updated",
      "previousRevision": "101",
      "revision": "108"
    }
  ]
}
```

Y's copy of ticket-3 is at `"108"`, but Y stays caught up to `"107"` for now, since others' changes could have landed before `"108"`, and the reply can't say (R9).

| | Server A | Client X | Client Y |
|---|---|---|---|
| latest moment | **`"108"`** | | |
| caught up to | | `"107"` | `"107"` |
| ticket-3 | **`"108"`, closed** | `"101"`, open | **`"108"`, closed** |
| ticket-7 and ticket-9 | `"107"` | `"107"` | `"107"` |

- **R17.** A server MUST store a create's or an update's contents as sent, so the writer's copy is the resource at the reply's `revision`.

#### Step 3, at `"108"`: A sends the event

A POSTs the event to each subscription's webhook. It names the subscription's uri-specification and the change. It also names `"107"` as `previousMoment`: the moment of the event before this one on the subscription, or, as here, the moment the subscription began. It carries none of the ticket's contents, so no copy changes.

```jsonc
{
  "eventId": "108",
  "name": "mcp.resource.collection.updated",
  "timestamp": "2026-11-03T16:00:00.000Z",
  "data": {
    "uriTemplate": "tickets/{id}",
    "previousMoment": "107",
    "changes": [
      {
        "uri": "tickets/ticket-3",
        "effect": "updated",
        "previousRevision": "101",
        "revision": "108"
      }
    ]
  }
}
```

- **R10.** Once a change is visible to a catch-up, the server MUST send one `mcp.resource.collection.updated` to each subscription covering any resource it touched. Its `data` repeats the subscription's `arguments`, naming its uri-specification, and holds `previousMoment` and `changes`. Its `eventId` SHOULD be the moment of its change, and SEP-3415's `cursor` SHOULD be null, marking an event type that doesn't replay, since a client that misses an event recovers by syncing.
  - `changes` holds the strawman's change-set entry for each covered resource the change touched, `revision` always present. When a change's entries would take the body past the 256 KiB SEP-3415 asks for, the server SHOULD leave `changes` out.
  - `previousMoment` MUST be the later of two moments: the moment of the last event the server sent that subscription, and the timeline's latest moment when the subscription was last written. So every change to the subscription's collection after `previousMoment`, that its subscriber may read, is one this event names. A server that withholds an event from a subscription (R25) MUST NOT count it as sent.
  - A server MAY coalesce undelivered events for one subscription into the newest. Its `changes` then hold each uri once, as a catch-up's do (R19), and its `previousMoment` is the earliest among them, so the event still names every change after it.

#### Step 4, at `"108"`: Y moves forward, and X syncs

Y is caught up to `"107"`, the event's `previousMoment`, so it has accounted for every event before this one. It already holds ticket-3, the event's one change, at `"108"`. So Y makes no call, and is caught up to `"108"`. X holds ticket-3 at `"101"`, so X syncs from `"107"`.

```jsonc
{
  "method": "resources/collection/sync",
  "params": {
    "uriTemplate": "tickets/{id}",
    "from": "107",
    "patchMimeTypes": ["application/merge-patch+json"]
  }
}

{
  "changes": [
    {
      "uri": "tickets/ticket-3",
      "effect": "updated",
      "previousRevision": "101",
      "revision": "108",
      "patch": {
        "mimeType": "application/merge-patch+json",
        "text": "{\"status\":\"closed\"}"
      }
    }
  ],
  "hasMore": false,
  "nextFrom": "108",
  "nextPollMs": 30000
}
```

X's copy is at `"101"`, the patch's `previousRevision`, so X applies it (R19), and is caught up to `"108"`.

| | Server A | Client X | Client Y |
|---|---|---|---|
| latest moment | `"108"` | | |
| caught up to | | **`"108"`** | **`"108"`** |
| ticket-3 | `"108"`, closed | **`"108"`, closed** | `"108"`, closed |
| ticket-7 and ticket-9 | `"107"` | `"107"` | `"107"` |

- **R11.** When a client receives `mcp.resource.collection.updated`, it compares the event's `previousMoment` with the moment it is caught up to on the uri-specification the event names.
  - If `previousMoment` is later, the client has not accounted for the event before this one: it was lost, it is late, or the sync it prompted did not apply in full. The client MUST sync, even when it holds every change this event names.
  - Otherwise, if the client holds each uri in `changes`, or its tombstone, at that entry's `revision` or later, it need not sync, and is caught up to the greatest `revision` in `changes`. This is how a writer accounts for its own change with no call.
  - Otherwise the client MUST sync. An event with no `changes`, or with none listed, always brings a sync.
  - A client MUST NOT move what it is caught up to on an event with no `previousMoment`. It syncs if it lacks a change the event names.
- **R28.** Syncing on every event is always safe, whatever the client missed. R11 only lets a client skip the syncs it doesn't need, which are mostly for its own changes.
  - A client that keeps the moment it is caught up to MAY sync on every `mcp.resource.collection.updated`, catching up from that moment, and skip R11's comparison.
  - A client that keeps no such moment can't make R11's comparison, so it MUST make an initial sync on every event, unless the next bullet lets it read instead. It still keeps copies, even if only in an agent's context. An initial sync brings the whole collection each time, where a catch-up brings only what changed.
  - A client that watches a single uri and keeps no moment MAY read it with `resources/read` instead, since the event names the uri, and a read brings it as it stands whatever was missed. It reads again on each occasion R12 lists, or it holds a stale copy until the next event.
- **R13.** A sync that names a `from`, the moment the client is caught up to, is a catch-up. It also names any patch formats the client applies, as `patchMimeTypes`. Without a `delivery` it stores nothing, and needs no subscription. A catch-up's `changes` MUST hold every covered resource changed after `from` and at or before its `nextFrom`, as it stood at `nextFrom`, a deleted one as a tombstone, so a resource missing from them did not change in that span. With `hasMore` false, its `nextFrom` MUST be no earlier than any moment on its timeline that the server had sent when it was read. A client that polls SHOULD wait the result's `nextPollMs` before its next sync, with a floor, as in SEP-3415's poll mode (D12), except while `hasMore` is true (R14).
  - A uri-specification on a timeline gets the timeline's latest moment as its `nextFrom` before any resource it covers exists. The server MUST answer `InvalidParams` (`-32602`) to a sync naming both a `from` and a `cursor`.

### Webhooks, push and polling

**Whichever way a client hears of changes, a sync brings them.** The sync is the same in every case. Only what prompts it differs: an event for webhooks and push, and the last result's `nextPollMs` for polling.

- **Webhook.** The client sends a `delivery` in a sync, as X and Y did in step 1, and the server POSTs each event to it (R18).
- **Push.** The client opens SEP-3415's `events/stream`, naming the uri-specification as `arguments`, then syncs with no `delivery`, so no change falls between the two (R18). Each event arrives on the stream. When the stream ends, the client opens another and syncs (R12).
- **Polling.** The client syncs with no `delivery`, as often as each result's `nextPollMs` asks (R13). It holds no subscription and gets no events. A client that keeps the moment it is caught up to polls with catch-ups, and each brings only what changed since the last. One that keeps no moment polls with initial syncs, and each brings the whole collection (R28).

Polling with a sync is this event's poll mode, and polling with catch-ups is its most efficient form. SEP-3415's poll mode has a field for each of the catch-up's, and the catch-up adds the contents:

| SEP-3415's `events/poll` | A catch-up |
|---|---|
| `cursor` sent and returned | `from` sent and `nextFrom` returned |
| `hasMore`: poll again at once | `hasMore`: sync again at once (R14) |
| `nextPollMs` | `nextPollMs` (D12) |
| `truncated`: some events were skipped | `momentExpired`: the history is gone, so start over (R21) |
| `events`: what happened | `changes`: each changed resource as it stands now (R19) |

A client that polls `tickets/{id}` from `"107"`, while Y closes ticket-3 at `"108"`, sees this:

```text
C -> A   resources/collection/sync tickets/{id} from "107"
A -> C   no changes, nextFrom "107", nextPollMs 30000
         ...30 seconds later
C -> A   resources/collection/sync tickets/{id} from "107"
A -> C   ticket-3 at "108", closed, nextFrom "108", nextPollMs 30000
```

SEP-3415's own poll mode would bring this client nothing. The event's `cursor` is null (R10), and a poll with a null cursor starts from now and returns no events. A cursor holding the moment would make it work, but only as a slower way to the same place, since a poll would say what changed and a sync would still have to bring it (D30).

- **R27.** A server whose `cursor` for `mcp.resource.collection.updated` is null (R10) MUST NOT offer SEP-3415's poll mode for it. A client that polls syncs instead (R13).

### Timelines and moments

A timeline's scope is the server's choice, and no client sees it: a client syncs, and keeps the moment it is caught up to, for each uri-specification. Each of the two examples below serves tickets and notes. The names `tickets`, `notes` and `work` are the server's own.

In the first example below, `tickets/{id}` and `notes/{id}` each have a timeline of their own, so writes to one never wait on the other (R5), and a client watching both syncs each. § *A simple happy path* starts from this one, at `"107"`:

```yaml
listed:                       # uri-specifications MAY point to separate timelines
  tickets/{id}: tickets
  notes/{id}: notes
timelines:
  tickets:
    latest: "107"             # the timeline's latest moment
    resources:                # each one's revision, the moment it last changed
      tickets/ticket-3: "101"
      tickets/ticket-7: "107" # closing ticket-7 as a duplicate of ticket-9
      tickets/ticket-9: "107" #   changed both in one atomic step
  notes:
    latest: "042"
    resources:
      notes/plan: "042"
```

In the second example below, closing a ticket also closes its note, in one atomic step, so tickets and notes share a timeline, and the server also lists `{type}/{id}`, which covers both, beside the templates that describe each type (R1):

```yaml
listed:
  tickets/{id}: work
  notes/{id}: work
  "{type}/{id}": work         # covers both so only one shared timeline is used
timelines:
  work:
    latest: "108"
    resources:
      tickets/ticket-3: "101"
      tickets/ticket-9: "108" # ticket-9 and its note closed in one atomic step
      notes/ticket-9: "108"
```

A catch-up on `{type}/{id}` brings ticket-9 and its note as they stood at one moment. Separate catch-ups on `tickets/{id}` and `notes/{id}` can leave a client holding ticket-9 closed and its note still open until the second one.

- **R1.** A server keeps one or more timelines, from one for everything it serves to one for each uri-specification it lists. Every resource a uri-specification covers is on that uri-specification's timeline, so uri-specifications that cover a resource in common MUST share one, and each resource is on exactly one timeline. Example: `tickets/{id}` and `{kind}/ticket-3` both cover `tickets/ticket-3`, so they share a timeline though neither contains the other. A server assigns timelines over every uri-specification it could ever list to anyone, since listings change and differ by who asks.
- **R2.** Every change to a resource, its creation and deletion included, MUST happen at a new moment on its timeline, which becomes the timeline's latest moment and the resource's revision.
- **R3.** Moments on a timeline MUST strictly increase in byte order, and MUST NOT count the changes before them, as a counter does (§ *Security Implications*). An RFC 3339 UTC timestamp ending in `Z` meets both, when every moment on a timeline has the same number of fractional digits and enough of them, such as 6, that two changes rarely share a tick. A change that would get a moment no later than the timeline's latest gets the next tick after it (R5).
  - Kubernetes works the same way. An object's `resourceVersion` names the version it last changed at, a client watches a collection for changes after one, and an update fails if it has moved on. [KEP-5504](https://www.kubernetes.dev/resources/keps/5504/), stable in v1.35, made them orderable within one resource type, as moments are within one timeline.
- **R4.** A server MUST give one moment to a change that touches several resources in one atomic step, so resources that can change together share a timeline.
- **R5.** Changes on a timeline MUST commit in the order of their moments, so once a client has seen a moment, no change at or before it can still appear: SEP-3415's "safe-to-persist watermark", held by a timeline instead of a subscription. A server checks that each new moment is later than the timeline's latest one, and commits, in one atomic step. In Postgres at read committed, for example, that's `UPDATE timelines SET latest = $new WHERE id = $timeline AND latest < $new` in byte order (`COLLATE "C"`), minting again when no row changes. A timeline per server serializes all its writes, and one per uri-specification only that one's.
- **R7.** Each of a resource's revisions, in the strawman's sense, MUST be the moment of that change, so `ifMatch` checks the latest, and this extension's clients can also order revisions. Every change-set entry in a write's result MUST carry `revision`, a deletion's included. A `resources/read` result MUST carry each item's revision in `_meta`, under the strawman's provisional key, `io.modelcontextprotocol/resource-revision`.

### What a catch-up brings

- **R19.** Each entry in a catch-up's `changes` is one resource's change from `from` to its `nextFrom` (R13): the strawman's change-set entry, with contents added. An initial sync's entries have the same shape, each `created`, with its `contents` (R22). `previousRevision` is the resource's revision at `from`, absent if it did not exist then. `effect` is `deleted` if the change ends with the resource gone, else `created` if it did not exist at `from`, else `updated`. A non-deletion MUST carry `contents`, one `TextResourceContents` or `BlobResourceContents`, or a `patch` from the contents at `previousRevision`, in a listed format that applies. A `patch` takes the shape of a strawman write's `contents`, a `text` or a `blob` with no `uri`, whose `mimeType` names the patch's format (D26). A merge patch ([RFC 7396](https://www.rfc-editor.org/rfc/rfc7396)) applies to one `application/json` text entry, and patches its parsed `text`. The server MUST send `contents` when no listed format applies, when there is no `previousRevision`, or when it no longer keeps those contents, and MAY send them whenever they're smaller than the patch.
  - A client MUST apply a patch only to a copy at its `previousRevision`. Otherwise it reads the resource (D2).

### Less common cases, most likely first

**An initial sync that comes in pages.** From `"107"`, as in § *A simple happy path*, X makes an initial sync of `tickets/{id}` in pages of two tickets, while Y updates ticket-3 and then ticket-9:

```text
X -> A   resources/collection/sync tickets/{id}, with its delivery
A -> X   page 1: ticket-3 at "101", ticket-7 at "107",
         hasMore, nextFrom "107", nextCursor
Y -> A   resources/write ticket-3, at "108"
Y -> A   resources/write ticket-9, at "109"
X -> A   resources/collection/sync, with that cursor
A -> X   page 2: ticket-9 at "109",
         hasMore, nextFrom "107"   page 1's again, and no nextCursor
X -> A   resources/collection/sync from "107"
A -> X   ticket-3 at "108", ticket-9 at "109", nextFrom "109"
```

After page 2, X's copies match no one moment: ticket-3 is as it stood at `"107"`, and ticket-9 as at `"109"`. Syncing from `"109"`, the newest revision X holds, would miss ticket-3's change at `"108"`. So every page carries the first page's `nextFrom`, and X syncs from it, ignoring ticket-9, which it already holds (R15). Every page has `hasMore` true, the last included, so X runs the same loop it runs for a catch-up that stops short (R14). X was subscribed from page 1, so the events for both changes reach it while it pages, and wait (R16). `nextFrom` also gives a client that reads an empty collection a moment to sync from.

- **R26.** A long initial sync comes in pages, as core's `resources/list` does: the server returns an opaque `nextCursor`, and the client sends it back as `cursor`. Only the first page carries a `delivery`. Every page MUST repeat the first page's `nextFrom`, and MUST have `hasMore` true, the last included, while an initial sync that fits one page has `hasMore` false. While `hasMore` is true a client syncs again at once: with `nextCursor` if the result has one, else from `nextFrom`. A resource that doesn't change while the client pages MUST come exactly once. The client's copies match no one moment until it has every page and has synced from `nextFrom`, which brings whatever changed while it paged, deletions included.

**A catch-up that stops short.** X is caught up to `"100"` and holds ticket-5 at `"090"`. Then ticket-5 changes at `"102"` and again at `"104"`, and A stops the first result at `"102"` to keep it small. Other tickets are left out:

```text
X -> A   resources/collection/sync from "100"
A -> X   ticket-5 at "102", a patch from "090", hasMore, nextFrom "102"
X -> A   resources/collection/sync from "102"   at once, since hasMore is true
A -> X   ticket-5 at "104", a patch from "102", nextFrom "104", nextPollMs 30000
```

Each result leaves X's copies as they stood at its `nextFrom`, so the next one's patches start where the copies are, as a read replica's do (§ *Specification*). X could stop after either result and still hold the collection as it stood at one moment, which an initial sync's pages don't give (R26). Sent as `contents` instead, ticket-5 would travel twice. A catch-up that reaches the timeline's latest moment brings each resource once, at its revision.

- **R14.** A server MAY stop a catch-up short of the timeline's latest moment, to keep its result small. It MUST NOT stop partway through one moment's changes, and when it stops short it MUST set `hasMore` true, with `nextFrom` where it stopped, as in SEP-3415's poll mode. It MAY stop short with no changes, as after scanning many changes to another collection on a shared timeline. The client applies the changes, and is caught up to `nextFrom`. While `hasMore` is true, it SHOULD catch up again at once, ignoring `nextPollMs`, as SEP-3415's poll mode does. A catch-up MAY run past the server's usual size to finish a moment. A server that can't send one moment's changes in a single result MUST answer `InvalidParams` (`-32602`) with `data.reason` `"momentTooLarge"`, and the client starts over (R23), since an initial sync pages freely and the sync after it starts past that moment.
  - Kubernetes reads every page of a list from one snapshot, so its `continue` token expires, after five minutes by default. A catch-up that stops short needs no snapshot, since the next is an ordinary catch-up, which expires only as any `from` does (R21).

**A writer's own event arrives late.** From `"107"`, as in § *A simple happy path*, X updates ticket-3 at `"109"`, and then Y updates it at `"110"`. X's copy is at `"109"`, and X stays caught up to `"107"` (R9), since its own event has yet to arrive:

| | Server A | Client X |
|---|---|---|
| latest moment | `"110"` | |
| caught up to | | `"107"` |
| ticket-3 | `"110"`, Y's update | `"109"`, X's update |

Y's event reaches X first, with `previousMoment` `"109"`. That is later than `"107"`, so X syncs from `"107"` (R11):

```jsonc
{
  "uri": "tickets/ticket-3",
  "effect": "updated",
  "previousRevision": "101",   // ticket-3 as of "107"
  "revision": "110",
  "patch": {
    "mimeType": "application/merge-patch+json",
    "text": "..."
  }
}
// X's copy is at "109", not "101", so X reads ticket-3 with resources/read.
```

X's own event, when it arrives, names a revision earlier than X's copy, and changes nothing (R15). Had it arrived in order, it would have moved X to `"109"`, and the sync Y's event brings would have carried a patch from `"109"`.

- **R9.** A client that writes a resource makes what it sent its copy, at the revision the reply gives that resource (R17). It takes nothing else from the reply. The reply lists every resource the write changed, such as a note closed along with its ticket, but holds no contents for the others, so the client gets them from a sync. The client MUST NOT move what it is caught up to on a reply. Example: X is caught up to `"107"`. Y updates ticket-9 at `"108"`, then X updates ticket-3 at `"109"`. Had X counted itself caught up to `"109"` on its reply, it would never fetch ticket-9's change. X's own event says what the reply can't: its `previousMoment`, `"108"`, shows X an event it has not accounted for, and X syncs (R11).

**Messages that cross.**

```text
From "107" as in the simple happy path:
X -> A   resources/write ticket-3, ifMatch "101"
A -> X   event: ticket-3 at "109"              arrives before the reply
         X doesn't hold "109", so it syncs from "107"
Y -> A   resources/delete ticket-3, at "111"
A -> X   sync: ticket-3 deleted at "111"       X keeps the tombstone
A -> X   reply: ticket-3 at "109"              earlier than "111", so ignored
```

- **R15.** A client MUST ignore a write's reply, a catch-up's entry or a tombstone whose revision is no later than its copy's, and MUST NOT move what it is caught up to backward, so messages can arrive in any order.
- **R16.** A client SHOULD run one sync per uri-specification at a time, counting the syncs that follow while `hasMore` is true as one. An event that arrives meanwhile waits until they end, and the client then applies R11 to it.

**Missed events.**

- **R12.** A client SHOULD sync each uri-specification it subscribed to whenever it might have missed events:
  - at each SEP-3415 refresh, which is one sync carrying its `delivery` and its `from` (R18), and a subscription with no expiry still gets SEP-3415's occasional refresh;
  - when its `events/stream` ends and it opens another, over Streamable HTTP or stdio;
  - on reconnecting to its gateway or a `subscriptions/listen` stream;
  - on starting;
  - on a `gap` envelope.
  - A client can miss events without knowing, as a backend can when its webhook endpoint is down while the process holding its copies stays up. SEP-3415 retries each event, so a short outage loses none, and a missed event costs nothing once another event arrives, since its `previousMoment` shows the gap and brings a sync (R11). A quiet collection stays stale at most until the next refresh, whose `deliveryStatus` says whether deliveries had been failing, so such a client sets its refresh interval to the staleness it can tolerate, even when granted no expiry.

**A template the server doesn't list.** A client that loaded `skill://code-review/SKILL.md` also wants the skill's other files, such as `skill://code-review/scripts/lint.py`, from a server that lists one template, `skill://{skill}/{+path}`, for all its skills. The client subscribes to `skill://code-review/{+path}`, and the server accepts it, since the listed template matches every uri the client's could. To check, the server turns the client's template into a sample uri and matches it against the listed template, as this pseudo-code does:

```text
covers(listed, clientTemplate):
  1. Write clientTemplate as a sample uri, replacing each {name} with the
     stand-in SEG and each {+name} with the stand-in ANY.
  2. Match the sample against listed as you would any uri, except that:
     - a literal in listed never matches a stand-in,
     - a {name} in listed matches SEG but not ANY, since ANY may hold a slash,
     - a {+name} in listed matches both.
  3. If they match, listed covers clientTemplate. If not, the server
     answers notFound.
```

| Listed | Named by the client | Sample | Matches? |
|---|---|---|---|
| `skill://{skill}/{+path}` | `skill://code-review/{+path}` | `skill://code-review/ANY` | Yes: `{skill}` matches `code-review`, and `{+path}` matches `ANY` |
| `skill://{skill}/{+path}` | `skill://code-review/scripts/{+file}` | `skill://code-review/scripts/ANY` | Yes: `{skill}` matches `code-review`, and `{+path}` matches `scripts/ANY` |
| `{type}/{id}` | `tickets/{id}` | `tickets/SEG` | Yes: `{type}` matches `tickets`, and `{id}` matches `SEG` |
| `tickets/{id}` | `tickets/{+rest}` | `tickets/ANY` | No: `{id}` holds one path segment, but `ANY` may stand for several, such as `a/b`, so the server answers `notFound` |

- **R24.** A client MAY name a uriTemplate the server doesn't list, in a sync or a subscription, as long as a template the server lists matches every uri the client's could. The client's template then shares the listed one's timeline (R1). A server MAY check as the pseudo-code and table above show, and MUST answer `notFound` when it can't tell.

**Starting over.** A client caught up to a moment too old (R21), or whose catch-up meets a moment too large for one result (R14), makes an initial sync again, with its `delivery`, as a new client does (R18), since the refused sync refreshed no subscription.

- **R23.** A client that held copies before an initial sync MUST replace each one its pages name, even with an earlier revision, as after a restore (R21). The one exception is a copy from after the read began: one whose revision is later than the read's `nextFrom`, and no earlier than the entry's, as the client's own write makes while a page is on its way (R15). It MUST also drop each one in that collection that neither the initial sync's pages nor the syncs after them named, if its revision is at or before the last `nextFrom` it applied.

**A moment too old to answer from.**

- **R21.** A server MUST keep the moment of every change, deletions included, back to a moment of its choosing, and MAY drop old contents at any time. It MUST answer a catch-up whose `from` is earlier than that with `InvalidParams` (`-32602`) and `data.reason` `"momentExpired"`, and the client starts over (R23, D4). A server restored from a backup MUST first mint a moment past every one it might have sent, and make it the oldest it answers from, as etcd's `snapshot restore` does with `--bump-revision` and `--mark-compacted`. A server SHOULD keep that history longer than the time it grants between refreshes, and longer than an initial sync of its largest collection takes, so that a client can catch up at each refresh (R12) and after reading any collection.

**Resources a client may not read.**

- **R25.** Access is checked on reads, which carry contents, and MAY be checked on events, which carry only uris and revisions (R10).
  - A sync MUST NOT return a resource the principal may not read (R13, R22). Where a uri-specification covers some, the server either answers as though it covered only those the principal may read, or refuses the whole sync with an error, which SHOULD be SEP-3415's `Forbidden` (`-32024`). It MAY choose for each uri-specification (D27). Core's `resources/read` keeps whatever error the server gives it today.
  - SEP-3415 has the server check a subscriber's permission at subscribe time. A sync that carries a `delivery` is checked as any sync is, and one the server refuses writes no subscription (R18). A server SHOULD refuse an `events/subscribe` with `Forbidden` when it would refuse a sync of the same uri-specification, and MAY grant one it couldn't judge without checking every covered resource, leaving the refusal to the sync.
  - An event MAY leave out the entries for resources the subscriber may not read. A server that withholds an event whole stores no new `previousMoment` for it (R10).
  - When what a principal may read changes while the resources don't, the server MAY mint a moment that changes no resource, as after a restore (R21), and answer that principal's catch-ups from before it with `momentExpired`. Its clients then start over (R23), which brings a shared resource or drops a revoked one.

### Declaring the extension

- **R20.** A server declares this extension in `capabilities.extensions` under a provisional identifier, `io.modelcontextprotocol/resource-events`, as SEP-2133 asks. A server that declares it MUST serve `resources/collection/sync`, and list `mcp.resource.collection.updated` in `events/list`, with whichever of SEP-3415's delivery modes it offers, poll excepted while its cursor is null (R27). The extension reserves the prefix `resources/collection/` for its method, beside core's and the strawman's under `resources/`. The event's name waits on Open Question 2's decision about an `mcp.*` prefix.

### uriGlob, later

A uriGlob is a third kind of uri-specification. A glob is the familiar way to write a filesystem-like collection, and reads more clearly than a template that could describe much the same one: `file:///tickets/**/*.md`, the example the Filesystems working group's Problem Statement 2 gives, against `file:///tickets/{+path}.md`. Its match is also defined by its own rules, where a template's is left open. RFC 6570 defines how a template expands, and says matching one "only works well if the template expressions are delimited by the beginning or end of the URI or by characters that cannot be part of the expansion". Problem Statement 2 asks for glob matching under a URI prefix to find resources, and the strawman defers globs, so a uriGlob would let a client watch what it found with the same pattern. This extension offers that group three rules, and adopts whatever it settles:

- `*` matches any characters within one segment, and `**` zero or more whole segments.
- A uriGlob has at most one `**`, so a matcher checks the segments before it from the URI's start and those after it from the end, and two globs' overlap (R1) stays easy to test.
- A glob has a field of its own, `uriGlob`, since `*` is legal in a URI's path.

## Rationale

Each decision keeps the number the rules cite it by, and opens by restating its rule, so it reads without scrolling back to the Specification.

### Subscribing and events

**D1. A subscription is SEP-3415's, whichever call makes it.** A sync that carries a `delivery` makes the subscription an `events/subscribe` would have made, under the same rules (R18), so SEP-3415's stays the one subscription lifecycle: verifying the callback, signing each delivery, refreshing and expiring subscriptions, and reporting `deliveryStatus`. A gateway that takes Events webhooks takes this extension's unchanged, such as those § *Why now?* names. A lifecycle of this extension's own would repeat all of that. D28 says why a sync makes the subscription, and Q8 asks whether it may.

**D5. Events carry no contents.** An event names what changed and carries none of it (R10), so a lost, repeated or late one does no harm. A change then costs a subscriber an event and a catch-up, one round trip more than a delivery carrying the change, with about the same bytes. The writer pays nothing extra, since its own event moves it forward with no call (D29), and N changes before a catch-up cost N events and one catch-up. Deliveries that carry each change's contents or a patch would need a `fromVersion` to order them, and a resubscribe that drops the deliveries still queued.

**D19. The extension sends an event of its own, one for each change on each subscription.** `mcp.resource.collection.updated` goes to each subscription covering a resource the change touched. Its `data` names the subscription's uri-specification, and lists the change's entries that the subscription covers (R10, R11). It leaves `mcp.resource.updated` to SEP-3415's Open Question 2. A server may coalesce undelivered events, as Peter agreed for replacing an event with a newer one, and a coalesced event needs no `truncated: true`, since its `previousMoment` still names every change after it (R10). [ext-events#26](https://github.com/modelcontextprotocol/ext-events/issues/26) asks Events for three changes: a `"semantics": "state"` flag, so that an event type carrying state sends its current value on subscribe and coalesces without `truncated`, and a termination with no `error` for a source that ends normally. This extension gets the first from a sync that carries a `delivery` (D28) and the second from `previousMoment` (D29), with no change to Events, and needs no third, since a collection, unlike a task, never finishes. Peter's `mcp.resource.updated`, with data of our own, would take a name Open Question 2 may define otherwise, for core's `notifications/resources/updated`, whose `uri` names the changed resource. One event for each resource changed would send a change touching 500 tickets as 500 deliveries, 499 of them skipped after the first catch-up. An event naming only the uri-specification and the moment would let a writer skip it only by taking the whole moment as its own, which is wrong when its write also changed a resource whose contents it lacks, as closing a ticket closes its note. Leaving the uri-specification to the subscription `id` in `X-MCP-Subscription-Id` would have each client map it back to its subscription.

### Moments and revisions

**D6. Moments are ordered.** Moments sort (R3, R5), so one string serves as a resource's version, its revision, and the moment a client is caught up to, at the cost of serializing each timeline's writes. Versions compared only for equality, as ETags are, would leave a client unable to tell which of two revisions is the newer, which R11's skip and R15 both need.

**D17. "Moment" and "revision" stay two words.** § *Definitions* uses moment, latest moment, revision and caught up to. A moment is a point on a timeline, and a revision is a moment at which one resource changed, so both stay. One word for both would ask the strawman to rename its fields, and would leave "a resource's moment", "the timeline's moment" and "a client's moment" each meaning a different latest. "Current moment" gave way to "latest moment", since a timeline moves only when a change occurs.

### Catching up

**D2. A patch starts from `previousRevision`.** A catch-up's patch applies to the resource as it stood at the client's `from`, and a client whose copy is at another revision reads the resource instead (R19). Patching from each copy's own revision would need the server to learn every copy's revision, which a catch-up never sends. Sending contents only would give up much of the saving.

**D26. A patch is shaped as a write's contents.** A `patch` is `{mimeType, text}` or `{mimeType, blob}`, as a strawman write's `contents` is, with its `mimeType` naming the patch's format (R19). A media type names a patch's format as it names a resource's, so a change carries its `contents` or its `patch` in one shape, much as HTTP's PATCH sends its patch as a body under its `Content-Type`. A binary patch format, such as VCDIFF for a blob, goes in `blob`. The cost is escaping a JSON patch's quotes. Carrying a JSON-based patch as JSON, beside a `patchMimeType`, reads better, but decodes the field two ways, by whether the format is JSON-based, and leaves it with no type a schema can check. The strawman defers patches, so its write `contents` is the nearest shape to match.

**D4. A `from` too old gets `momentExpired`.** The client then starts over (R21), as Kubernetes answers a watch from a compacted `resourceVersion` with `410 Gone`, and core an expired cursor with `-32602`. A flag on an ordinary result carrying the whole current state, or SEP-3415's `truncated: true`, is a signal a client could miss, and so keep copies of resources since deleted.

**D12. A sync's result is a plain result, and paces polling with `nextPollMs`.** A client that polls waits the result's `nextPollMs`, as in SEP-3415's poll mode (R13, R14). Core's `CacheableResult` would serve badly: its `ttlMs` is a freshness hint, which clients "SHOULD NOT treat … as a polling interval", and a cache keyed on the request could answer a catch-up with an earlier one's empty result, since a client that polls sends the same `from` until something changes. A rule that a client never answers a catch-up from a cache would bind no gateway that follows core, and with no pacing field, a server would have no way to slow clients that poll. An initial sync is a plain result too (R22). It may write a subscription, which no cache may answer for, and the request's `ttlMs` is already the subscription's lifetime, as in SEP-3415.

**D13. A long catch-up is a run of short ones.** A server may stop a catch-up short, bringing each resource as it stood where it stopped (R13, R14), so a long catch-up is a run of ordinary ones, as polls are in SEP-3415, and every patch applies in order. Four other kinds of paging were weighed against it. Taking the last entry's `revision` as the moment the client is caught up to, beside a field holding the timeline's latest moment, gave the client two rules, and could not stop short with no changes. Pages bringing each resource at its revision cost a read for each resource changed on both sides of a page's end. Sending the first page's `from` again on every page, with a `cursor` beside it, needs both fields and a rule for which one a patch starts from. A fixed end sent back on every page, as `through`, cost a field and a catch-up after the last page.

**D15. A catch-up never stops partway through a moment.** Stopping there would leave the client's copies matching no moment until its next catch-up. So a server runs a result long to finish a moment. Such a result is never larger than a start-over, which sends every resource in the collection, and a server that still can't finish one answers `momentTooLarge` (R14). Reusing `momentExpired` would tell a client its `from` had expired when it hadn't. SEP-3415's `ResourceExhausted`, whose code its Open Question 5 may fold into `-32602`, would give a client a second code for the one response, starting over.

**D30. A client polls with a sync, and the event's `cursor` stays null.** A client that polls syncs (R13), and a server doesn't offer SEP-3415's poll mode for this event (R27). Akshit (@akshit9162) [asked](https://github.com/modelcontextprotocol/ext-events/pull/19#issuecomment-7617995324) whether the cursor could hold the moment instead, which would make `events/poll` work. It stays null for these reasons:

- **Events' poll replays messages, and a client keeping copies wants state.** A client 500 changes behind wants each changed resource once, as it stands now, not 500 events to read through. [ext-events#26](https://github.com/modelcontextprotocol/ext-events/issues/26) describes the same mismatch for tasks.
- **A poll would need a sync after it.** An event names what changed and carries none of it (D5), so the client would make two calls where a catch-up makes one.
- **A non-null cursor costs the server bookkeeping for webhooks.** SEP-3415 asks an event type to keep its cursor null throughout or non-null throughout, so a cursor that served polling would serve webhooks too. There it is a safe-to-persist watermark, which the server computes from the ack status of each event in flight.

### Reading collections

**D14. An initial sync is a sync with no `from`.** An initial sync returns each resource as a `created` entry with its contents, the shape a catch-up's entries have, so the one method has one kind of result (R19, R22). It pages with core's opaque `cursor` and `nextCursor`, as `resources/list` does (R26), since its pages differ from a catch-up's: a client can stop after any catch-up and hold the collection as it stood at one moment (R14), but must take every page of an initial sync, then sync from `nextFrom`, to do so. `hasMore` on every page tells the client to, in the loop it already runs for a catch-up that stops short. The cost is a `cursor` beside `from`, and an error for naming both (R13). An earlier draft gave the initial sync a method of its own, to avoid that, at the cost D28 describes. `resources/template/read` would need a sibling for uriGlobs, and reads like fetching the template itself. SEP-2640's `resources/directory/read` lists one directory's children without their contents. Replication tools say initial sync for a sync that starts with no copies. Earlier drafts said first read, a name that hid that the call is a sync like any other.

**D20. A client may name a template the server doesn't list, when a listed one covers it.** A server answers `notFound` for one it can't show is covered (R24). R24's pseudo-code checks it by writing the client's template as a sample uri, with a stand-in for each expression, and matching that as any uri. The check never wrongly accepts, and it handles a listed template with part of it filled in, as a skill or a type is. Listed templates alone would leave a client that wants one skill, on a server listing `skill://{skill}/{+path}`, watching every skill, unless the server lists a template for each. An exact check would first have to settle what RFC 6570's expressions match, empty values and levels 3 and 4 included, then compare automata that can grow exponentially.

**D25. A `resources/read` result MUST carry each item's revision.** R7 puts it in `_meta`, so a copy a client got from a core read, as a skills client gets `SKILL.md`, can be compared without reading it again. The MUST binds only servers that declare this extension, and gives the strawman's open question about `resources/read` a use case. R19's fallback could be an initial sync of the one uri alone (R22), which needs no hook into core's read, but that would leave copies from core reads without a revision. A SHOULD, as the strawman's "when the server can provide it", would give R19 two routes.

### Writes

**D7. A client's own writes use the strawman's three methods.** Their replies carry the revision of each resource a write changed (R7, R17), which lets the writer skip the event its own write sends (R9, R11). A write made another way, such as through a server's tools, returns no revision a client can rely on, so its writer would catch up on its own change. Changes from anywhere else still land at moments and send events (R2, R10).

### Access

**D27. A server chooses whether a partly readable collection is filtered or refused.** Filtering lets a client watch `tickets/{id}` and see just the tickets it may read, which suits a list a person works through. It misleads in analytics: two people charting one collection would see different totals, so one could say sales are rising while another, at the same uri, says they are falling. Refusing the whole read gives the same answer to everyone who gets one. Each suits some collections, so R25 lets the server choose for each uri-specification, and a client lives with a filtered answer or narrows a refused one. A filtered answer can be empty, which tells a client nothing about resources it may not read. A refusal SHOULD use `Forbidden`, which SEP-3415 names for reuse across MCP. Core defines no such error for `resources/read`, so servers refuse a read in their own ways today, but this extension's method is new in every server, so none has an existing refusal to keep. A sync carries the MUST because it carries contents. The check of an `events/subscribe` is a SHOULD. A server whose templates line up with its access control, as `orgs/{org}/tickets/{id}` does when access is granted per org, checks a subscription once. Any other server would have to check every resource a template matches, and a resource created later would escape that check anyway, so the sync's refusal tells the client instead. An event's check is a MAY, since an event carries no contents and the sync it prompts is checked.

### One method, and each event's `previousMoment`

**D28. One method, `resources/collection/sync`, reads, subscribes and catches up.** An earlier draft had a client new to a collection make three calls in a row: `resources/collection/read`, then SEP-3415's `events/subscribe`, then `resources/collection/catchup`, to bring any change that fell between the first two. At the working group's meeting on 2026-11-06, the question was raised why a new client needs three calls, and the thought that webhook delivery might, in an ideal world, have been specified apart from Events. This draft takes that as room to make the three calls one (R13, R18, R22). A server reads the collection and writes the subscription in one atomic step, so there is no gap to cover and no third call, and a refresh brings what the client missed in the same call (R12). Adding a `resources/collection/subscribe` beside the read and the catch-up would have made three methods, and a refresh would still take two calls. Requiring a `delivery` on every sync would write a subscription, and send a secret, for each event, where a catch-up stores nothing. So a `delivery` is optional, and a client sends one when it starts, refreshes or starts over. The costs are that a `resources/` request can now make a webhook subscription (§ *Security Implications*), and that no cache answers an initial sync (D12). `events/subscribe` still makes the same subscription (R18), and `events/stream` still brings the event by push.

**D29. Each event names the moment of the event before it.** With `previousMoment` (R10), a client tells by comparing two strings whether it has accounted for every event before this one (R11). A client that has, and holds the event's changes, is caught up to the event's moment with no call, so a writer's moment follows the server's as its own events arrive. A client that hasn't syncs, and so learns of a lost event at the very next one, not at its next refresh. The server keeps one value for each subscription, and needs no arithmetic on moments, so any format R3 allows will do. Three other designs were weighed. The timeline's previous moment, with no sync on a mismatch, stops a writer's moment for good after one lost event, or one change to another collection on a shared timeline. The timeline's previous moment, with a sync on a mismatch, has a writer beside a busy collection sync after most of its own writes, for changes it already holds. A catch-up for writers alone, in which the writer lists what it wrote and the server confirms nothing else changed, costs a round trip for each write, against D5. A field on a write's reply would move a writer that polls too, and waits on the strawman, whose reply it is.

## Backward Compatibility

None. The extension adds one method and one event, and binds only a server that declares it (R20). Its one rule on a core method, R7's revision for each `resources/read` item, adds a key under `_meta`, which a client that doesn't know the extension ignores (D25).

## Security Implications

This extension sends its events by SEP-3415's delivery modes as they stand, so that SEP's rules cover every delivery, as its rules on callback URLs, signing and endpoint verification cover every webhook POST. It adds these points of its own:

- **A sync that carries a `delivery` makes a webhook subscription** (R18). The server processes it under every rule SEP-3415 sets for `events/subscribe`, so that SEP's protections against callback abuse hold for it, and a sync the server refuses writes none. The callback URL and the secret ride a `resources/` request, though. A gateway or policy that allows or denies subscribing by method name has to treat a `resources/collection/sync` that carries a `delivery` as it treats an `events/subscribe`.
- **Events carry no contents** (R10), so a delivery that reaches the wrong receiver reveals uris, revisions and moments, never what a resource holds.
- **A sync is authorized as a `resources/read`** of each resource it covers (R13, R22), so it returns no resource the principal may not read (R25). An `events/subscribe` SHOULD be checked and an event MAY be, so an event can name a resource its subscriber may not read, by its uri and revisions.
- **Moments show when a timeline changes, never how much.** A moment doesn't count the changes before it (R3), so the step from one moment to the next shows only time passing. `nextFrom` still moves with every change on a timeline (R13 and R14), so it can tell a principal when resources it may not read change. Where that matters, a server SHOULD give the resources that different principals may read timelines of their own. For example, a server that serves several organizations gives each its own timeline. Within one organization, whose members already share a lot of trust, it may keep one timeline, and accept that a member can tell when a ticket they may not read changes. This can't be a "MUST": R1 puts everything a uri-specification covers on one timeline, and principals can differ in what they may read inside one collection (D27).
- **`previousMoment` tells a subscriber nothing more than `nextFrom` does.** It is the moment of an event that subscriber was sent, or a `nextFrom` it could have read (R10). A server that counted a withheld event as sent would tell the subscriber that something it may not read had changed inside its own collection, which R10 forbids.
- **The method carries its `uri` or `uriTemplate` in `Mcp-Name`** (R22), where a gateway or proxy sees it, as core's `resources/read` carries its `uri`.

**On Cloudflare Workers, the platform's egress already does SEP-3415's address check.** SEP-3415 asks a server to reject callback URLs whose address isn't globally routable, at delivery time. With the `global_fetch_strictly_public` flag, a Worker's fetch refuses a name that resolves to a private, loopback, link-local or other special-purpose address with an error of Cloudflare's own, 1016 or 1002, and names built to rebind to a private address reached none. Two ranges, `192.0.0.0/24` and `192.0.2.0/24`, go out and time out. On 2026-11-03, the prototype's webhook POSTs and its fetches of client metadata documents met the same outcome for each of 30 names, so a server on Workers needs no address check of its own for either. Cloudflare's documentation promises none of this, so the prototype's deployed tier measures it again on every run.

## Reference Implementation

[lumenize/resource-webhooks-on-events](https://github.com/lumenize/resource-webhooks-on-events) builds this extension on Cloudflare Workers, without an MCP SDK, and with the spec's `schema.ts` as its only schema. It has two parts, each a Durable Object:

- **A, the server.** It serves tickets and notes, with the strawman's methods for writes, still `resources/create` and `resources/update` as at `80238ac`, and zero-padded counters for moments. R3 no longer allows counters, and the prototype moves to timestamps next. Clients register by Client ID Metadata Document.
- **B, a gateway** in SEP-3415's forward-proxy deployment, which verifies each delivery and passes it to its client over a WebSocket.

A client library, `src/client/copies.ts`, keeps copies by the client's rules: R9, R11, R12, R15, R16, R18, R19, R21 and R23. A serves two layouts in its tests. One puts tickets and notes on one timeline and also lists `{type}/{id}`. The other gives each its own timeline, so closing a ticket closes its note at a moment on each, which breaks R4 on purpose, to test a write that commits once per timeline. The deployed Worker serves the first.

An implementation in an official SDK comes next, since an Extensions Track SEP needs one before review. It will be in the Python SDK, building on [python-sdk#3822](https://github.com/modelcontextprotocol/python-sdk/pull/3822), which adds SEP-3415's poll and webhook delivery to the Python SDK, the delivery this extension's events go out by.

### Tested, and not yet tested

- **505 tests pass,** and a check fails the run unless a passing test names every rule from R1 to R26 but R25. Each new test was mutation-checked: broken code turned it red.
- **Each MUST of SEP-3415's that the prototype uses has a test.**
- **MCP's conformance suite,** `@modelcontextprotocol/conformance` 0.2.0-alpha.12 at revision 2026-07-28, passes against A and against the client, with a baseline that lists the features neither offers, such as prompts.
- **A deployed tier runs on Cloudflare.** Two clients each make an initial sync with a delivery. One closes a ticket, and its own event moves it forward with no call. The other syncs, and gets a merge patch.
- **A refuses `events/poll`,** as R27 asks. It refuses `events/stream` too, since push is designed but not built, along with R12's sync when a stream ends. R28's client that keeps no moment is not built either.
- **Designed, not built:** several writers minting moments at once, subscriptions granted no expiry, R12's catch-up on a `subscriptions/listen` stream and the `deliveryStatus` it cites, uriGlob, access that differs by principal (R25), and a restore from a real backup, whose steps an operator reset takes in the tests (R21).
- **Only the prototype's own client and server have run the extension so far.** The strawman's methods are built for the happy path and a conflicting write.

## Open Questions

IDs follow the order the questions were raised, not the order shown, and a gap is a question answered or withdrawn.

- **Q8. Whether a method other than `events/subscribe` may create an Events subscription.** A sync that carries a `delivery` does (R18, D28). The event stays one that SEP-3415 registers and lists, and its delivery, its handshake and its subscription's lifetime stay that SEP's (D1). What this extension steps around is the separate call to subscribe, which removes the gap between a read and a subscription.
  - (a) Allow it, as this draft does. A gateway that filters by method name then has to look for a `delivery` in a sync (§ *Security Implications*).
  - (b) Keep `events/subscribe` the only way to subscribe. A new client then reads, subscribes and catches up in separate calls, as the earlier draft had it, or an SDK helper makes them.
  - (c) Factor webhook delivery out of SEP-3415, into something both extensions build on, as was raised at the working group's meeting on 2026-11-06.
  - This draft takes (a), and leaves the choice to the working group.
