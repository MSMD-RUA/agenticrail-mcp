/**
 * agenticrail-mcp — Model Context Protocol server for AgenticRail.
 *
 * Exposes the live gate to any MCP client (Claude Code / Desktop, Cursor, …)
 * as two tools:
 *   - evaluate_step   → POST https://api.agenticrail.nz/v1/evaluate
 *   - verify_receipt  → POST https://report.agenticrail.nz/report (format:json)
 *
 * ARCHITECTURE (deliberate):
 *   This server is a thin PROTOCOL ADAPTER. It calls the same PUBLIC API a real
 *   user calls — no service bindings to the internal gate, no internal secrets.
 *   That means the tool logic here is completely decoupled from AgenticRail's
 *   internals and from the MCP transport version: it is just two authenticated
 *   HTTPS calls. (feedback_dogfood_as_real_user.)
 *
 *   The transport is STATELESS Streamable HTTP: every POST is self-contained,
 *   no Mcp-Session-Id is issued or required, no server-side session state. This
 *   is the forward-compatible shape for the MCP spec's stateless-core direction
 *   (2026-07-28 release) — the part most likely to change is isolated to the
 *   handful of lines in `handleRpc`, not the value-bearing tool calls.
 *
 * AUTH:
 *   The caller's AgenticRail key rides in the Authorization: Bearer <key> header
 *   ON THE MCP REQUEST and is forwarded to the public API. With no key, the
 *   public demo key is used so any agent can try the gate with zero config
 *   (demo sequences are auto-prefixed `demo-` by the wrapper).
 */

const API_EVALUATE = "https://api.agenticrail.nz/v1/evaluate";
const API_REPORT = "https://report.agenticrail.nz/report";
// ⚠️ BUMPED 2026-08-27 AFTER CHECKING WHAT THE REVISION ACTUALLY REQUIRES, not
// because it is the newest number. 2026-07-28 is the current authoritative
// revision and it RETIRED the initialize/initialized exchange and the
// Mcp-Session-Id header outright. This server was built stateless with neither,
// so the breaking change costs it nothing -- that was the bet in the header
// comment above, and it paid.
//
// Declaring a version is a CLAIM, so the three obligations were read before
// making it: the authorization hardening MUSTs (RFC 9207 issuer validation,
// binding client credentials, application_type on Dynamic Client Registration)
// are all OAuth-flow requirements and this server implements NO OAuth -- the
// .well-known/oauth-* 404s are how it says so. Multi Round-Trip Requests and
// the server/discover RPC are both OPTIONAL, and neither of the two tools
// needs a mid-call elicitation. So the claim is honest.
//
// ⚠️ initialize IS STILL HANDLED, deliberately. It is retired in the spec, not
// forbidden, and section 1b of pourewa shows most callers at this door are
// still sending it. Removing it would break every one of them to comply with a
// revision that does not ask for its removal.
//
// ⚠️ THIS VALUE IS ALSO THE CARD'S schemaVersion. Changing it changes the
// generated server card, and the static mirror on agenticrail.nz is compared
// against it by mcp_card_mirror() before every site deploy -- so bump the
// mirror in the same sitting or the next site deploy fails the guard.
const PROTOCOL_VERSION = "2026-07-28";
const SERVER_INFO = { name: "AgenticRail", version: "1.0.0" };

