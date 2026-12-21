# Contributing to AlgoSynth Workbench

Thank you for contributing to AlgoSynth Workbench. Contributions of all sizes—bug fixes, tests, documentation improvements, benchmark presets, and new sandbox/provider enhancements—are welcome.

## Development Setup

Prerequisites: **Node.js >= 22.18** and **npm** (optional: **Docker** for testing the Piston container sandbox).

```bash
git clone https://github.com/YOUR_GITHUB_USERNAME/algosynth-workbench.git
cd algosynth-workbench
npm ci
cp .env.example .env
# Add your LLM provider API key in .env
npm run dev
```

## Verification Checks

Run all three checks before opening a pull request:

```bash
npm run lint   # TypeScript type-checking
npm test       # Vitest unit, QuickJS sandbox escape, trace, fuzz & mocked pipeline tests
npm run build  # Production Vite bundle
```

## Guidelines

1. **Keep sandbox isolation strict:** Never introduce `node:vm`, `eval`, or `new Function` on the server. All untrusted or model-generated JavaScript must execute inside `quickjs-emscripten` WASM with memory, stack, and interrupt limits (or an external isolated container sandbox such as Piston).
2. **Stay honest about verification:** Never mark unexecuted languages as verified in the UI, API responses, or documentation.
3. **Validate boundaries with Zod:** Validate request payloads and LLM JSON outputs with Zod schemas rather than casting raw JSON with `as`.
4. **Never commit secrets:** Double-check `git diff` so `.env` files, API keys, or local tokens are never staged.
5. **Add tests for behavior changes:** Include Vitest coverage in `tests/core.test.ts` for new sandbox helpers, parsers, schemas, or pipeline logic.
6. **Keep PRs focused:** One logical change per pull request makes review fast and safe.

## Reporting Bugs & Suggesting Features

- For bugs or feature requests, open an issue using the GitHub issue templates.
- For **security vulnerabilities** (sandbox escapes, auth/rate-limit bypasses, key exposure), do **not** open a public issue—follow [SECURITY.md](./SECURITY.md) instead.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
