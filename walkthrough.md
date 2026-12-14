# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Code Sandbox Escape | `server/sandbox.ts` | 127 | Previously `server.ts` used `node:vm` and passed host `Object`, `Array`, and `Map` built-ins into the context, allowing `Object.constructor("return process")()` to access the host Node process. | Critical | Fixed | Replaced `node:vm` completely with isolated `quickjs-emscripten` WebAssembly runtimes (`32 MB` memory limit, `512 KB` stack limit, `500 ms` interrupt handler) and added optional container-isolated Piston execution (`SANDBOX_API_URL`). |
| Unthrottled AI & Sandbox Endpoints | `server.ts` | 48 | `/api/synthesize`, `/api/synthesize-stream`, `/api/translate-language`, and `/api/run-tests` had no rate limiting or caller access checks, allowing quota exhaustion and unrestricted code execution. | High | Fixed | Added `express-rate-limit` per-IP limits (separate quotas for AI vs. sandbox routes), `trust proxy` support, cross-origin `Origin`/`Host` verification, Zod payload size/shape bounds, and optional Bearer `API_ACCESS_TOKEN` protection. |
| Client Timeout & Orphaned Upstream Calls | `server.ts` | 120 | Server retries exceeded the client timeout (`~200s` vs `120s`) and continued issuing upstream LLM calls after client disconnect. | Medium | Fixed | Aligned server (`118s`) and client (`125s`) budgets and propagated `AbortSignal` tied to `res.on("close")` into provider retry loops and HTTP fetches. |
| Unsafe Model JSON Casting | `src/schemas/synthesis.ts` | 1 | Model outputs were cast directly with TypeScript `as` without runtime validation. | Medium | Fixed | Added strict Zod schemas (`CorePipelineSchema`, `OracleValidationSchema`, `RepairBundleSchema`, etc.) validated inside `server/providers.ts` before data reaches application logic or UI. |
| Unverified Target & Reference Ambiguity | `server/pipeline.ts` | 290 | Optimized JS and test expectations came from the same model call, and non-JS languages appeared next to verification wording without execution status. | Medium | Fixed | Added a separate brute-force reference oracle call, automated repair pass on failures, QuickJS empirical runtime measurement, and explicit `Verified` / `Unverified` per-language labels. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Provider API Keys | `server/providers.ts` | Provider credentials (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) are read strictly on the server via `process.env` and never bundled or exposed to the browser. |
| Sandbox Resource Limits | `server/sandbox.ts` | Every test invocation creates a fresh disposable QuickJS WASM runtime with a 32 MB memory cap, 512 KB stack cap, and millisecond interrupt deadline, parsing input JSON strictly inside the WASM context. |
| Container Isolation | `docker-compose.yml` | Pairs the application container with an internal-network Piston container configured with dropped Linux capabilities, `no-new-privileges:true`, CPU limits, and memory limits. |

## PoC Verification

### QuickJS Sandbox Escape Prevention (`Object.constructor("return process")()`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sandbox Escape / Arbitrary Host Execution |
| Impact | Critical |
| Affected File | `server/sandbox.ts:127` |
| Test Scenario | `Object.constructor("return typeof process !== 'undefined' ? process.env : 'blocked'")()` |

#### How It Was Fixed
Removed `node:vm` and executed user-supplied or model-generated JavaScript inside an isolated `quickjs-emscripten` WebAssembly runtime with no Node.js host bindings, passing serialized JSON arguments as string literals parsed inside QuickJS.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Test payload reaches `POST /api/run-tests` (`server.ts:340`) | Validated by `requireProtectedApiAccess`, `sandboxRateLimiter`, and `RunTestsRequestSchema`. |
| 2 | `executeJavaScriptTests` delegates to `runSingleQuickJsInvocation` (`server/sandbox.ts:127`) | Creates an isolated QuickJS WASM runtime with 32 MB memory and 500 ms interrupt deadline. |
| 3 | `ctx.evalCode` evaluates `Object.constructor("return typeof process ...")()` inside QuickJS | `process` is `undefined` in QuickJS WASM; host `process` and Node globals are unreachable (`"blocked"`). |

#### Conclusion
**Fix Verified** - Host Node.js `process` and OS resources are unreachable from code executed inside the QuickJS WebAssembly sandbox, verified by automated Vitest escape and infinite-loop timeout tests in `tests/core.test.ts`.
