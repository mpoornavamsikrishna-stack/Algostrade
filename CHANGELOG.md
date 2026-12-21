# Changelog

All notable changes to AlgoSynth Workbench are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-20

### Added
- Eight-layer algorithmic synthesis pipeline (Problem Analysis, Logic Identification, Algorithm Selection, Intermediate Logic Representation, Multi-Language Code Generation, Verification, and Unified Output).
- Reverse Decompiler mode converting existing source snippets into formal specifications, ILR, multi-language equivalents, and verified test suites.
- Isolated QuickJS WebAssembly execution sandbox (`quickjs-emscripten`) with 32 MB memory cap, 512 KB stack cap, and strict interrupt deadlines replacing `node:vm`.
- Independent brute-force reference oracle generation, oracle cross-checking, and automated repair loop.
- Visual Step-Through Execution Trace scrubber with synchronized source line highlights, live variable snapshots, and ILR pseudocode.
- Differential Fuzzing comparing optimized JavaScript against the independent brute-force oracle across constraint-matched randomized inputs with one-click counterexample addition.
- Zero-setup in-browser Python verification using Pyodide CPython WebAssembly.
- Interactive theoretical Big-O complexity chart paired with empirical QuickJS telemetry (operation counts, heap bytes, wall-clock duration) and a Head-to-Head Algorithm Arena.
- Mutation testing, executable property-based invariant verifier, constraint-change contract diffing, blind Socratic practice grader, and plain-English adversarial test generator.
- Automatic Out-of-Scope Sub-Problem Extractor pausing broad system/product prompts to propose concrete algorithmic sub-problems.
- Unit test suite generator exporting Jest (JS/TS), PyTest, and GitHub Actions CI workflows.
- Single-file `.algosynth.json` snapshot import/export alongside Markdown and ZIP bundles.
- Provider abstraction supporting Gemini, OpenAI-compatible endpoints, and Anthropic with Zod runtime output validation.
- Per-IP rate limiting (`express-rate-limit`), origin checks, optional `API_ACCESS_TOKEN`, `Dockerfile`, and `docker-compose.yml` with isolated Piston sandbox networking.
- Unit and integration test suite (`npm test`) and GitHub Actions CI workflow.
- Open-source governance files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, Dependabot, issue & PR templates).
