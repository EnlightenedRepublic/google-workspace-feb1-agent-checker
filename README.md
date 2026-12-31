# Google Workspace Feb 1, 2027 AI-Agent Readiness Checker (n8n)

Free, zero-dependency, read-only checker from **Republic Ops** that scans exported n8n workflow JSON and flags workflows that may need changes before Google Workspace's Feb 1, 2027 AI-agent rules take effect.

## The problem

Google's Workspace AI Tools Addendum (Dec 21, 2026) takes effect **Feb 1, 2027** (billing/quota enforcement Apr 1, 2027; internal-only use is exempt). For n8n agencies and operators running AI agents on client Gmail, Drive, Calendar, Docs, or Sheets, that means:

1. Google Workspace MCP access for agents needs a **static, manually created OAuth client marked for AI agents**, not automatic client registration.
2. Workspace-derived data kept in embeddings, vector stores, or agent memory is subject to a **30-day retention cap**.

This checker finds where those issues show up in your workflow exports.

> Readiness diagnostic only. No legal or compliance guarantee. Verify exemptions with your own counsel.

## Run it in one command (local, read-only)

Requires Node.js 18+. No `npm install`, no dependencies, no Google or n8n credentials. It only reads exported workflow JSON files on your machine and sends nothing anywhere.

```bash
git clone https://github.com/EnlightenedRepublic/google-workspace-feb1-agent-checker.git
cd google-workspace-feb1-agent-checker

# try it on the included synthetic samples
node workspace-ai-scan.mjs samples/synthetic-n8n-exports

# scan your own exports: in n8n open a workflow > menu > Download, put the files in exports/
node workspace-ai-scan.mjs exports/ --format md --out feb1-readiness-report.md
```

`--format` accepts `table` (default), `md`, or `json`.

Each workflow is classified as `MIGRATE_REQUIRED`, `INTERNAL_EXCEPTION_REVIEW`, or `UNAFFECTED`.

## What it checks

1. Gmail, Google Drive, Calendar, Docs, and Sheets read nodes whose output flows (directly or through later nodes) into AI / LLM / Agent / Vector / Embedding nodes.
2. n8n MCP client nodes still set to automatic client registration.
3. Workspace-derived data flowing into memory, vector, or database nodes with no detected retention guard of 30 days or less.

The included samples are synthetic demo workflows, not real client data.

## Need us to migrate & harden your production workflows in 7 days?

Republic Ops offers a **$1,500 7-Day Install Sprint** to migrate and harden production n8n workflows:
[https://www.enlightenedrepublic.tech/?utm_source=github&utm_medium=readme&utm_campaign=jan2027-scanners#install-sprint](https://www.enlightenedrepublic.tech/?utm_source=github&utm_medium=readme&utm_campaign=jan2027-scanners#install-sprint)

Free checker on Whop: [https://whop.com/republic-ops/workspace-feb1-migration-kit-free/](https://whop.com/republic-ops/workspace-feb1-migration-kit-free/)
The Core ($197) and Agency ($297) kits add the full migration workflows, retention SQL, and agency handoff templates.

## License

[MIT](LICENSE). n8n and Google Workspace are trademarks of their respective owners; this project is not affiliated with or endorsed by them.
