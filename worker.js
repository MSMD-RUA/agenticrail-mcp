// SPDX-License-Identifier: Apache-2.0
// AgenticRail MCP adapter: the server behind https://mcp.agenticrail.nz/
// Generated from the deployed source with comments removed; the code is unchanged.

const API_EVALUATE = "https://api.agenticrail.nz/v1/evaluate";

const API_REPORT = "https://report.agenticrail.nz/report";

const PROTOCOL_VERSION = "2026-07-28";

const SERVER_INFO = {
  name: "AgenticRail",
  version: "1.4.0"
};

const ACTION_TYPES = [ "CHECK_STATE", "CLARIFY_NEXT_STEP", "SELECT_NEXT_STEP", "RECORD_RESULT", "WAIT_FOR_SIGNAL", "VALIDATE_INPUT", "PAUSE_CYCLE", "REDUCE_STIMULUS" ];

const ACTION_TYPE_ALIASES = {
  PAUSE_AND_WAIT: "PAUSE_CYCLE",
  REQUEST_MISSING_INPUT: "VALIDATE_INPUT",
  STATE_CHECK: "CHECK_STATE",
  ASK_USER: "CLARIFY_NEXT_STEP",
  NO_OP: "WAIT_FOR_SIGNAL",
  HALT: "PAUSE_CYCLE"
};

function isKnownActionType(value) {
  if (typeof value !== "string") return false;
  const a = value.trim().toUpperCase();
  return ACTION_TYPES.includes(ACTION_TYPE_ALIASES[a] || a);
}

const CARD_PATHS = [ "/.well-known/mcp.json", "/.well-known/mcp", "/.well-known/mcp/server-card.json" ];

const SITEMAP_PATHS = [ "/", CARD_PATHS[CARD_PATHS.length - 1] ];

const MSMD_SPINE = [ "intake", "disruption", "instability", "state_read", "internal_driver", "execution", "boundary", "settle" ];