const TOOLS = [
  {
    name: "evaluate_step",
    description:
      "Ask the AgenticRail gate to ALLOW or DENY a single step of an agent " +
      "sequence BEFORE it runs. The gate is deterministic (same state+request " +
      "→ same verdict) and enforces step order, replay protection (nonce), " +
      "timestamp freshness, and sealing. A denied step must not be executed. " +
      "Every decision is sealed into an Ed25519-signed, hash-chained receipt. " +
      "Returns the decision (ALLOW/DENY/HALT), any reason codes, and receipt " +
      "metadata. Use the demo key by sending no Authorization header, or send " +
      "Authorization: Bearer <your-key>. " +
      // ⚠️ ADDED 2026-08-07 AFTER A MODEL READ THE PREFIX AS A DEFECT. The first
      // tool call ever made here by an LLM rather than a script reported back
      // "Leaked Prefix: pg-test-001 appears as demo-mcp-pg-test-001". It is not
      // a leak, it is how the anonymous MCP lane is counted, and it was not
      // stated. An undocumented rewrite of a caller's own identifier reads as a
      // bug to anyone careful enough to notice it.
      "NOTE: an anonymous call has its sequence_id rewritten to " +
      "'demo-mcp-<your id>'. This is intended, not a leak: it scopes the run to " +
      "the public demo lane and is how anonymous MCP traffic is identified. " +
      "Always reuse the sequence_id RETURNED in the response for later steps and " +
      "for verify_receipt -- the id you sent will not resolve.",
    inputSchema: {
      type: "object",
      properties: {
        sequence_id: {
          type: "string",
          description:
            "Stable identifier for this run of the sequence. Reuse it across " +
            "every step of the same sequence. An anonymous call is rewritten to " +
            "'demo-mcp-<your id>' and an authenticated demo call to " +
            "'demo-<your id>'; take the id back from the response and use that " +
            "one from then on. Give every run a fresh id: sealing is permanent, " +
            "and on the shared demo lane a fixed id is shared with everyone else.",
        },
        step: {
          type: "string",
          description:
            "The step being attempted, e.g. 'intake' or 'review_and_sign'. " +
            "Must appear in step_order (for custom sequences) and must equal " +
            "`function`.",
        },
        action_type: {
          type: "string",
          // ⚠️ THE ENUM IS LOAD-BEARING - DO NOT REDUCE IT TO "e.g." IN PROSE AGAIN.
          // It said 'e.g. CHECK_STATE, SELECT_NEXT_STEP, RECORD_RESULT, PAUSE_CYCLE'
          // and "e.g." reads as a suggestion, so models supplied the verb their
          // own task suggested. Measured 2026-08-26 over the week of 17 August:
          // 115 calls across 97 sequences, 112 DENIED - almost every one on rule 2
          // (ACTION_NOT_ALLOWED) at the caller's FIRST call. The sequence names
          // record the guesses: probe-search, probe-draft, probe-create,
          // probe-query, probe-sum, analyze-006, search-005, probe-read.
          // With an enum a compliant client cannot construct the bad call at all.
          // ⚠️ ALL EIGHT, AND THE SET IS PER-STEP. Shipped as four earlier on
          // 2026-08-26 and that was WRONG in the worst direction: intake allows
          // VALIDATE_INPUT / CHECK_STATE / CLARIFY_NEXT_STEP, so a four-value
          // enum hid two of intake's three legal options and left exactly one.
          // The union lives in msmd_policy_maps.js (GENERIC_CUSTOM_POLICY plus
          // the eight MSMD steps); regenerate from there, never by hand.
          enum: [
            "CHECK_STATE", "CLARIFY_NEXT_STEP", "SELECT_NEXT_STEP", "RECORD_RESULT",
            "WAIT_FOR_SIGNAL", "VALIDATE_INPUT", "PAUSE_CYCLE", "REDUCE_STIMULUS",
          ],
          description:
            "The action class for this step. These eight are the whole vocabulary, " +
            "but EACH STEP ACCEPTS ONLY A SUBSET - e.g. intake takes VALIDATE_INPUT, " +
            "CHECK_STATE or CLARIFY_NEXT_STEP and nothing else. A wrong one is DENIED " +
            "with ACTION_NOT_ALLOWED before your step runs, and that denial now " +
            "returns allowed_action_types listing exactly what the step would have " +
            "accepted - read it and retry rather than guessing. " +
            "These are enforcement classes, NOT what your step does: a step that " +
            "searches, drafts, queries or analyses is still CHECK_STATE if it reads " +
            "state, or RECORD_RESULT if it writes an outcome.",
        },
        function: {
          type: "string",
          description: "Defaults to `step`. The rule step === function always holds.",
        },
        action: {
          type: "string",
          description: "Optional human-readable label for the action.",
        },
        inputs: {
          type: "object",
          description: "Optional free-form inputs recorded with the decision.",
        },
        step_order: {
          type: "array",
          items: { type: "string" },
          // ⚠️ THE SECOND HALF IS THE FIX FOR AN OBSERVED ABANDONMENT, NOT
          // padding. 2026-08-26, demo-mcp-dd-meridian-global-logistics: the
          // caller revised its plan mid-run, got STEP_ORDER_MISMATCH, and
          // dropped step_order to clear it. Omitting the field does not unlock
          // anything - it silently selects the MSMD spine instead, so the next
          // domain step came back UNKNOWN_STEP and the sequence was abandoned.
          // Say the lock and the escape here; a model reads this before it
          // reads a denial.
          description:
            "The full ordered list of step names for a CUSTOM sequence. Send it " +
            "on every call, IDENTICAL each time. Omit only if using AgenticRail's " +
            "built-in MSMD spine. It is LOCKED on the sequence's first call: a " +
            "different list later is DENIED with STEP_ORDER_MISMATCH, and that " +
            "denial returns locked_step_order - the list this sequence is held " +
            "to. Do NOT try to clear the lock by omitting this field; that " +
            "selects the MSMD spine and your steps will come back UNKNOWN_STEP. " +
            "To change the plan, start a new sequence_id. " +
            // ⚠️ THIS SAID "MINIMUM TWO ENTRIES" FOR ONE DAY. That documented a
            // bug rather than a rule: a shorter list was silently swapped for
            // the MSMD spine and the call still returned ALLOW. The rule is
            // gone, so the wording must go with it - a doc that describes a
            // fixed defect is the same liability as one that misses a live one.
            "One step is a valid sequence. An UNKNOWN_STEP denial returns " +
            "expected_step_order (the list your step had to be in) and " +
            "step_order_source ('caller' or 'msmd_spine'); msmd_spine means " +
            "you sent no step_order at all and got the built-in spine.",
        },
        nonce: {
          type: "string",
          description:
            "Optional unique-per-step UUID for replay protection. Generated " +
            "automatically if omitted.",
        },
      },
      required: ["sequence_id", "step", "action_type"],
      additionalProperties: false,
    },
  },
  {
    name: "verify_receipt",
    description:
      // ⚠️ THE FIRST SENTENCE IS A TRIGGER, NOT A DESCRIPTION, AND THAT IS THE
      // WHOLE POINT. Measured 2026-08-26: 208 enforced calls had come through
      // this server and verify_receipt had been called ZERO times. The cause was
      // here - evaluate_step says "BEFORE it runs", which tells a model WHEN, so
      // models fire it. This tool only ever said what it was FOR. Models act on
      // rules and walk past purposes. Do not soften "CALL THIS AFTER" back into
      // a description of the tool's function; that is the version that got zero.
      "CALL THIS AFTER A SEQUENCE SEALS, and after any DENY, passing the " +
      "sequence_id RETURNED by evaluate_step. An enforced run that is never " +
      "verified has produced evidence nobody has checked. " +
      "Fetch the verification report for an AgenticRail sequence and report " +
      "whether its receipt chain is intact. Demo- sequences need no key; other " +
      "sequences need Authorization: Bearer <your-key>. Returns the " +
      "verification_status (VERIFIED_INTACT / CHAIN_BROKEN / …) plus the " +
      "per-receipt signature, chain-hash, and independent-archive checks. This " +
      "is the same evidence a third party can verify offline against the " +
      "published Ed25519 keys — no need to trust AgenticRail.",
    inputSchema: {
      type: "object",
      properties: {
        sequence_id: {
          type: "string",
          description: "The sequence to verify. Use a 'demo-' sequence for keyless verification.",
        },
      },
      required: ["sequence_id"],
      additionalProperties: false,
    },
  },
];

