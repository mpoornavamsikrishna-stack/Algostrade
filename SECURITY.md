# Security Policy

AlgoSynth Workbench executes untrusted and model-generated algorithmic code, so security reports are treated with high priority.

## Supported Versions

| Version | Supported |
|---|---|
| `1.x` (latest `main`) | Yes |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, report them privately via one of the following channels:
- **GitHub Private Vulnerability Reporting:** Use the *Security → Report a vulnerability* tab on `https://github.com/YOUR_GITHUB_USERNAME/algosynth-workbench/security/advisories/new`.
- **Direct contact:** Update this line with your maintainer security email before publishing publicly.

Please include:
1. A concise description of the vulnerability and impact.
2. Minimal reproduction steps or proof-of-concept payload.
3. Affected endpoint, module, or deployment configuration (QuickJS-only vs. Docker/Piston).

We aim to acknowledge reports within **72 hours** and publish fixes as soon as verified.

## Security Architecture & Scope

- **JavaScript Sandbox:** Server-side execution runs inside disposable `quickjs-emscripten` WebAssembly runtimes with a 32 MB memory cap, 512 KB stack cap, and strict interrupt deadlines. Host Node.js globals (`process`, `fs`, `require`) are never exposed.
- **Container Sandbox (Optional):** `docker-compose.yml` configures Piston on an internal Docker network (`internal: true`) with `privileged: false`, `cap_drop: [ALL]`, `no-new-privileges:true`, CPU limit (`1.0`), and memory limit (`512m`).
- **API Protections:** AI synthesis endpoints and sandbox routes apply separate per-IP rate limits (`express-rate-limit`), Zod payload validation, same-origin checks, and optional Bearer token authentication (`API_ACCESS_TOKEN`).
- **Credentials:** Provider API keys remain strictly server-side via environment variables.

## Out-of-Scope Notes for Public Hosting

Running the app publicly **without** setting `API_ACCESS_TOKEN` (or an authenticating reverse proxy) intentionally allows callers up to the configured per-IP rate limit to consume server quota. Public deployments must configure authentication and conservative rate limits.
