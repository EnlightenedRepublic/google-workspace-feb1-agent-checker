#!/usr/bin/env node
/**
 * workspace-ai-scan.mjs
 * Republic Ops — Google Workspace Feb 1, 2027 AI-Agent Migration Scanner for n8n
 * Zero-dependency, fail-closed static analyzer for n8n workflow JSON exports.
 *
 * Readiness diagnostic only — not legal or compliance advice.
 * Buyers must verify internal-use exemptions and contractual obligations with their own counsel.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WORKSPACE_NODE_PATTERNS = [
  /gmail/i,
  /googleDrive/i,
  /googleCalendar/i,
  /googleDocs/i,
  /googleSheets/i,
];

// Official Google Workspace API hosts (M3): dedicated product hosts plus the
// legacy www.googleapis.com/<product> paths and content.googleapis.com downloads.
const WORKSPACE_API_URL_PATTERNS = [
  /(^|[\/.@])gmail\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])drive\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])calendar\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])docs\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])sheets\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])slides\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])people\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])admin\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])workspace\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])mcp\.googleapis\.com(?=[:\/?#]|$)/i,
  /(^|[\/.@])(www|content)\.googleapis\.com\/(upload\/)?(drive|calendar|gmail|docs|sheets|slides|admin|batch\/drive|batch\/calendar|batch\/gmail)(?=[\/?#]|$)/i,
];

const AI_NODE_PATTERNS = [
  /n8n-nodes-langchain\./i,
  /\.openAi$/i,
  /\.anthropic$/i,
  /\.googleGemini$/i,
  /\.mistralAi$/i,
  /\.perplexity$/i,
  /\.cohere$/i,
  /\.huggingFace$/i,
  /agent/i,
  /chainLlm/i,
  /lmChat/i,
  /embeddings/i,
  /vectorStore/i,
  /textClassifier/i,
  /informationExtractor/i,
  /summarizationChain/i,
];

const AI_API_URL_PATTERNS = [
  /api\.openai\.com/i,
  /api\.anthropic\.com/i,
  /generativelanguage\.googleapis\.com/i,
  /openrouter\.ai/i,
  /api\.mistral\.ai/i,
  /api\.cohere\.ai/i,
];

const STORAGE_MEMORY_NODE_PATTERNS = [
  /vectorStore/i,
  /memory/i,
  /\.postgres$/i,
  /\.supabase$/i,
  /\.mySql$/i,
  /\.mongoDb$/i,
  /\.redis$/i,
  /\.airtable$/i,
  /\.notion$/i,
  /\.qdrant$/i,
  /\.pinecone$/i,
];

const MCP_NODE_PATTERNS = [
  /mcpClient/i,
  /mcpTool/i,
  /\.mcp$/i,
];

const INTERNAL_HINTS = [
  /internal[-_\s]?only/i,
  /internal[-_\s]?ops/i,
  /internal[-_\s]?exception/i,
  /first[-_\s]?party/i,
];

function printUsage() {
  console.log(`Usage:
  node workspace-ai-scan.mjs <path-to-n8n-json-or-dir> [--format json|md|table] [--out <file>]

Options:
  --format <json|md|table>  Output format (default: table)
  --out <file>              Write report to file in addition to stdout
  --help, -h                Show this help text

Exit codes:
  0  Scan completed cleanly
  1  Input/file/schema error (fail-closed)
  2  Invalid CLI arguments
`);
}

export function parseArgs(argv) {
  const args = argv.slice(2);
  let targetPath = null;
  let format = "table";
  let outFile = null;
  let help = false;

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "--help" || token === "-h") {
      help = true;
      continue;
    }
    if (token === "--format") {
      if (i + 1 >= args.length || args[i + 1].startsWith("--")) {
        throw { code: 2, message: "Missing value for --format (expected json, md, or table)." };
      }
      format = args[++i];
      if (!["json", "md", "table"].includes(format)) {
        throw { code: 2, message: `Invalid --format "${format}". Allowed values: json, md, table.` };
      }
      continue;
    }
    if (token === "--out") {
      if (i + 1 >= args.length || args[i + 1].startsWith("--")) {
        throw { code: 2, message: "Missing value for --out <file>." };
      }
      outFile = args[++i];
      continue;
    }
    if (token.startsWith("-")) {
      throw { code: 2, message: `Unknown flag: ${token}` };
    }
    if (targetPath !== null) {
      throw { code: 2, message: `Unexpected extra positional argument: ${token}` };
    }
    targetPath = token;
  }

  if (!help && !targetPath) {
    throw { code: 2, message: "Missing required <path-to-n8n-json-or-dir> argument." };
  }
  return { targetPath, format, outFile, help };
}

export function collectJsonFiles(inputPath) {
  let stat;
  try {
    stat = fs.statSync(inputPath);
  } catch (err) {
    throw { code: 1, message: `Path does not exist or is unreadable: ${inputPath} (${err.code || err.message})` };
  }

  if (stat.isFile()) {
    return [path.resolve(inputPath)];
  }
  if (!stat.isDirectory()) {
    throw { code: 1, message: `Path is neither a regular file nor a directory: ${inputPath}` };
  }

  const results = [];
  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      throw { code: 1, message: `Cannot read directory: ${dir} (${err.code || err.message})` };
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".json")) {
        results.push(path.resolve(full));
      }
    }
  }
  walk(path.resolve(inputPath));

  if (results.length === 0) {
    throw { code: 1, message: `No .json workflow files found under directory: ${inputPath}` };
  }
  return results;
}

export function loadAndValidateWorkflow(filePath) {
  let bytes;
  try {
    bytes = fs.readFileSync(filePath);
  } catch (err) {
    throw { code: 1, message: `Failed to read file ${filePath}: ${err.message}` };
  }
  let raw;
  try {
    // Fatal decoding: invalid UTF-8 must fail closed instead of being replaced with U+FFFD (M1).
    raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw { code: 1, message: `Invalid UTF-8 encoding in ${filePath} (fail-closed). Re-export the workflow as UTF-8 JSON.` };
  }
  if (!raw || !raw.trim()) {
    throw { code: 1, message: `Empty file (fail-closed): ${filePath}` };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw { code: 1, message: `Invalid JSON in ${filePath}: ${err.message}` };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw { code: 1, message: `Invalid n8n workflow root in ${filePath}: expected JSON object.` };
  }
  if (!Array.isArray(parsed.nodes)) {
    throw { code: 1, message: `Missing or invalid "nodes" array in ${filePath}.` };
  }
  if (parsed.nodes.length === 0) {
    throw { code: 1, message: `Workflow has empty "nodes" array in ${filePath}.` };
  }
  for (let i = 0; i < parsed.nodes.length; i++) {
    const n = parsed.nodes[i];
    if (!n || typeof n !== "object" || typeof n.name !== "string" || !n.name.trim() || typeof n.type !== "string" || !n.type.trim()) {
      throw { code: 1, message: `Malformed node at index ${i} in ${filePath}: each node must have non-empty string "name" and "type".` };
    }
  }
  if (parsed.connections !== undefined && (typeof parsed.connections !== "object" || parsed.connections === null || Array.isArray(parsed.connections))) {
    throw { code: 1, message: `Invalid "connections" object in ${filePath}.` };
  }
  return parsed;
}

function serializedParams(node) {
  try {
    return JSON.stringify(node.parameters || {});
  } catch {
    return "";
  }
}

function isWorkspaceReadNode(node) {
  const type = node.type || "";
  const paramsStr = serializedParams(node);
  const op = String(node.parameters?.operation || "").toLowerCase();

  if (WORKSPACE_NODE_PATTERNS.some((re) => re.test(type))) {
    // Treat triggers and read/get/list/search/download/default operations as Workspace reads.
    const pureWriteOps = ["delete", "removeLabel"];
    if (pureWriteOps.includes(op)) return false;
    return true;
  }

  if (/httpRequest/i.test(type) && WORKSPACE_API_URL_PATTERNS.some((re) => re.test(paramsStr))) {
    return true;
  }
  return false;
}

function isAiNode(node) {
  const type = node.type || "";
  const paramsStr = serializedParams(node);
  if (AI_NODE_PATTERNS.some((re) => re.test(type))) {
    return true;
  }
  if (/httpRequest/i.test(type) && AI_API_URL_PATTERNS.some((re) => re.test(paramsStr))) {
    return true;
  }
  return false;
}

function isMcpAutoRegisterNode(node) {
  const type = node.type || "";
  if (!MCP_NODE_PATTERNS.some((re) => re.test(type))) return false;
  const params = node.parameters || {};
  const paramsStr = serializedParams(node);
  const manualDisabled =
    params.registerClientAutomatically === false ||
    params.oauthRegistrationMode === "manual" ||
    params.manualOAuthClient === true;

  if (manualDisabled) return false;

  // Flag MCP client nodes targeting Google Workspace or unspecified endpoints with default auto-registration
  const looksGoogle = /google|workspace|gmail|drive|calendar|mcp\.googleapis/i.test(paramsStr + " " + node.name);
  return looksGoogle || params.registerClientAutomatically === true || params.authentication === "oauth2";
}

// ---------------------------------------------------------------------------
// Retention-guard detection (M2): strict parsing of real retention/TTL fields.
// A storage node counts as guarded ONLY if a recognized retention field carries
// a value that is provably <= 30 days (or an absolute expiry that is valid,
// not in the far future, and no more than 30 days after retrieval).
// Unrelated words such as "throttle" or "seattle" never count.
// ---------------------------------------------------------------------------
const MAX_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const RETENTION_UNIT_BY_KEY = new Map([
  ["ttldays", "days"], ["retentiondays", "days"], ["maxagedays", "days"], ["purgeafterdays", "days"],
  ["expiresindays", "days"], ["daystolive", "days"],
  ["ttlhours", "hours"], ["retentionhours", "hours"], ["maxagehours", "hours"],
  ["ttlminutes", "minutes"], ["retentionminutes", "minutes"],
  ["ttlseconds", "seconds"], ["retentionseconds", "seconds"], ["maxageseconds", "seconds"],
  ["ttl", "auto"], ["retention", "auto"],
]);
const EXPIRY_KEYS = new Set(["expiresat", "expireat", "expiry", "expiration", "expirationdate", "expireson"]);
const RETRIEVED_KEYS = new Set(["retrievedat", "createdat", "storedat", "collectedat"]);
const UNIT_DAYS = { days: 1, day: 1, hours: 1 / 24, hour: 1 / 24, minutes: 1 / 1440, minute: 1 / 1440, seconds: 1 / 86400, second: 1 / 86400 };

function normalizeKey(k) {
  return String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function toFiniteNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v)) return Number(v.trim());
  return null;
}

// Returns true only when the duration is provably > 0 and <= 30 days.
function durationIsGuard(value, unit) {
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d+(?:\.\d+)?)\s*(days?|hours?|minutes?|seconds?)$/i);
    if (m) return Number(m[1]) > 0 && Number(m[1]) * UNIT_DAYS[m[2].toLowerCase()] <= MAX_RETENTION_DAYS;
  }
  const n = toFiniteNumber(value);
  if (n === null || n <= 0) return false;
  if (unit === "auto") {
    // Bare ttl/retention: small numbers are read as days; large numbers as seconds.
    const days = n <= 365 ? n : n / 86400;
    return days <= MAX_RETENTION_DAYS;
  }
  return n * UNIT_DAYS[unit] <= MAX_RETENTION_DAYS;
}

function parseAbsoluteDate(v) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return null;
  const ms = Date.parse(t.length === 10 ? t + "T00:00:00Z" : t);
  return Number.isFinite(ms) ? ms : null;
}

function expiryIsGuard(value, retrievedMs, nowMs) {
  const exp = parseAbsoluteDate(value);
  if (exp === null) return false; // expressions / garbage are not provable guards
  const base = retrievedMs ?? nowMs;
  if (exp - base > MAX_RETENTION_DAYS * DAY_MS) return false; // e.g. 2099-01-01
  if (exp - nowMs > MAX_RETENTION_DAYS * DAY_MS) return false; // more than 30 days in the future
  return true;
}

function sqlTextHasBoundedRetention(text) {
  const s = String(text);
  const intervalRe = /interval\s*'?\s*(\d+(?:\.\d+)?)\s*(day|days|hour|hours|minute|minutes|second|seconds)\s*'?/gi;
  let m;
  while ((m = intervalRe.exec(s))) {
    if (Number(m[1]) > 0 && Number(m[1]) * UNIT_DAYS[m[2].toLowerCase()] <= MAX_RETENTION_DAYS) return true;
  }
  const sqliteRe = /(?:datetime|date|julianday)\s*\(\s*'now'\s*,\s*'\+\s*(\d+(?:\.\d+)?)\s+(days?|hours?|minutes?|seconds?)'\s*\)/gi;
  while ((m = sqliteRe.exec(s))) {
    if (Number(m[1]) > 0 && Number(m[1]) * UNIT_DAYS[m[2].toLowerCase()] <= MAX_RETENTION_DAYS) return true;
  }
  // Explicit TTL column assignment with a literal: ttl_days = 29 / "ttl_days": 29 / ttl_seconds, 3600
  const colRe = /\b(ttl_days|retention_days|max_age_days|ttl_hours|ttl_seconds|retention_seconds)\b\s*(?:=|,|:)\s*'?(\d+(?:\.\d+)?)'?/gi;
  while ((m = colRe.exec(s))) {
    const key = normalizeKey(m[1]);
    if (durationIsGuard(m[2], RETENTION_UNIT_BY_KEY.get(key)) === true) return true;
  }
  return false;
}

function collectEntries(value, out, depth = 0) {
  if (depth > 12 || value === null || value === undefined) return;
  if (Array.isArray(value)) {
    for (const v of value) collectEntries(v, out, depth + 1);
    return;
  }
  if (typeof value === "object") {
    // n8n assignment collections: { assignments: [ { name: "ttl_days", value: 29 } ] }
    if (typeof value.name === "string" && "value" in value) out.push([value.name, value.value]);
    if (typeof value.key === "string" && "value" in value) out.push([value.key, value.value]);
    if (typeof value.column === "string" && "value" in value) out.push([value.column, value.value]);
    for (const [k, v] of Object.entries(value)) {
      out.push([k, v]);
      collectEntries(v, out, depth + 1);
    }
  }
}

export function hasValidRetentionGuard(node, nowMs = Date.now()) {
  const entries = [];
  collectEntries(node.parameters || {}, entries);

  let retrievedMs = null;
  for (const [k, v] of entries) {
    if (RETRIEVED_KEYS.has(normalizeKey(k))) {
      const d = parseAbsoluteDate(v);
      if (d !== null) retrievedMs = d;
    }
  }

  for (const [k, v] of entries) {
    const nk = normalizeKey(k);
    if (RETENTION_UNIT_BY_KEY.has(nk) && (typeof v !== "object" || v === null)) {
      if (durationIsGuard(v, RETENTION_UNIT_BY_KEY.get(nk)) === true) return true;
    }
    if (EXPIRY_KEYS.has(nk) && expiryIsGuard(v, retrievedMs, nowMs)) return true;
    if (typeof v === "string" && sqlTextHasBoundedRetention(v)) return true;
  }
  return false;
}

function isUnexpiringStorageNode(node) {
  const type = node.type || "";
  if (!STORAGE_MEMORY_NODE_PATTERNS.some((re) => re.test(type))) return false;
  return !hasValidRetentionGuard(node);
}

function buildGraph(wf) {
  const adj = new Map();
  for (const n of wf.nodes) adj.set(n.name, new Set());

  const connections = wf.connections || {};
  for (const [sourceName, channelMap] of Object.entries(connections)) {
    if (!channelMap || typeof channelMap !== "object") continue;
    if (!adj.has(sourceName)) adj.set(sourceName, new Set());
    for (const [channelName, branchList] of Object.entries(channelMap)) {
      if (!Array.isArray(branchList)) continue;
      for (const branch of branchList) {
        if (!Array.isArray(branch)) continue;
        for (const edge of branch) {
          if (edge && typeof edge.node === "string") {
            adj.get(sourceName).add(edge.node);
            // In n8n, ai_tool/ai_memory/ai_vectorStore connect INTO an AI Agent;
            // also allow tracing from an AI Agent out to attached memory/vector stores.
            if (/^ai_(memory|vectorStore|document)/i.test(channelName)) {
              if (!adj.has(edge.node)) adj.set(edge.node, new Set());
              adj.get(edge.node).add(sourceName);
            }
          }
        }
      }
    }
  }
  return adj;
}

function findShortestPath(adj, start, target) {
  if (start === target) return [start];
  const queue = [[start]];
  const visited = new Set([start]);
  while (queue.length > 0) {
    const currentPath = queue.shift();
    const last = currentPath[currentPath.length - 1];
    const neighbors = adj.get(last);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (next === target) return [...currentPath, next];
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...currentPath, next]);
      }
    }
  }
  return null;
}

function hasInternalExceptionHint(wf) {
  const tagText = (Array.isArray(wf.tags) ? wf.tags : [])
    .map((t) => (typeof t === "string" ? t : t?.name || ""))
    .join(" ");
  const metaScope = String(wf.meta?.deploymentScope || wf.meta?.usageScope || "");
  const combined = `${wf.name || ""} ${tagText} ${metaScope}`;
  return INTERNAL_HINTS.some((re) => re.test(combined));
}

export function analyzeWorkflow(wf, filePath) {
  const adj = buildGraph(wf);
  const workspaceNodes = wf.nodes.filter(isWorkspaceReadNode);
  const aiNodes = wf.nodes.filter(isAiNode);
  const mcpAutoNodes = wf.nodes.filter(isMcpAutoRegisterNode);
  const storageNodes = wf.nodes.filter(isUnexpiringStorageNode);

  const workspaceToAiPaths = [];
  for (const ws of workspaceNodes) {
    for (const ai of aiNodes) {
      if (ws.name === ai.name) continue;
      const p = findShortestPath(adj, ws.name, ai.name);
      if (p) {
        workspaceToAiPaths.push({
          sourceNode: ws.name,
          sourceType: ws.type,
          targetNode: ai.name,
          targetType: ai.type,
          path: p,
        });
      }
    }
  }

  const workspaceToStoragePaths = [];
  for (const ws of workspaceNodes) {
    for (const st of storageNodes) {
      if (ws.name === st.name) continue;
      const p = findShortestPath(adj, ws.name, st.name);
      if (p) {
        workspaceToStoragePaths.push({
          sourceNode: ws.name,
          storageNode: st.name,
          storageType: st.type,
          path: p,
        });
      }
    }
  }

  const findings = [];

  for (const flow of workspaceToAiPaths) {
    findings.push({
      code: "WORKSPACE_TO_AI_FLOW",
      severity: "HIGH",
      nodes: [flow.sourceNode, flow.targetNode],
      path: flow.path.join(" -> "),
      detail: `Google Workspace read node "${flow.sourceNode}" (${flow.sourceType}) feeds AI node "${flow.targetNode}" (${flow.targetType}).`,
      remediation:
        "Split Workspace ingestion from AI processing and route external-agent reads through Google Workspace MCP with a static manual OAuth client marked for AI agents before Feb 1, 2027.",
    });
  }

  for (const mcp of mcpAutoNodes) {
    findings.push({
      code: "MCP_AUTO_REGISTRATION",
      severity: "HIGH",
      nodes: [mcp.name],
      path: mcp.name,
      detail: `MCP node "${mcp.name}" (${mcp.type}) leaves automatic client registration enabled; Google Workspace MCP does not support Dynamic Client Registration and will stall during sign-in.`,
      remediation:
        "Disable 'Register Client Automatically' in the n8n MCP credential and configure a manually created Google Cloud OAuth client with 'Use this client for an AI-powered agent' enabled.",
    });
  }

  for (const st of workspaceToStoragePaths) {
    findings.push({
      code: "UNEXPIRING_DERIVED_STORAGE",
      severity: "MEDIUM",
      nodes: [st.sourceNode, st.storageNode],
      path: st.path.join(" -> "),
      detail: `Workspace-derived data from "${st.sourceNode}" reaches storage/memory node "${st.storageNode}" (${st.storageType}) without a detected <=30-day TTL/retention guard.`,
      remediation:
        "Tag derived records with client_id and retrieved_at, schedule a <=29-day automated purge job, and wire an immediate delete cascade on client Workspace disconnect.",
    });
  }

  const internalHint = hasInternalExceptionHint(wf);
  let classification = "UNAFFECTED";

  if (findings.length > 0) {
    if (internalHint && mcpAutoNodes.length === 0) {
      classification = "INTERNAL_EXCEPTION_REVIEW";
    } else {
      classification = "MIGRATE_REQUIRED";
    }
  }

  return {
    file: filePath,
    workflowName: wf.name || path.basename(filePath),
    workflowId: wf.id || null,
    classification,
    internalHintDetected: internalHint,
    nodeCount: wf.nodes.length,
    workspaceReadNodes: workspaceNodes.map((n) => n.name),
    aiNodes: aiNodes.map((n) => n.name),
    mcpAutoRegisterNodes: mcpAutoNodes.map((n) => n.name),
    unexpiringStorageNodes: workspaceToStoragePaths.map((s) => s.storageNode),
    findings,
  };
}

export function scanPath(targetPath) {
  const files = collectJsonFiles(targetPath);
  const results = [];
  for (const f of files) {
    const wf = loadAndValidateWorkflow(f);
    results.push(analyzeWorkflow(wf, f));
  }

  const summary = {
    totalWorkflows: results.length,
    migrateRequired: results.filter((r) => r.classification === "MIGRATE_REQUIRED").length,
    internalExceptionReview: results.filter((r) => r.classification === "INTERNAL_EXCEPTION_REVIEW").length,
    unaffected: results.filter((r) => r.classification === "UNAFFECTED").length,
    totalFindings: results.reduce((acc, r) => acc + r.findings.length, 0),
  };

  return {
    tool: "workspace-ai-scan",
    version: "1.0.0",
    scannedAt: new Date().toISOString(),
    targetPath: path.resolve(targetPath),
    deadlineReference: "2027-02-01 (Google Workspace AI Tools Addendum MCP enforcement; 2027-04-01 billing/quota enforcement)",
    disclaimer:
      "Readiness diagnostic only — no legal or compliance guarantee. Verify internal-use exemptions and contractual obligations with your own counsel.",
    summary,
    workflows: results,
  };
}

export function formatMarkdown(report) {
  const lines = [];
  lines.push("# Google Workspace Feb 1 AI-Agent Migration Scan Report");
  lines.push("");
  lines.push(`- **Scanned:** ${report.scannedAt}`);
  lines.push("- **Target:** `" + report.targetPath + "`");
  lines.push(`- **Reference Milestone:** ${report.deadlineReference}`);
  lines.push(`- **Disclaimer:** ${report.disclaimer}`);
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Count |");
  lines.push("|---|---:|");
  lines.push(`| Total Workflows Scanned | ${report.summary.totalWorkflows} |`);
  lines.push(`| MIGRATE_REQUIRED | ${report.summary.migrateRequired} |`);
  lines.push(`| INTERNAL_EXCEPTION_REVIEW | ${report.summary.internalExceptionReview} |`);
  lines.push(`| UNAFFECTED | ${report.summary.unaffected} |`);
  lines.push(`| Total Findings | ${report.summary.totalFindings} |`);
  lines.push("");
  lines.push("## Workflow Results");
  lines.push("");
  for (const wf of report.workflows) {
    lines.push(`### ${wf.workflowName} — ${wf.classification}`);
    lines.push("- **File:** `" + wf.file + "`");
    lines.push(`- **Nodes:** ${wf.nodeCount} | **Findings:** ${wf.findings.length}`);
    if (wf.findings.length === 0) {
      lines.push("- No Google Workspace-to-AI flows, MCP auto-registration issues, or unexpiring Workspace storage detected.");
    } else {
      for (const f of wf.findings) {
        lines.push("- **[" + f.severity + "] " + f.code + "** (`" + f.path + "`): " + f.detail);
        lines.push(`  - *Remediation:* ${f.remediation}`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function formatTable(report) {
  const lines = [];
  lines.push("================================================================================");
  lines.push(" REPUBLIC OPS | Google Workspace Feb 1 AI-Agent Migration Scanner (v1.0.0)");
  lines.push("================================================================================");
  lines.push(` Target:  ${report.targetPath}`);
  lines.push(` Summary: ${report.summary.totalWorkflows} scanned | ${report.summary.migrateRequired} MIGRATE_REQUIRED | ${report.summary.internalExceptionReview} INTERNAL_EXCEPTION_REVIEW | ${report.summary.unaffected} UNAFFECTED`);
  lines.push("--------------------------------------------------------------------------------");
  const header = "STATUS".padEnd(28) + "FINDINGS".padEnd(10) + "WORKFLOW";
  lines.push(header);
  lines.push("-".repeat(80));
  for (const wf of report.workflows) {
    lines.push(wf.classification.padEnd(28) + String(wf.findings.length).padEnd(10) + wf.workflowName);
    for (const f of wf.findings) {
      lines.push(`   -> [${f.severity}] ${f.code}: ${f.path}`);
      lines.push(`      Fix: ${f.remediation}`);
    }
  }
  lines.push("--------------------------------------------------------------------------------");
  lines.push(" Note: Readiness diagnostic only (no legal/compliance guarantee).");
  lines.push("================================================================================");
  return lines.join("\n");
}

function main() {
  try {
    const opts = parseArgs(process.argv);
    if (opts.help) {
      printUsage();
      process.exit(0);
    }
    const report = scanPath(opts.targetPath);
    let output;
    if (opts.format === "json") {
      output = JSON.stringify(report, null, 2);
    } else if (opts.format === "md") {
      output = formatMarkdown(report);
    } else {
      output = formatTable(report);
    }

    if (opts.outFile) {
      try {
        fs.mkdirSync(path.dirname(path.resolve(opts.outFile)), { recursive: true });
        fs.writeFileSync(opts.outFile, output + "\n", "utf8");
      } catch (err) {
        throw { code: 1, message: `Failed to write --out file ${opts.outFile}: ${err.message}` };
      }
    }
    console.log(output);
    process.exit(0);
  } catch (err) {
    const code = typeof err?.code === "number" ? err.code : 1;
    const msg = err?.message || String(err);
    console.error(`[workspace-ai-scan] ERROR: ${msg}`);
    process.exit(code);
  }
}

// Direct-run detection that works from paths containing spaces and via symlinks (C1).
export function isDirectRun(metaUrl, argv1) {
  if (!argv1 || typeof argv1 !== "string") return false;
  try {
    return fs.realpathSync(fileURLToPath(metaUrl)) === fs.realpathSync(path.resolve(argv1));
  } catch {
    try {
      return path.resolve(fileURLToPath(metaUrl)) === path.resolve(argv1);
    } catch {
      return false;
    }
  }
}

if (isDirectRun(import.meta.url, process.argv[1])) {
  main();
}