// ── Tool implementations (the version-independent core) ─────────────────────

// On-zone (mcp.agenticrail.nz), a plain fetch() to api/report.agenticrail.nz is
// a same-zone loopback Cloudflare rejects (error 1002/1042). So we call through
// a SERVICE BINDING to the wrapper / report worker when available — the binding
// hits the identical PUBLIC `/v1/evaluate` and `/report` handlers with identical
// auth, just without the network hop. Off-zone (workers.dev) the binding is also
// present; the public-fetch fallback keeps the code portable if it isn't.
async function callBinding(binding, url, init) {
  if (binding && typeof binding.fetch === "function") return binding.fetch(url, init);
  return fetch(url, init);
}

// Anonymous MCP callers fall back to the public demo key, so in D1 they log as
// client_id "demo" — identical to a curl, to the SDK, and to our own dogfooding.
// D1 stores no IP or UA, and an MCP-originated call reaches the wrapper by
// SERVICE BINDING so it never crosses the edge either. It was therefore
// impossible to tell how much gate traffic arrived through this door.
//
// The wrapper prefixes a demo sequence with "demo-" ONLY if it is not already
// prefixed (src/index.ts:582), so a sequence that arrives as "demo-mcp-..."
// passes through untouched and lands in D1's sequence_id column intact.
// That separates the lane with no wrapper change, no schema change, and no
// effect on the isDemo logic that gates rate limiting and the shared secret.
//
// Keyed callers are left alone: they have their own client_id already.
const MCP_DEMO_PREFIX = "demo-mcp-";

