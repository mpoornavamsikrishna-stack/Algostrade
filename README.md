# AlgoSynth Workbench

AlgoSynth Workbench is an eight-layer algorithmic synthesis and verification workbench. Given a natural-language specification for a deterministic algorithmic task, it formalizes typed inputs and constraints, selects control-flow constructs and data structures, compiles a language-independent Intermediate Logic Representation (ILR), generates implementations across multiple languages, and verifies JavaScript execution inside an isolated WebAssembly sandbox cross-checked against an independent brute-force reference oracle.

## Scope and Limitations

- **Supported tasks:** Pure, deterministic algorithmic functions with JSON-serializable inputs and outputs.
- **Outside execution scope:** Stateful services, classes with side effects, filesystem or network I/O, GUI applications, and multi-module architectures cannot be executed or verified by the test runner.
- **Language verification honesty:** JavaScript executes inside an isolated QuickJS WebAssembly runtime (or Piston when configured). Python executes when an external Piston sandbox container is configured (`SANDBOX_API_URL`). TypeScript, Java, C++, C, and translated extra languages are static ILR-derived outputs and are labeled **Unverified** unless executed in a configured external sandbox.
- **Theoretical vs. Measured Complexity:** Asymptotic Big-O curves plot parsed Big-O expressions; the empirical benchmark section measures actual QuickJS WASM execution durations across scaled input sizes.

## Security Model

- **No `node:vm`:** Code execution runs inside [`quickjs-emscripten`](https://github.com/justjake/quickjs-emscripten) (QuickJS compiled to WebAssembly) with a 32 MB memory cap, 512 KB stack cap, and 500 ms interrupt deadline, with zero host Node.js globals (`process`, `fs`, `require`).
- **Optional Container Sandbox (Piston):** `docker-compose.yml` provisions an isolated Piston container on a restricted network for multi-language execution.
- **Rate Limiting & Access Controls:** AI synthesis endpoints and sandbox test endpoints enforce separate per-IP rate limits via `express-rate-limit`, Zod payload validation, same-origin checks, and optional Bearer authentication (`API_ACCESS_TOKEN`) for public deployments.
- **Server-Side Provider Keys:** LLM API keys stay strictly on the server via environment variables.
- **Privacy Notice:** Problem statements are transmitted to the configured server-side LLM provider. The most recent 8 synthesis runs are stored locally in your browser's `localStorage`.

> **Public Deployment Warning:** Before exposing this app on the public internet, set `API_ACCESS_TOKEN` (or put the app behind an authenticating reverse proxy), keep `AI_RATE_LIMIT_MAX` conservative, and run with `docker-compose.yml` so untrusted execution is container-isolated.

## Quickstart (Docker Compose + Piston Sandbox)

```bash
cp .env.example .env
# Add GEMINI_API_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY) to .env
docker compose up --build
```

Open `http://localhost:3000`.

## Local Development (Node.js >= 22)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` from `.env.example` with your chosen provider (`LLM_PROVIDER=gemini`, `openai`, or `anthropic`) and API key.
3. Start development server:
   ```bash
   npm run dev
   ```
4. Build and run production bundle:
   ```bash
   npm run build
   npm start
   ```

## Testing & Verification

```bash
npm run lint   # TypeScript type-checking
npm test       # Vitest unit, QuickJS sandbox escape, and mocked pipeline tests
npm run build  # Production Vite client bundle
```
