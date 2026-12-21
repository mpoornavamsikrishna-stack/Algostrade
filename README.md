# AlgoSynth Workbench

[![CI](https://github.com/mpoornavamsikrishna-stack/Algostrade/actions/workflows/ci.yml/badge.svg)](https://github.com/mpoornavamsikrishna-stack/Algostrade/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/Docs-GitHub%20Pages-0f172a.svg)](https://mpoornavamsikrishna-stack.github.io/Algostrade/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node >=22.18](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

AlgoSynth Workbench (repository: [`mpoornavamsikrishna-stack/Algostrade`](https://github.com/mpoornavamsikrishna-stack/Algostrade)) is an eight-layer algorithmic synthesis and verification workbench. Given a natural-language specification (or existing source code to reverse-engineer), it formalizes typed inputs and constraints, extracts control-flow constructs and data structures, compiles a language-independent Intermediate Logic Representation (ILR), generates multi-language implementations, and executes live verification inside isolated WebAssembly sandboxes cross-checked against an independent brute-force reference oracle.

![AlgoSynth Workbench demo walkthrough](./docs/demo.gif)

*Walkthrough of the Coin Change synthesis pipeline: problem analysis, control-flow constructs, Big-O curves & QuickJS telemetry, ILR pseudocode, multi-language code generation, QuickJS verification, and final export.*

## Key Capabilities

- **Eight-Layer Synthesis & Reverse Decompiler:** Converts problem statements—or pasted code snippets—into Problem Analysis, Logic Identification, Algorithm Selection, Intermediate Logic Representation (ILR), multi-language implementations, verification results, and unified exports.
- **Automatic Out-of-Scope Sub-Problem Extractor:** Detects broad product/system prompts (such as full apps or ML/video pipelines) and extracts 2–3 concrete, pure algorithmic sub-problems you can synthesize immediately instead of failing or timing out.
- **Clarification Step:** Surfaces ambiguous edge cases and proposed defaults before committing to synthesis.
- **Isolated QuickJS WASM Verification + Independent Oracle:** Generates a separate brute-force reference oracle from the problem specification alone, executes both implementations in disposable QuickJS WebAssembly runtimes, and runs an automatic repair loop when tests disagree.
- **Visual Step-Through Execution Trace:** Instruments JavaScript execution inside QuickJS to capture line numbers, loop/branch/call/return events, and live variable snapshots synchronized with source code and ILR pseudocode.
- **Differential Fuzzing:** Generates randomized constraint-matched inputs (up to 200 runs, default 100) comparing your optimized implementation against the independent brute-force oracle, surfacing exact counterexamples with one-click test addition.
- **Zero-Setup Python Verification (Pyodide WASM):** Executes generated Python code in-browser using Pyodide CPython WebAssembly—no external container required.
- **Head-to-Head Algorithm Arena & Complexity Curves:** Compares theoretical Big-O growth curves alongside measured QuickJS telemetry (operation count, heap memory bytes, wall-clock duration) and compiles alternative approaches side-by-side.
- **Mutation Testing, Invariants & Practice Grader:** Scores test-suite resilience against synthetic operator/boundary mutants, verifies executable property predicates, offers a blind Socratic practice editor, and diffs algorithm shifts when constraints change.
- **Jest / PyTest / CI Export & Portable Snapshots:** Exports standalone Jest (JS/TS), PyTest, GitHub Actions CI YAML, Markdown, ZIP bundles, and single-file `.algosynth.json` snapshots that reopen with full benchmarks and oracle outcomes without spending another model call.

## Scope, Verification Honesty & Limitations

| Language | Execution Engine | Status |
|---|---|---|
| **JavaScript** | QuickJS WebAssembly (server-side, isolated) | **Verified** by default |
| **Python** | Pyodide CPython WASM (browser, on demand) or Piston (`SANDBOX_API_URL`) | **Verified** when run via button or Piston |
| **TypeScript, Java, C++, C, extra languages** | Static ILR-derived output | **Unverified** unless executed in an external container sandbox |

- **Supported tasks:** Pure, deterministic algorithmic functions with JSON-serializable inputs and outputs.
- **Outside execution scope:** Stateful services, classes with side effects, filesystem or network I/O, GUI applications, and multi-module architectures cannot be executed by the test harness.
- **Theoretical vs. Measured Complexity:** Asymptotic Big-O charts plot parsed Big-O expressions; the Empirical Sandbox Telemetry and Algorithm Arena sections measure actual QuickJS WASM operation counts, heap usage, and execution time across scaled inputs.
- **Pyodide Network Requirement:** In-browser **Verify Python (WASM)** lazy-loads Pyodide from the jsDelivr CDN on first use; it requires client internet access and falls back cleanly to **Unverified** if blocked or offline.

## Security & Privacy Model

- **No `node:vm`:** Server-side JavaScript runs inside [`quickjs-emscripten`](https://github.com/justjake/quickjs-emscripten) (QuickJS compiled to WebAssembly) with a 32 MB memory cap, 512 KB stack cap, and strict interrupt deadlines—no Node.js globals (`process`, `fs`, `require`).
- **Optional Container Isolation (Piston):** `docker-compose.yml` provisions an isolated Piston container on an internal-only Docker network with dropped Linux capabilities, `no-new-privileges:true`, CPU limits, and memory limits.
- **Rate Limiting & Access Controls:** AI synthesis routes and sandbox routes enforce separate per-IP rate limits (`express-rate-limit`), strict Zod payload validation, same-origin checks, and optional Bearer token protection (`API_ACCESS_TOKEN`).
- **Server-Side Provider Keys:** LLM API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) stay strictly on the server via environment variables.
- **Privacy Notice:** Problem statements and pasted code snippets are sent to your configured server-side LLM provider. The most recent 8 synthesis runs are stored locally in your browser's `localStorage`.

> **Public Deployment Warning:** Before exposing this app on the public internet, set `API_ACCESS_TOKEN` (or place it behind an authenticating reverse proxy), keep `AI_RATE_LIMIT_MAX` and `SANDBOX_RATE_LIMIT_MAX` conservative, and run via `docker compose up --build` so untrusted execution is container-isolated.

See [SECURITY.md](./SECURITY.md) for vulnerability reporting and security scope.

## Quickstart (Docker Compose + Piston Sandbox)

```bash
cp .env.example .env
# Add GEMINI_API_KEY (or set LLM_PROVIDER=openai / anthropic with its matching key and models)
docker compose up --build
```

Open `http://localhost:3000`.

## Local Development (Node.js >= 22.18)

1. Install dependencies (uses committed `package-lock.json`):
   ```bash
   npm ci
   ```
2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Set your provider (`LLM_PROVIDER=gemini`, `openai`, or `anthropic`), API key, and verify `GEMINI_PRIMARY_MODEL` / `GEMINI_FALLBACK_MODEL` (or `LLM_PRIMARY_MODEL` / `LLM_FALLBACK_MODEL`) match models enabled for your account.
3. Start the development server:
   ```bash
   npm run dev
   ```
4. Build and run the production bundle:
   ```bash
   npm run build
   npm start
   ```

## Environment Variables

All variables are documented in [`.env.example`](./.env.example).

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP server port | `3000` |
| `LLM_PROVIDER` | Active provider (`gemini`, `openai`, `anthropic`) | `gemini` |
| `GEMINI_API_KEY` | Gemini API key (server-side only) | unset |
| `GEMINI_PRIMARY_MODEL` / `GEMINI_FALLBACK_MODEL` | Override Gemini model names | see `.env.example` |
| `OPENAI_API_KEY` / `LLM_BASE_URL` | OpenAI-compatible API key and base URL | `https://api.openai.com/v1` |
| `ANTHROPIC_API_KEY` | Anthropic API key | unset |
| `LLM_PRIMARY_MODEL` / `LLM_FALLBACK_MODEL` | Override model names for non-Gemini providers | provider default |
| `GEMINI_USER_AGENT` | Optional outbound `User-Agent` header | `algosynth-workbench` |
| `SANDBOX_API_URL` | Optional external Piston execute endpoint | unset (QuickJS WASM only) |
| `API_ACCESS_TOKEN` | Optional Bearer token for public deployments | unset |
| `AI_RATE_LIMIT_MAX` / `SANDBOX_RATE_LIMIT_MAX` | Per-IP rate limit quotas | `25` / `45` |
| `ALLOW_USER_API_KEY` | Optional BYOK server header pass-through | `false` |

## Testing & Verification

```bash
npm run lint   # TypeScript type-checking (tsc --noEmit)
npm test       # Vitest unit, QuickJS sandbox escape, trace, fuzz & mocked pipeline tests
npm run build  # Production Vite client bundle
```

## Contributing & Community

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) for development workflow, PR checklist, and sandbox safety rules.
- Read [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) for community expectations.
- Read [CHANGELOG.md](./CHANGELOG.md) for release notes.
- Note for GitHub exports: internal workspace configuration (`metadata.json`, `.aistudio/`) is excluded from release archives via `.gitattributes` and ignored via `.gitignore`.

## License

Released under the [MIT License](./LICENSE).