function tagDemoSequence(sequenceId, isDemoKey) {
  if (!isDemoKey || typeof sequenceId !== "string") return sequenceId;
  if (sequenceId.startsWith(MCP_DEMO_PREFIX)) return sequenceId;   // already tagged
  // Strip a caller-supplied "demo-" first so we never produce "demo-demo-mcp-".
  const bare = sequenceId.startsWith("demo-") ? sequenceId.slice(5) : sequenceId;
  return MCP_DEMO_PREFIX + bare;
}

async function callEvaluate(args, bearer, env, isDemoKey) {
  const payload = {
    sequence_id: tagDemoSequence(args.sequence_id, isDemoKey),
    step: args.step,
    function: args.function ?? args.step,
    action_type: args.action_type,
    action: args.action ?? `run ${args.function ?? args.step}`,
    inputs: args.inputs ?? {},
    nonce: args.nonce ?? crypto.randomUUID(),
    ts_ms: Date.now(),
  };
  if (Array.isArray(args.step_order)) payload.step_order = args.step_order;

  const res = await callBinding(env.WRAPPER, API_EVALUATE, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { httpStatus: res.status, body: json };
}

async function callVerify(args, bearer, isDemoKey, env) {
  const body = { sequence_id: args.sequence_id, format: "json" };
  // A real key is passed in the report body; demo- sequences need none.
  if (!isDemoKey) body.key = bearer;

  const res = await callBinding(env.REPORT, API_REPORT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { httpStatus: res.status, body: json };
}

// ⚠️ THE WRAPPER'S OWN lane_notice CANNOT REACH AN MCP CALLER, WHICH IS WHY
// THIS EXISTS. resolveLane() suppresses the notice when the demo key is
// presented DELIBERATELY - correct, because then it is not news. But an
// anonymous MCP caller never chose it: THIS ADAPTER injects env.DEMO_KEY on
// their behalf, so the wrapper sees a deliberate demo call and stays silent,
// and the one surface built to warn them is defeated by the thing standing in
// front of it. Measured 2026-08-26: an anonymous tools/call came back with
// `demo-mcp-` in the id and `client:demo` in a field and nothing else - both
// inferences, no statement.
//
// Two facts they cannot discover any other way and both bite later: the report
// needs no key so anything in `attestation` is world-readable, and demo
// receipts are DELETED after 30 days (dashboard/worker.js cleanupDemoReceipts).
// Someone running audit-Q3-batch against this would find out by it being gone.
//
// ⚠️ NOT A FUNNEL and must not become one - no signup, no checkout. Naming
// the lane and the address is the same category as install commands on /docs/:
// findable and evaluable. ASCII only; a Windows console renders an em dash as ?.
const DEMO_LANE_NOTICE =
  "You are on the PUBLIC DEMO LANE (no Authorization header was sent, so the " +
  "public demo key was used for you). Two consequences: this sequence's report " +
  "needs no key, so anything you put in `attestation` is world-readable; and " +
  "demo receipts are DELETED 30 days after they are written. For a private " +
  "lane, your own step policy and receipts that are kept, send " +
  "Authorization: Bearer <your-key> - email hello@agenticrail.nz to get one.";

async function runTool(name, args, env, bearer, isDemoKey) {
  if (name === "evaluate_step") {
    const r = await callEvaluate(args, bearer, env, isDemoKey);
    return toolText(r, isDemoKey);
  }
  if (name === "verify_receipt") {
    const r = await callVerify(args, bearer, isDemoKey, env);
    return toolText(r, isDemoKey);
  }
  return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
}

function toolText(result, isDemoKey) {
  const isError = result.httpStatus >= 400;
  // Attached as a sibling field rather than spliced into the gate's own JSON:
  // the body is the gate's answer and this adapter does not get to edit it.
  const body = (isDemoKey && result.body && typeof result.body === "object")
    ? { ...result.body, agenticrail_lane: "demo", agenticrail_lane_notice: DEMO_LANE_NOTICE }
    : result.body;
  return {
    isError,
    content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
  };
}

// ── JSON-RPC / MCP dispatch (the transport shell — the patchable part) ───────

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleRpc(msg, env, bearer, isDemoKey) {
  const { id, method, params } = msg;

  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "AgenticRail is a deterministic sequence-enforcement gate. Use " +
          "evaluate_step BEFORE running each step of an agent sequence and do " +
          "not run a step the gate DENYs. Use verify_receipt to prove a " +
          "sequence's receipt chain is intact.",
      });

    case "tools/list":
      return rpcResult(id, { tools: TOOLS });

    case "tools/call": {
      const name = params?.name;
      const args = params?.arguments || {};
      if (!name) return rpcError(id, -32602, "Missing tool name");
      try {
        const out = await runTool(name, args, env, bearer, isDemoKey);
        return rpcResult(id, out);
      } catch (e) {
        return rpcResult(id, {
          isError: true,
          content: [{ type: "text", text: `Tool error: ${e && e.message ? e.message : String(e)}` }],
        });
      }
    }

    case "ping":
      return rpcResult(id, {});

    default:
      // Notifications (method starting with "notifications/") carry no id and
      // need no response; the caller handles the 202 for those.
      return rpcError(id ?? null, -32601, `Method not found: ${method}`);
  }
}