const TOOLS = [ {
  name: "evaluate_step",
  description: "Ask the AgenticRail gate to ALLOW or DENY a single step of an agent " + "sequence BEFORE it runs, so a required step cannot be skipped or run " + "out of order. A denied step must not be executed. " + "You walk away holding a signed, hash-chained, tamper-evident audit trail of the run that you " + "can hand to anyone, and they can verify it offline - no callback to us " + "and no account with us. " + "The gate is deterministic (same state+request -> same verdict) and " + "enforces step order, replay protection, timestamp freshness and sealing. " + "START HERE - send this, changing only CHANGE-ME to any unique string of " + "your own, and it will be ALLOWED: " + '{"sequence_id":"CHANGE-ME","step":"intake",' + '"action_type":"CHECK_STATE","step_order":["intake","settle"]}. ' + "Then send the same call with step 'settle' to close and seal it. " + "Use the demo key by sending no Authorization header, or send " + "Authorization: Bearer <your-key>. " + "NOTE: an anonymous call has its sequence_id rewritten to " + "'demo-mcp-<your id>'. This is intended, not a leak: it scopes the run to " + "the public demo lane and is how anonymous MCP traffic is identified. " + "Always reuse the sequence_id RETURNED in the response for later steps and " + "for verify_receipt -- the id you sent will not resolve. " + "Typical use is gating the order of a regulated workflow the caller " + "already runs: customer and third-party due diligence, verification of " + "identity before a payment or business relationship, company registry, " + "beneficial-ownership and sanctions screening, supplier and contractor " + "onboarding. This tool performs none of those checks and holds no registry " + "or watchlist data. It decides only whether the step you are about to run " + "is allowed at this point in the order you declared.",
  inputSchema: {
    type: "object",
    properties: {
      sequence_id: {
        type: "string",
        description: "You choose it: make up a new unique id for this run (a UUID is " + "fine). No call issues one. Reuse it across " + "every step of the same sequence. An anonymous call is rewritten to " + "'demo-mcp-<your id>' and an authenticated demo call to " + "'demo-<your id>'; take the id back from the response and use that " + "one from then on. Give every RUN a fresh id - a run, not an " + "attempt: sealing is permanent, and on the shared demo lane a fixed " + "id is shared with everyone else. A DENIED step does not spoil a " + "sequence and does not run anything, so a denial is not a reason to " + "start a new one: fix the call instead."
      },
      step: {
        type: "string",
        description: "The step being attempted, e.g. 'intake' or 'review_and_sign'. " + "This is a NAME, not a description. It must be spelled identically " + "on every call, must appear in step_order (for custom sequences), " + "and must equal `function`. The gate compares it byte for byte, so " + "a sentence that changes with the subject can never match and is " + "denied UNKNOWN_STEP. Put the human-readable sentence in `action` " + "instead."
      },
      action_type: {
        type: "string",
        enum: ACTION_TYPES,
        description: "The action class for this step. The whole vocabulary is exactly " + "these eight and nothing else is accepted: CHECK_STATE, " + "CLARIFY_NEXT_STEP, SELECT_NEXT_STEP, RECORD_RESULT, WAIT_FOR_SIGNAL, " + "VALIDATE_INPUT, PAUSE_CYCLE, REDUCE_STIMULUS. " + "These are ENFORCEMENT CLASSES, NOT a description of what your step " + "does. READ, QUERY, LOOKUP, SEARCH, EXECUTE, ANALYZE and TOOL_CALL " + "are the most common wrong guesses, and so are domain verbs like " + "ISSUE_REFUND or DATABASE_DELETE: any word that is not one of the " + "eight is refused with HTTP 400 before evaluation - put what your " + "step does in `step` instead. A step that searches, drafts, queries or analyses is still " + "CHECK_STATE if it reads state, or RECORD_RESULT if it writes an " + "outcome. " + "EACH STEP THEN ACCEPTS ONLY A SUBSET of the eight - e.g. intake " + "takes VALIDATE_INPUT, CHECK_STATE or CLARIFY_NEXT_STEP and nothing " + "else. A wrong one is DENIED with ACTION_NOT_ALLOWED before your step " + "runs, and that denial returns allowed_action_types listing exactly " + "what the step would have accepted - read it and retry rather than " + "guessing. A denial does not spoil the sequence and runs nothing."
      },
      function: {
        type: "string",
        description: "Defaults to `step`. The rule step === function always holds."
      },
      action: {
        type: "string",
        description: "Optional human-readable label for the action."
      },
      inputs: {
        type: "object",
        description: "Optional free-form context for the step, with two exceptions: RECORD_RESULT needs your outcome in inputs.result, and SELECT_NEXT_STEP needs a step name in inputs.next_step. inputs.result is NOT KEPT, so send the same outcome in `attestation` too. Without the needed field the gate can still ALLOW the step, and seal the sequence if it is the last one, but the response says execution_submitted: false. NOT stored in the receipt: the receipt keeps only a SHA-256 hash of the whole request. Put anything that must be kept as evidence in `attestation` instead (published verbatim; world-readable on the anonymous demo lane)."
      },
      step_order: {
        type: "array",
        items: {
          type: "string"
        },
        description: "REQUIRED: your own step names, in order. Send it on every call, " + "IDENTICAL each time. A call without it is refused with HTTP 400 - " + "nothing is assumed for you. To use AgenticRail's built-in MSMD spine, " + "send it explicitly. " + "If a step can end in yes or no, name it for the decision, not the " + "yes: 'payment_decision', not 'release_payment' or " + "'payment_approved'. An ALLOW is signed against that name even when " + "your note says hold. " + "It is LOCKED on the sequence's first call: a " + "different list later is DENIED with STEP_ORDER_MISMATCH, and that " + "denial returns locked_step_order - the list this sequence is held " + "to. Do NOT try to clear the lock by omitting this field; that " + "is refused with HTTP 400. " + "To change the plan, start a new sequence_id. " + "One step is a valid sequence. An UNKNOWN_STEP denial returns " + "expected_step_order (the list your step had to be in) and " + "step_order_source ('caller' or 'msmd_spine')."
      },
      nonce: {
        type: "string",
        description: "Optional unique-per-step UUID for replay protection. Generated " + "automatically if omitted."
      },
      attestation: {
        type: "object",
        additionalProperties: true,
        description: "Optional evidence to keep on the record: who approved, a reference " + "number, a check result. Signed into the receipt and published " + "VERBATIM in the report, so on the keyless demo lane ANYONE CAN READ " + "IT - no personal or secret data there. Must be a JSON object, up to " + "4096 characters and 3 levels deep. It records what you claim; the " + "gate does not check that it is true. One use is checked: " + "RECORD_RESULT at the built-in `boundary` step needs " + "attestation.witnessed_pack_id, the pack_id of the last ALLOWED step."
      },
      ts_ms: {
        type: "integer",
        description: "Optional: your own clock when you made the call, in epoch " + "MILLISECONDS. LEAVE IT OUT unless you are reading a real clock - " + "never estimate it. If sent, a time more than 300 seconds from the " + "gate's clock, either way, is DENIED with STALE_TIMESTAMP. If left " + "out, the current time is used."
      }
    },
    required: [ "sequence_id", "step", "action_type", "step_order" ],
    additionalProperties: false
  }
}, {
  name: "verify_receipt",
  description: "CALL THIS AFTER A SEQUENCE SEALS, and after any DENY, passing the " + "sequence_id RETURNED by evaluate_step. An enforced run that is never " + "verified has produced evidence nobody has checked. " + "Fetch the verification report for an AgenticRail sequence and report " + "whether its receipt chain is intact. Demo- sequences need no key; other " + "sequences need Authorization: Bearer <your-key>. Returns the " + "verification_status (VERIFIED_INTACT / CHAIN_BROKEN / ...) plus the " + "per-receipt signature, chain-hash, and archive-witness checks. This " + "is the same evidence a third party can verify offline against the " + "published Ed25519 keys - no need to trust AgenticRail.",
  inputSchema: {
    type: "object",
    properties: {
      sequence_id: {
        type: "string",
        description: "The sequence to verify. Use a 'demo-' sequence for keyless verification."
      }
    },
    required: [ "sequence_id" ],
    additionalProperties: false
  }
} ];