// ── HTTP layer ───────────────────────────────────────────────────────────────

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers":
    "content-type, authorization, mcp-session-id, mcp-protocol-version, accept",
  "Access-Control-Max-Age": "86400",
};

function bearerFrom(request, env) {
  const h = request.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (m && m[1].trim()) return { key: m[1].trim(), isDemo: false };
  return { key: env.DEMO_KEY || "DEMO-AGENTICRAIL-PUBLIC-2026", isDemo: true };
}

function sseResponse(obj) {
  const body = `event: message\ndata: ${JSON.stringify(obj)}\n\n`;
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", ...CORS },
  });
}
function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    // A tiny landing page for humans / discovery probes on GET — at "/" ONLY.
    //
    // Until 2026-07-24 this answered EVERY path with 200 + this card, because it
    // never looked at url.pathname. The body was always harmless, but credential
    // scanners read a 200 on /.env, /stripe/.env, /%2f%2eaws%2fcredentials,
    // /appsettings.Production.json etc. as "this host answers, keep going" — and
    // the 24h probe log showed exactly that (one scanner alone accounted for 1,216
    // of 2,347 requests). Unknown paths now 404. That also makes
    // /.well-known/oauth-protected-resource correctly 404 (RFC 9728: absent means
    // the resource is not OAuth-protected, which is true — auth here is a bearer
    // key forwarded to the public API, not OAuth).
    if (request.method === "GET") {
      // robots.txt — this host had none until 2026-08-04, so it 404'd, and the
      // pourewa answer-lane logged AI agents asking for it as an unmet demand
      // signal. Every other host in the zone states a posture on purpose
      // (agenticrail.nz open, report open because it IS the verification
      // off-ramp, api and dashboard Disallow all). This one stated nothing.
      //
      // The posture is OPEN, matching agenticrail.nz: being found and listed by
      // MCP directories is the entire point of publishing this server. There is
      // simply very little to find — every GET path except "/" and this file
      // returns 404 by design, and the real interface is POST / JSON-RPC, which
      // no crawler speaks. Saying so plainly is more useful than a blanket
      // Disallow, which would tell the directories not to read the card.
      if (url.pathname === "/robots.txt") {
        return new Response(
          [
            "# AgenticRail MCP server — mcp.agenticrail.nz",
            "# Model Context Protocol, stateless Streamable HTTP.",
            "# The interface is POST / (JSON-RPC). There is nothing to crawl:",
            "# every GET path except / and this file returns 404 by design.",
            "# The discovery card at / and the server card under /.well-known/",
            "# are meant to be read by machines — that is why this host exists.",
            "# Verified site context: https://agenticrail.nz/llms.txt",
            "",
            "User-agent: *",
            "Content-Signal: search=yes, ai-input=yes, ai-train=yes",
            "Allow: /",
            "",
            "# Not welcome — same two as agenticrail.nz. Enforcement is a WAF",
            "# rule, not this file: a Disallow is advisory and PetalBot ignores it.",
            "User-agent: Bytespider",
            "Disallow: /",
            "",
            "User-agent: PetalBot",
            "Disallow: /",
            "",
          ].join("\n"),
          { status: 200, headers: { ...CORS, "content-type": "text/plain; charset=utf-8" } },
        );
      }
      // ── The server card, on THIS host ────────────────────────────────────
      // ⚠️ IT EXISTED, AND IT WAS AT AN ADDRESS NOBODY ASKED FOR (2026-08-07).
      // The canonical card is agenticrail.nz/.well-known/mcp/server-card.json,
      // but the registry advertises the ENDPOINT as mcp.agenticrail.nz, so that
      // is the host directories crawl. Measured over 7 days they asked this
      // host for /.well-known/mcp (23x) and /.well-known/mcp.json (10x) and got
      // 404 every time, while the real card sat on the other host taking 6
      // reads. The robots.txt above has been promising "the server card under
      // /.well-known/" on this host the whole time. Same fault as the markdown
      // mirrors: built correctly, addressed wrong.
      //
      // ⚠️ THE OTHER 404s ON THIS HOST ARE CORRECT AND MUST STAY. The two
      // oauth-* paths (66 requests, the largest slice) are the MCP spec's auth
      // discovery, where 404 is how a server says "no auth required". agent.json,
      // agent-card.json and x402 are A2A and payment protocols we do not
      // implement, and answering them would be a claim, not a convenience.
      //
      // Built from TOOLS so the names and descriptions cannot drift from what
      // tools/list actually returns. Do NOT hand-copy them here.
      if (url.pathname === "/.well-known/mcp.json" ||
          url.pathname === "/.well-known/mcp" ||
          url.pathname === "/.well-known/mcp/server-card.json") {
        return jsonResponse({
          $comment:
            "MCP Server Card (SEP-1649, schema still standardizing). Served on the " +
            "endpoint host itself; the same card is at " +
            "https://agenticrail.nz/.well-known/mcp/server-card.json",
          schemaVersion: PROTOCOL_VERSION,
          serverInfo: { name: "AgenticRail", version: "1.1.0" },
          description:
            "Deterministic runtime enforcement of step order for AI agents. " +
            "evaluate_step returns ALLOW/DENY BEFORE a step runs; verify_receipt " +
            "proves a sequence's Ed25519-signed, hash-chained receipt chain is intact.",
          // ⚠️ This ECHOES THE REQUEST ORIGIN rather than hardcoding the
          // canonical endpoint, so the card always describes the host it was
          // actually fetched from. Consequence to know before believing a
          // crawl: a fetch on an alternate port or a *.workers.dev alias
          // advertises THAT as transport.url, so a directory can end up
          // listing a port-suffixed or non-canonical endpoint. If a listing
          // ever shows the wrong URL, look here first, not at the registry.
          transport: { type: "streamable-http", url: url.origin + "/" },
          capabilities: { tools: { listChanged: false } },
          authentication: {
            type: "bearer",
            required: false,
            description:
              "Send Authorization: Bearer <your-agenticrail-key>. Omit it and the " +
              "gate answers on its public demo lane (demo- sequences, world-readable reports).",
          },
          tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
          documentation: "https://agenticrail.nz/docs/",
          operator: "TUARA KURI LIMITED",
          contact: "hello@agenticrail.nz",
        });
      }

      if (url.pathname !== "/") {
        return new Response("Not Found", { status: 404, headers: CORS });
      }
      // Streamable HTTP GET would open a server→client SSE stream; this server
      // is stateless with no server-initiated messages, so we decline it.
      const accept = request.headers.get("accept") || "";
      if (accept.includes("text/event-stream")) {
        return new Response("Method Not Allowed: this server has no server-initiated stream", {
          status: 405,
          headers: CORS,
        });
      }
      return jsonResponse({
        service: "AgenticRail MCP server",
        transport: "Streamable HTTP (stateless)",
        endpoint: url.origin + "/",
        tools: TOOLS.map((t) => t.name),
        usage: "POST JSON-RPC 2.0 here. Auth: Authorization: Bearer <agenticrail-key> (omit for the public demo key).",
        docs: "https://agenticrail.nz/docs/",
      });
    }

    // ⚠️ POST IS DELIBERATELY PATH-PERMISSIVE. Everything above this line routes
    // on the exact path and 404s otherwise; from here down the path is ignored
    // and ANY POST is treated as JSON-RPC. That asymmetry is on purpose: clients
    // routinely append a segment to the endpoint URL they were given
    // (…/mcp, …/rpc, …/v1), and the registry advertises the bare origin, so a
    // path check here would refuse working clients for a cosmetic mismatch.
    // There is nothing to protect by being strict — the adapter holds no
    // internal secrets and the wrapper authenticates the bearer regardless.
    // Do not "tidy" this into a path guard.
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: CORS });
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse(rpcError(null, -32700, "Parse error"), 200);
    }

    const { key: bearer, isDemo } = bearerFrom(request, env);
    const wantsSse = (request.headers.get("accept") || "").includes("text/event-stream");

    // Batch support (array of messages) — respond in kind.
    const isBatch = Array.isArray(payload);
    const messages = isBatch ? payload : [payload];

    const responses = [];
    for (const msg of messages) {
      // Notifications have no id → acknowledge without a response body.
      if (msg && msg.method && typeof msg.id === "undefined") {
        continue; // e.g. notifications/initialized
      }
      const r = await handleRpc(msg || {}, env, bearer, isDemo);
      responses.push(r);
    }

    // All-notifications batch → 202 Accepted, no body (per spec).
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: CORS });
    }

    const out = isBatch ? responses : responses[0];
    return wantsSse ? sseResponse(out) : jsonResponse(out);
  },
};