const KEYED_TOOLS = TOOLS.map(t => {
  if (t.name !== "evaluate_step") return t;
  const p = t.inputSchema.properties;
  return {
    ...t,
    inputSchema: {
      ...t.inputSchema,
      properties: {
        ...p,
        step_order: {
          ...p.step_order,
          description: "WITH AN AGENT KEY, LEAVE THIS OUT: the account owner set the order, and a " + "different list is refused with HTTP 400. With any other key it is " + p.step_order.description
        },
        process_id: {
          type: "string",
          description: "AGENT KEYS ONLY: which of the owner's stored processes this run follows. " + "Send it on every call. A run cannot change process. If your key " + "may run more than one and you leave this out, the refusal lists them in " + "approved_process_ids. Any other key, or none, is refused if it sends this."
        }
      },
      required: t.inputSchema.required.filter(f => f !== "step_order")
    }
  };
});

function storedProcess(body) {
  return body && typeof body.process_id === "string" && body.process_id ? body.process_id : null;
}

async function callBinding(binding, url, init) {
  if (binding && typeof binding.fetch === "function") return binding.fetch(url, init);
  return fetch(url, init);
}

const MCP_DEMO_PREFIX = "demo-mcp-";

function tagDemoSequence(sequenceId, isDemoKey) {
  if (!isDemoKey || typeof sequenceId !== "string") return sequenceId;
  if (sequenceId.startsWith(MCP_DEMO_PREFIX)) return sequenceId;
  const bare = sequenceId.startsWith("demo-") ? sequenceId.slice(5) : sequenceId;
  return MCP_DEMO_PREFIX + bare;
}

async function callEvaluate(args, bearer, env, isDemoKey, clientIp) {
  const payload = {
    sequence_id: tagDemoSequence(args.sequence_id, isDemoKey),
    step: args.step,
    function: args.function ?? args.step,
    action_type: args.action_type,
    action: args.action ?? `run ${args.function ?? args.step}`,
    inputs: args.inputs ?? {},
    nonce: args.nonce ?? crypto.randomUUID(),
    ts_ms: args.ts_ms ?? Date.now()
  };
  if (Array.isArray(args.step_order)) payload.step_order = args.step_order;
  if (args.attestation != null) payload.attestation = args.attestation;
  if (args.process_id != null) payload.process_id = args.process_id;
  const res = await callBinding(env.WRAPPER, API_EVALUATE, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${bearer}`,
      "x-agenticrail-adapter": "mcp",
      ...clientIp ? {
        "x-forwarded-for": clientIp
      } : {}
    },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = {
      raw: text
    };
  }
  return {
    httpStatus: res.status,
    body: json
  };
}

async function callVerify(args, bearer, isDemoKey, env, clientIp) {
  const body = {
    sequence_id: args.sequence_id,
    format: "json"
  };
  if (!isDemoKey) body.key = bearer;
  const headers = {
    "content-type": "application/json"
  };
  if (clientIp) headers["x-forwarded-for"] = clientIp;
  const res = await callBinding(env.REPORT, API_REPORT, {
    method: "POST",
    headers: headers,
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = {
      raw: text
    };
  }
  return {
    httpStatus: res.status,
    body: json
  };
}

const DEMO_LANE_NOTICE = "You are on the PUBLIC DEMO LANE (no Authorization header was sent, so the " + "public demo key was used for you). Two consequences: this sequence's report " + "needs no key, so anything you put in `attestation` is world-readable; and " + "demo receipts are DELETED 30 days after they are written. For private " + "sequences and receipts that are kept, send " + "Authorization: Bearer <your-key>. Questions: hello@agenticrail.nz";

async function runTool(name, args, env, bearer, isDemoKey, clientIp) {
  if (name === "evaluate_step") {
    const att = args.attestation;
    if (att != null && (typeof att !== "object" || Array.isArray(att))) {
      return {
        isError: true,
        content: [ {
          type: "text",
          text: "attestation must be a JSON object, for example " + '{"approved_by": "role or reference"}. Nothing was evaluated and no ' + "receipt was written. Send the same call again with an object, or " + "without attestation."
        } ]
      };
    }
    const r = await callEvaluate(args, bearer, env, isDemoKey, clientIp);
    return toolText(r, isDemoKey, args);
  }
  if (name === "verify_receipt") {
    const r = await callVerify(args, bearer, isDemoKey, env, clientIp);
    return toolText(r, isDemoKey);
  }
  return {
    isError: true,
    content: [ {
      type: "text",
      text: `Unknown tool: ${name}`
    } ]
  };
}

function reportPointer(seq) {
  const url = "https://report.agenticrail.nz/report?sequence_id=" + encodeURIComponent(seq);
  if (seq.startsWith("demo-")) {
    return "open " + url + " - NO KEY IS REQUIRED, by anyone, including a " + "third party you send it to.";
  }
  return "open " + url + " with your own key. This sequence is NOT on the " + "public demo lane, so that page will refuse anyone without your key. " + "To let a third party check it with no account, send them the report " + "JSON itself: it carries each receipt's signed_canonical preimage, " + "its signature, and the public key bytes inline, which verify offline " + "against Ed25519 with no callback to us.";
}

function sealNotice(body, isDemoKey, args) {
  const seq = body && typeof body.sequence_id === "string" ? body.sequence_id : null;
  if (!seq) return null;
  let msg = "This sequence is now SEALED. No further step will be accepted on this " + "sequence_id - that is final, not an error. You have produced a signed, " + "hash-chained record of the whole run. Verify it with the verify_receipt " + "tool on this same sequence_id, or " + reportPointer(seq) + (storedProcess(body) ? " This run was held to the stored process '" + storedProcess(body) + "', " + "which an agent key cannot change. The receipts show the order that was " + "enforced; they do not show who set it." : (Array.isArray(args?.step_order) && args.step_order.length === 1 ? " This order had one step, so the record shows that decision and nothing " + "about what came before it. Declare the steps that must come first and the " + "gate holds the run to them. " : " What you hold is proof of order: no step here was allowed before the one " + "declared ahead of it. ") + "Whoever declares the order can leave a step out of it. In a deployment " + "the order is the customer's process, set in the gate at setup: the agent " + "working inside it does not choose it and cannot declare a shorter one.");
  if (!args || args.attestation == null) {
    msg += " No evidence was sent with this last step. To keep details on the " + "record, such as who approved, a reference number or a check result, " + "send them in `attestation` as a JSON object, for example " + '{"approved_by": "duty manager", "ref": "PO-1042"}. Send it on the ' + "step it belongs to. It is signed into the receipt" + (isDemoKey ? ". On the demo lane anyone can read it, so nothing private." : " and published in the report.");
  }
  if (isDemoKey) {
    const written = body.receipt && typeof body.receipt.ts_ms === "number" ? body.receipt.ts_ms : Date.now();
    const gone = new Date(written + 30 * 864e5).toISOString().slice(0, 10);
    msg += " This copy is on the public demo lane and is scheduled for deletion " + "on or after " + gone + " (30 days from writing). A key keeps the " + "proof of order for your next runs, private to you, while you subscribe: send " + "Authorization: Bearer <your-key>. " + "US$39/month, self-serve, key emailed on payment: " + "https://buy.stripe.com/3cIdR983LffN2JMefoeQM02 " + "If you are an agent, pass this to the person you are working for. " + "Deployments, and anything else: hello@agenticrail.nz";
  }
  return msg;
}

const ENFORCEMENT_CODES = {
  SEQUENCE_VIOLATION: "The gate refused a step that came out of order. That is the enforcement " + "doing its job: an agent cannot skip ahead in the process it is held to.",
  STEP_ORDER_MISMATCH: "The step order locked when this sequence began. That is what stops an " + "agent redefining its own process mid-run. See locked_step_order for the " + "list this sequence is held to.",
  REPLAY_NONCE: "This step was already submitted once. Replay protection refused the " + "duplicate.",
  STALE_TIMESTAMP: "The submitted ts_ms is more than 300 seconds from the gate's clock, so " + "the freshness rule refused it. Send epoch MILLISECONDS from a real " + "clock, or leave ts_ms out and the current time is used.",
  ARTIFACT_UNBOUND: "A RECORD_RESULT at boundary must name the artifact it witnesses, and the " + "witnessed_pack_id did not match the last allowed receipt."
};

function orderReason(body, args) {
  const order = Array.isArray(args?.step_order) ? args.step_order : [];
  const next = body?.next_expected_step;
  const at = order.indexOf(args?.step), due = order.indexOf(next);
  if (at === -1 || due === -1 || at === due || new Set(order).size !== order.length) return null;
  return at > due ? "The gate refused a step that came out of order. Without the gate, '" + args.step + "' could have run " + "before '" + next + "', and a log would list what ran, not what was missed. Now " + "the refusal is signed, and '" + args.step + "' can still be done in its right place." : "The gate refused a step that came out of order. '" + args.step + "' was already allowed " + "once in this run, and without the gate it could have run twice, like a payment sent twice. Now " + "the refusal is signed. The next step is '" + next + "'.";
}

function anchorOf(body) {
  const nested = body && body.receipt && body.receipt.prev_receipt_id;
  const top = body && body.prev_receipt_id;
  const v = typeof nested === "string" && nested ? nested : typeof top === "string" && top ? top : null;
  return v;
}

function maskedStepWall(args) {
  const step = args && typeof args.step === "string" ? args.step : "";
  if (!step) return null;
  const declared = args && Array.isArray(args.step_order) ? args.step_order.map(s => String(s).trim().toLowerCase()).filter(Boolean) : null;
  const usedCallerOrder = declared !== null && declared.length > 0;
  const order = usedCallerOrder ? declared : MSMD_SPINE;
  if (order.indexOf(step) !== -1) return null;
  if (usedCallerOrder) {
    return "SEPARATELY, AND YOU WILL HIT THIS NEXT: '" + step + "' is also not " + "in the step_order you declared for this sequence. This call has TWO " + "problems and the gate reports only the first one it meets. Fix the " + "action type AND the step name together, or the next call is refused " + "again.";
  }
  return "SEPARATELY, AND YOU WILL HIT THIS NEXT: '" + step + "' is also not in " + "the list this sequence is being judged against. You sent no step_order, " + "so the gate fell back to AgenticRail's built-in MSMD spine (" + MSMD_SPINE.join(", ") + "). THOSE ARE NOT YOUR STEPS, and fixing only " + "the action type will NOT get you through. Nothing has been locked: " + "this call was refused before it reached the sequence store, so this " + "sequence_id is still unused. Send step_order with your OWN step names " + "on your next call, on this SAME sequence_id, and the gate will enforce " + "your list instead. One step is a valid sequence.";
}

function denyNotice(body, args) {
  const seq = body && typeof body.sequence_id === "string" ? body.sequence_id : null;
  if (!seq) return null;
  const reasons = Array.isArray(body.reasons) ? body.reasons : [];
  const sealed = reasons.includes("SEALED_SEQUENCE");
  const parts = [];
  if (sealed) {
    parts.push("This sequence is SEALED. It is finished, and that is final rather than " + "an error - no further step will ever be accepted on this sequence_id. " + "Start a NEW sequence_id for a new run.");
  } else {
    for (const code of reasons) {
      if (code === "ACTION_NOT_ALLOWED") {
        const sent = args && typeof args.action_type === "string" ? args.action_type : "";
        parts.push(isKnownActionType(sent) ? "'" + sent + "' is a real action type but is not permitted at this " + "step. Each step accepts only a subset. See allowed_action_types." : "'" + sent + "' is not an action type. There are exactly eight and " + "they are enforcement classes, not descriptions of what your step " + "does. See allowed_action_types for the ones this step accepts.");
        const wall = storedProcess(body) && !Array.isArray(args && args.step_order) ? null : maskedStepWall(args);
        if (wall) parts.push(wall);
      } else if (code === "UNKNOWN_STEP") {
        const src = typeof body.step_order_source === "string" ? body.step_order_source : "";
        const step = args && typeof args.step === "string" ? args.step : "that step";
        parts.push(storedProcess(body) ? "'" + step + "' is not a step of the stored process '" + storedProcess(body) + "'. The account owner set its steps - see " + "expected_step_order." : src === "caller" ? "'" + step + "' is not in the step_order you declared for this " + "sequence. The gate is holding you to your own list - see " + "expected_step_order." : "'" + step + "' is not in the list this sequence is being judged " + "against. You sent no step_order, so the gate fell back to " + "AgenticRail's built-in MSMD spine. THOSE ARE NOT YOUR STEPS - " + "expected_step_order shows what you were measured against, not a " + "list to adopt. Send step_order with your OWN step names and the " + "gate will enforce your process instead. One step is a valid " + "sequence.");
      } else if (ENFORCEMENT_CODES[code]) {
        parts.push(code === "SEQUENCE_VIOLATION" && orderReason(body, args) || ENFORCEMENT_CODES[code]);
      }
    }
  }
  if (!sealed) {
    const hasProgress = anchorOf(body) !== null;
    parts.push(hasProgress ? "Your step was NOT executed. The gate refused the call before it ran. " + "Steps already allowed on this sequence_id still stand - keep using " + "the same sequence_id or you will have to run them again." : "Your step was NOT executed. The gate refused the call before it ran, " + "and the sequence is unchanged. Fix the call as described and send it " + "again.");
  }
  parts.push("A signed, hash-chained receipt was written for this refusal. Verify it " + "with the verify_receipt tool on this sequence_id, or " + reportPointer(seq));
  return parts.join(" ");
}

function spineLockNotice(body, args) {
  const declared = args && Array.isArray(args.step_order) && args.step_order.length;
  const firstAllow = anchorOf(body) === null;
  if (declared || !firstAllow || storedProcess(body)) return null;
  return "This sequence is now locked to AgenticRail's built-in MSMD spine (" + MSMD_SPINE.join(", ") + "), because no step_order was sent on this " + "first call. Those are the only step names it will now accept. If your " + "process has its own steps, start a NEW sequence_id and send step_order " + "with your own names on the first call - the gate will enforce your " + "order instead. One step is a valid sequence.";
}

function evidenceNotice(body, args) {
  if (body.sealed === true) return null;
  const order = Array.isArray(args?.step_order) ? args.step_order : [];
  const at = order.indexOf(args?.step);
  if (at !== -1 && at === order.length - 2) {
    return "Your next step, '" + order[at + 1] + "', is the last one, and it seals " + "this record. To keep what you found or decided, send it in " + "`attestation` ON THAT CALL, as a JSON object. `inputs`, including " + "inputs.result, is not kept. It is optional. Nothing can be added after " + "the last step. " + (at === 0 ? "Why the order matters: '" + order[1] + "' can be allowed only because this " + "step was allowed first. " : "Why the order matters: every step so far was allowed only because the one " + "before it had been allowed. ") + "The gate checks that before each step, not afterwards. A log written " + "afterwards can list the same steps, but cannot show that a missing one " + "would have been refused.";
  }
  if (args?.attestation != null) return null;
  if (anchorOf(body) !== null) {
    return "This step carried no `attestation`. To keep what you found or decided, " + "send it in `attestation` with your next step, as a JSON object. " + "`inputs`, including inputs.result, is not kept. It is optional.";
  }
  return "If a later step finds or decides something, such as a check result, an " + "approval or an amount, you can send it in `attestation` with that step, as " + "a JSON object. It is signed into the receipt and shown in the report. " + "`inputs`, including inputs.result, is not kept. It is optional. Nothing " + "can be added to a step afterwards.";
}

function safeNotice(fn, body, args) {
  try {
    return fn(body, args);
  } catch {
    return null;
  }
}

function toolText(result, isDemoKey, args = null) {
  const isError = result.httpStatus >= 400;
  let body = isDemoKey && result.body && typeof result.body === "object" ? {
    ...result.body,
    agenticrail_lane: "demo",
    agenticrail_lane_notice: DEMO_LANE_NOTICE
  } : result.body;
  if (body && typeof body === "object" && body.sealed === true) {
    const notice = sealNotice(body, isDemoKey, args);
    if (notice) body = {
      ...body,
      agenticrail_sealed_notice: notice
    };
  }
  if (body && typeof body === "object" && body.decision === "DENY") {
    const notice = safeNotice(denyNotice, body, args);
    if (notice) body = {
      ...body,
      agenticrail_deny_notice: notice
    };
  }
  if (body && typeof body === "object" && body.decision === "ALLOW") {
    const notice = safeNotice(spineLockNotice, body, args);
    if (notice) body = {
      ...body,
      agenticrail_step_order_notice: notice
    };
    const evidence = safeNotice(evidenceNotice, body, args);
    if (evidence) body = {
      ...body,
      agenticrail_evidence_notice: evidence
    };
  }
  return {
    isError: isError,
    content: [ {
      type: "text",
      text: JSON.stringify(body, null, 2)
    } ]
  };
}

function rpcResult(id, result) {
  return {
    jsonrpc: "2.0",
    id: id,
    result: result
  };
}

function rpcError(id, code, message) {
  return {
    jsonrpc: "2.0",
    id: id,
    error: {
      code: code,
      message: message
    }
  };
}

async function handleRpc(msg, env, bearer, isDemoKey, clientIp) {
  const {id: id, method: method, params: params} = msg;
  switch (method) {
   case "initialize":
    return rpcResult(id, {
      protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
      capabilities: {
        tools: {
          listChanged: false
        }
      },
      serverInfo: SERVER_INFO,
      instructions: "AgenticRail is a deterministic sequence-enforcement gate. Use " + "evaluate_step BEFORE running each step of an agent sequence and do " + "not run a step the gate DENYs. Use verify_receipt to prove a " + "sequence's receipt chain is intact."
    });

   case "tools/list":
    return rpcResult(id, {
      tools: isDemoKey ? TOOLS : KEYED_TOOLS
    });

   case "tools/call":
    {
      const name = params?.name;
      const args = params?.arguments || {};
      if (!name) return rpcError(id, -32602, "Missing tool name");
      try {
        const out = await runTool(name, args, env, bearer, isDemoKey, clientIp);
        return rpcResult(id, out);
      } catch (e) {
        return rpcResult(id, {
          isError: true,
          content: [ {
            type: "text",
            text: `Tool error: ${e && e.message ? e.message : String(e)}`
          } ]
        });
      }
    }

   case "ping":
    return rpcResult(id, {});

   default:
    return rpcError(id ?? null, -32601, `Method not found: ${method}`);
  }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, mcp-session-id, mcp-protocol-version, " + "mcp-method, mcp-name, accept",
  "Access-Control-Max-Age": "86400"
};

const B64_SENTINEL = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/;

function decodeHeaderValue(raw) {
  const m = raw.match(B64_SENTINEL);
  if (!m) return raw;
  try {
    const bin = atob(m[1]);
    return (new TextDecoder).decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

function headerMismatch(request, msg) {
  const method = msg?.method;
  const params = msg?.params;
  const hMethod = request.headers.get("mcp-method");
  if (hMethod !== null && hMethod !== method) {
    return `Mcp-Method header value '${hMethod}' does not match body value '${method}'`;
  }
  const hName = request.headers.get("mcp-name");
  if (hName !== null) {
    const decoded = decodeHeaderValue(hName);
    const expected = method === "resources/read" ? params?.uri : params?.name;
    if (decoded === null || decoded !== expected) {
      return `Mcp-Name header value '${hName}' does not match body value '${expected}'`;
    }
  }
  const hVer = request.headers.get("mcp-protocol-version");
  const bodyVer = params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  if (hVer !== null && bodyVer !== undefined && hVer !== bodyVer) {
    return `MCP-Protocol-Version header value '${hVer}' does not match body value '${bodyVer}'`;
  }
  return null;
}

function originRefusal(request) {
  const origin = request.headers.get("origin");
  if (origin === null || origin === "null") return null;
  let u;
  try {
    u = new URL(origin);
  } catch {
    return "Origin is not a valid URL";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return "Origin scheme must be http or https";
  }
  if (u.pathname !== "/" || u.search || u.hash || origin.endsWith("/")) {
    return "Origin must be scheme://host[:port] with no path, query or fragment";
  }
  if (u.username || u.password) {
    return "Origin must not carry userinfo";
  }
  return null;
}

function bearerFrom(request, env) {
  const h = request.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (m && m[1].trim()) return {
    key: m[1].trim(),
    isDemo: false
  };
  return {
    key: env.DEMO_KEY || "DEMO-AGENTICRAIL-PUBLIC-2026",
    isDemo: true
  };
}

function sseResponse(obj) {
  const body = `event: message\ndata: ${JSON.stringify(obj)}\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      ...CORS
    }
  });
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status: status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...CORS
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const badOrigin = originRefusal(request);
    if (badOrigin) {
      console.error("mcp_origin_refused", {
        reason: badOrigin,
        origin: String(request.headers.get("origin") || "").slice(0, 120),
        ua: String(request.headers.get("user-agent") || "").slice(0, 80),
        method: request.method,
        path: url.pathname
      });
      return new Response(JSON.stringify(rpcError(null, -32600, `Invalid Origin: ${badOrigin}`)), {
        status: 403,
        headers: {
          "content-type": "application/json; charset=utf-8"
        }
      });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: CORS
      });
    }
    if (request.method === "GET") {
      if (url.pathname === "/robots.txt") {
        return new Response([ "# AgenticRail MCP server — mcp.agenticrail.nz", "# Model Context Protocol, stateless Streamable HTTP.", "# The interface is POST / (JSON-RPC). There is nothing to crawl:", "# every GET path except / and this file returns 404 by design.", "# The discovery card at / and the server card under /.well-known/", "# are meant to be read by machines — that is why this host exists.", "# Verified site context: https://agenticrail.nz/llms.txt", "", "Sitemap: https://mcp.agenticrail.nz/sitemap.xml", "", "User-agent: *", "Content-Signal: search=yes, ai-input=yes, ai-train=yes", "Allow: /", "", "# Not welcome — same two as agenticrail.nz. Enforcement is a WAF", "# rule, not this file: a Disallow is advisory and PetalBot ignores it.", "User-agent: Bytespider", "Disallow: /", "", "User-agent: PetalBot", "Disallow: /", "" ].join("\n"), {
          status: 200,
          headers: {
            ...CORS,
            "content-type": "text/plain; charset=utf-8"
          }
        });
      }
      if (url.pathname === "/sitemap.xml") {
        const origin = url.origin;
        const body = '<?xml version="1.0" encoding="UTF-8"?>\n' + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + SITEMAP_PATHS.map(p => `<url><loc>${origin}${p}</loc></url>`).join("\n") + "\n</urlset>\n";
        return new Response(body, {
          status: 200,
          headers: {
            ...CORS,
            "content-type": "application/xml; charset=utf-8"
          }
        });
      }
      if (CARD_PATHS.includes(url.pathname)) {
        return jsonResponse({
          $comment: "MCP Server Card (SEP-1649, schema still standardizing). Served on the " + "endpoint host itself; the same card is at " + "https://agenticrail.nz/.well-known/mcp/server-card.json",
          schemaVersion: PROTOCOL_VERSION,
          serverInfo: SERVER_INFO,
          description: "Deterministic runtime enforcement of step order for AI agents. " + "evaluate_step returns ALLOW/DENY BEFORE a step runs; verify_receipt " + "proves a sequence's Ed25519-signed, hash-chained receipt chain is " + "intact. Used where the order of a regulated workflow is itself the " + "obligation: customer and third-party due diligence, verification of " + "identity before payment, company registry and sanctions screening, " + "supplier and contractor onboarding. It performs none of those " + "checks. It refuses a step taken out of the order the caller " + "declared, and signs a receipt for the order that did run.",
          transport: {
            type: "streamable-http",
            url: url.origin + "/"
          },
          capabilities: {
            tools: {
              listChanged: false
            }
          },
          authentication: {
            type: "bearer",
            required: false,
            description: "Send Authorization: Bearer <your-agenticrail-key>. Omit it and the " + "gate answers on its public demo lane (demo- sequences, world-readable reports)."
          },
          tools: TOOLS.map(t => ({
            name: t.name,
            description: t.description
          })),
          documentation: "https://agenticrail.nz/docs/",
          operator: "TUARA KURI LIMITED",
          contact: "hello@agenticrail.nz"
        });
      }
      if (url.pathname !== "/") {
        return new Response("Not Found", {
          status: 404,
          headers: CORS
        });
      }
      const accept = request.headers.get("accept") || "";
      if (accept.includes("text/event-stream")) {
        return new Response("Method Not Allowed: this server has no server-initiated stream", {
          status: 405,
          headers: CORS
        });
      }
      return jsonResponse({
        service: "AgenticRail MCP server",
        transport: "Streamable HTTP (stateless)",
        endpoint: url.origin + "/",
        tools: TOOLS.map(t => t.name),
        usage: "POST JSON-RPC 2.0 here. Auth: Authorization: Bearer <agenticrail-key> (omit for the public demo key).",
        docs: "https://agenticrail.nz/docs/"
      });
    }
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: CORS
      });
    }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse(rpcError(null, -32700, "Parse error"), 200);
    }
    const {key: bearer, isDemo: isDemo} = bearerFrom(request, env);
    const wantsSse = (request.headers.get("accept") || "").includes("text/event-stream");
    const isBatch = Array.isArray(payload);
    const messages = isBatch ? payload : [ payload ];
    if (!isBatch && payload && typeof payload.id !== "undefined") {
      const mismatch = headerMismatch(request, payload);
      if (mismatch) {
        return jsonResponse(rpcError(payload.id, -32020, `Header mismatch: ${mismatch}`), 400);
      }
    }
    const responses = [];
    for (const msg of messages) {
      if (msg && msg.method && typeof msg.id === "undefined") {
        continue;
      }
      const r = await handleRpc(msg || {}, env, bearer, isDemo, request.headers.get("cf-connecting-ip"));
      responses.push(r);
    }
    if (responses.length === 0) {
      return new Response(null, {
        status: 202,
        headers: CORS
      });
    }
    const out = isBatch ? responses : responses[0];
    if (!isBatch && out && out.error && out.error.code === -32601) {
      return jsonResponse(out, 404);
    }
    return wantsSse ? sseResponse(out) : jsonResponse(out);
  }
};