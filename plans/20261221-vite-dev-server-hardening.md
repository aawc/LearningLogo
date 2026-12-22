# Vite Dev Server Hardening Implementation Plan

> **For agentic workers:** Execute this plan sequentially using `subagent-driven-development` (`gpowers-implementer`, `gpowers-reviewer`, `gpowers-verifier`) or `executing-plans`. Tasks 1 through 4 depend sequentially on the RED -> GREEN -> Docs -> Verification state of the preceding task.

**Goal:** Harden Vite dev server defaults in `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vite.config.ts` to loopback-only (`host: '127.0.0.1'`) with DNS-rebinding protection enabled (`allowedHosts: []`), provide fail-closed environment variable opt-ins (`VITE_DEV_HOST`, `VITE_DEV_ALLOWED_HOSTS`), cover behavior with TDD unit tests, and update `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/README.md`.

**Architecture:** `LearningLogo` uses Vite 6 (`vite@^6.4.6`) for development (`vite`) and production bundling (`tsc --noEmit && vite build`), tested with Vitest 4 (`vitest@^4.1.12`) under `jsdom`. Extracting a pure exported helper `resolveDevServerOptions(env: NodeJS.ProcessEnv = process.env): DevServerOptions` directly inside `vite.config.ts` preserves `tsconfig.node.json` (`composite: true`, `include: ["vite.config.ts", "vitest.config.ts"]`) and `tsconfig.json` (`include: ["src", "tests"]`, `noUncheckedIndexedAccess: true`, `allowImportingTsExtensions: true`) compatibility with zero `tsconfig` modifications.

**Workspace:** `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo` (Git branch `main`)

---

## Pre-Flight Check / Workspace Verification

1. **Git Status & Branch (Checked)**: On branch `main`, Commit 1 is currently staged in the git index:
   - `M  package-lock.json`
   - `M  package.json`
   - `A  plans/20261221-vite-cve-2026-140097-remediation.md`
   Do **not** modify, unstage, or revert any of these staged files.
2. **Runtime & Tooling Verification**:
   - Host provides `/usr/bin/node` and `/bin/corepack` (`corepack npm ...`). Never probe or source `nvm`, `volta`, `asdf`, `fnm`, `.nvmrc`, `~/.bashrc`, or `~/.zshrc`.
   - `package.json` defines `"audit": "npm audit --audit-level=moderate"`. Because standalone `npm` is not on `$PATH` on this workstation, execute `corepack npm audit --audit-level=moderate` directly instead of `corepack npm run audit`.
3. **TypeScript & Module Compatibility (Verified)**:
   - `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tsconfig.json` (`include: ["src", "tests"]`) enables `allowImportingTsExtensions: true`, `noEmit: true`, `strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noUncheckedIndexedAccess: true`, and loads `@types/node` globally (no `"types"` filter). Importing `../../../vite.config.ts` from `tests/unit/config/vite_config.test.ts` matches existing test import conventions (`tests/unit/storage/project_manager.test.ts`, `tests/unit/ui/layout.test.ts`) and type-checks `vite.config.ts` (`__dirname`, `node:fs`, `node:path`, `process.env`, `NodeJS.ProcessEnv`) under `noUncheckedIndexedAccess: true`.
   - `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tsconfig.node.json` (`composite: true`, `strict: true`, `include: ["vite.config.ts", "vitest.config.ts"]`) does **not** set `allowImportingTsExtensions: true` or `noEmit: true`. Exporting `DevServerOptions` and `resolveDevServerOptions` directly from `vite.config.ts` avoids `TS6307` (unlisted file in composite project) and `TS4023` (unexported type in composite declaration).
   - Because `tsconfig.node.json` enables `"composite": true` and `*.tsbuildinfo` is not listed in `.gitignore`, invoking bare `tsc -p tsconfig.node.json --noEmit` emits an untracked `tsconfig.node.tsbuildinfo` file into the repository root. Use `corepack npm run typecheck` (which checks `vite.config.ts` transitively through `tests/unit/config/vite_config.test.ts`) and `corepack npm run build` (`tsc --noEmit && vite build`) for verification.
4. **Workspace Safety**: Never execute destructive git revert/restore commands or `rm`.

---

## Problem & Verified Root Cause / Risk Mechanism

- **Risk Mechanism (`vite.config.ts` lines 34–37):**
  `server.host` is unconditionally set to `'0.0.0.0'` and `server.allowedHosts` is unconditionally set to `true`. Binding to `0.0.0.0` exposes the Vite dev server on all network interfaces (LAN, VPN, shared networks) rather than loopback only, and `allowedHosts: true` disables Vite's `hostCheckMiddleware` DNS-rebinding defense so any `Host` header is accepted. Even after patching `CVE-2026-140097`, any developer running `corepack npm run dev` on a shared network remains exposed to unauthorized LAN access and DNS-rebinding attacks against the dev server.
- **Why It Existed (Chesterton's Fence):**
  Commit `fe3fdf1` (`build(vite): configure dev-server polling and host allowance for cloudtop`) added `host: '0.0.0.0'`, `allowedHosts: true`, and `watch.usePolling: true` so Cloudtop web proxies (`*.proxy.googlers.com`) would not receive HTTP 403 `Blocked request` errors and Linux hosts would not hit `ENOSPC` inotify watcher limits.
- **How the Fix Eliminates the Risk Without Breaking Workflows:**
  1. Preserves `port: 5173` and the full `watch` polling configuration (`usePolling: true`, `interval: 200`, `ignored: ['**/dist/**', '**/.git/**', '**/node_modules/**']`) so `ENOSPC` protection remains intact.
  2. Extracts `resolveDevServerOptions(env: NodeJS.ProcessEnv = process.env): DevServerOptions` in `vite.config.ts`:
     - `host`: Defaults to `'127.0.0.1'` (loopback-only; unset, whitespace-only, or `'false'`/`'FALSE'` `VITE_DEV_HOST` returns `'127.0.0.1'`). If `env.VITE_DEV_HOST` trimmed equals `'true'` (case-insensitive), returns `true`; if set to any other non-empty string, returns that trimmed string. Vite CLI `--host` / `--host 0.0.0.0` continues to override `server.host` via `mergeConfig(loadResult.config, inlineConfig)`.
     - `allowedHosts`: Defaults to `[]` (Vite's secure default allowing `localhost`, `*.localhost`, IP literals, and `server.host` while rejecting arbitrary `Host` headers). If `env.VITE_DEV_ALLOWED_HOSTS` is set, splits on `,`, trims each entry, drops empty entries, and **fails closed** by throwing an explicit `Error` if any entry (case-insensitive) is `'true'`, `'*'`, or a bare/malformed dot entry (`'.'`, `'..'`, `'...'`, `..*`) so misconfiguration cannot silently disable or bypass host header validation.
  3. Documents the secure defaults and explicit opt-ins (`VITE_DEV_ALLOWED_HOSTS`, `VITE_DEV_HOST`, `-- --host`) in `README.md`.

---

## Global Constraints & Scope Boundary

### Affected Files (Commit 2 Scope Only)

| Action | Absolute Path | Single Responsibility |
|---|---|---|
| Create (Done) | `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/plans/20261221-vite-dev-server-hardening.md` | Checked-in implementation plan (this file) |
| Create | `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/config/vite_config.test.ts` | TDD unit tests for `resolveDevServerOptions` and default `vite.config.ts` server settings |
| Modify | `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vite.config.ts` | Export `DevServerOptions`, `resolveDevServerOptions`, and wire `server: resolveDevServerOptions(process.env)` |
| Modify | `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/README.md` | Update dev server binding and `allowedHosts` documentation (lines 151, 279–281, 309–342) |

### Explicitly Out-of-Scope (Do Not Touch)

- Commit 1 staged files: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/package.json`, `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/package-lock.json`, `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/plans/20261221-vite-cve-2026-140097-remediation.md`.
- `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/scripts/pre_commit.sh`.
- `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/PROMPT.md`.
- `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tsconfig.json`, `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tsconfig.node.json`, `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vitest.config.ts`, `src/`, `pkg/`, `cmd/`, `.github/`.

---

## Review Focus

1. **Unchecked Indexing Under `tsconfig.json` (`noUncheckedIndexedAccess: true`):** Parsing `VITE_DEV_ALLOWED_HOSTS` with direct array indexing could fail `tsc --noEmit` -> mitigated by `.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0)`, verified in Task 2 and Task 4 (`corepack npm run typecheck`).
2. **Composite TypeScript Project Compatibility (`tsconfig.node.json`):** Returning an unexported type or importing an external helper `.ts` file from `vite.config.ts` would break `tsconfig.node.json` (`TS6307` / `TS4023`) -> mitigated by exporting `DevServerOptions` and `resolveDevServerOptions` directly from `vite.config.ts`, verified in Task 4 (`corepack npm run typecheck` and `corepack npm run build`).
3. **Fail-Closed Wildcard & Dot-Entry Bypass (`VITE_DEV_ALLOWED_HOSTS=true`, `*`, `.`, `..`):** Silently accepting `'true'`, `'*'`, or bare/malformed dot entries (`'.'`, `'..'`, which Vite treats as matching trailing-dot FQDNs) would weaken DNS-rebinding defense -> pinned by Task 1 `RED` tests asserting an explicit `Error` throw for standalone and comma-list wildcard and dot-only tokens.
4. **Ambient Environment Leakage in Unit Tests:** Importing `vite.config.ts` statically while `VITE_DEV_HOST` or `VITE_DEV_ALLOWED_HOSTS=*` is set in a developer shell could cause flaky assertions or top-level import errors -> pinned by Task 1 avoiding static top-level `vite.config.ts` imports, saving/deleting both env vars in `beforeEach`/`afterEach`, calling `vi.resetModules()`, and dynamically importing `../../../vite.config.ts`.
5. **Watcher `ENOSPC` Regression:** Removing or altering `watch` settings would reintroduce Linux/Cloudtop `ENOSPC` failures -> pinned by Task 1 asserting `port: 5173` and exact `watch` polling settings.

---

## Step-by-Step Execution Tasks

### Task 1: Author Failing TDD Unit Tests (`RED`) (To be executed by Implementer)

**Files:**
- Create: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/config/vite_config.test.ts`
- Read-Only Reference: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vite.config.ts`, `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tsconfig.json`, `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/ci/deploy_workflow.test.ts`

**Dependencies:** None. Disjoint? No — Task 2 makes these tests pass.

**Interfaces:**
- Consumes: Planned exports from `../../../vite.config.ts`:
  - `export interface DevServerOptions` (`host: string | boolean`, `port: number`, `allowedHosts: string[]`, `watch: { usePolling: boolean; interval: number; ignored: string[] }`)
  - `export function resolveDevServerOptions(env?: NodeJS.ProcessEnv): DevServerOptions`
  - Default export `UserConfig` (`viteConfig.server`)
- Produces: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/config/vite_config.test.ts` verifying 5 concrete behaviors.

**Steps:**
- [ ] **Audit**: Confirm `tests/unit/config/` does not yet exist and inspect `tests/unit/storage/project_manager.test.ts` and `tsconfig.json` for `.ts` extension import conventions (`../../../vite.config.ts`) and `strict` + `noUncheckedIndexedAccess` compliance.
- [ ] **RED (Write Failing Test Suite)**: Create `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/config/vite_config.test.ts` using `describe`, `it`, `expect`, `beforeEach`, `afterEach`, `vi` from `'vitest'` covering:
  1. **Default options (`resolveDevServerOptions({})`)**: Returns `{ host: '127.0.0.1', port: 5173, allowedHosts: [], watch: { usePolling: true, interval: 200, ignored: ['**/dist/**', '**/.git/**', '**/node_modules/**'] } }`.
  2. **Default exported config when env vars are unset**: Save `process.env.VITE_DEV_HOST` and `process.env.VITE_DEV_ALLOWED_HOSTS` in `beforeEach` (restoring in `afterEach`), delete both from `process.env`, call `vi.resetModules()`, dynamically `await import('../../../vite.config.ts')`, and assert `config.default.server?.host === '127.0.0.1'`, `config.default.server?.host !== '0.0.0.0'`, `config.default.server?.allowedHosts` equals `[]` and `!== true`, `config.default.server?.port === 5173`, and `config.default.server?.watch` equals `{ usePolling: true, interval: 200, ignored: ['**/dist/**', '**/.git/**', '**/node_modules/**'] }`.
  3. **Explicit `VITE_DEV_HOST` opt-ins**:
     - `resolveDevServerOptions({ VITE_DEV_HOST: '0.0.0.0' }).host` equals `'0.0.0.0'`
     - `resolveDevServerOptions({ VITE_DEV_HOST: ' 0.0.0.0 ' }).host` equals `'0.0.0.0'`
     - `resolveDevServerOptions({ VITE_DEV_HOST: '  192.168.1.10  ' }).host` equals `'192.168.1.10'`
     - `resolveDevServerOptions({ VITE_DEV_HOST: 'true' }).host` equals `true`
     - `resolveDevServerOptions({ VITE_DEV_HOST: 'TRUE' }).host` equals `true`
     - `resolveDevServerOptions({ VITE_DEV_HOST: 'false' }).host` equals `'127.0.0.1'`
     - `resolveDevServerOptions({ VITE_DEV_HOST: 'FALSE' }).host` equals `'127.0.0.1'`
     - `resolveDevServerOptions({ VITE_DEV_HOST: '' }).host` equals `'127.0.0.1'`
     - `resolveDevServerOptions({ VITE_DEV_HOST: '   ' }).host` equals `'127.0.0.1'`
  4. **Explicit `VITE_DEV_ALLOWED_HOSTS` allowlist**:
     - `resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: ' .proxy.example.com, dev.internal , ' }).allowedHosts` equals `['.proxy.example.com', 'dev.internal']`
     - `resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: ' ,  , ' }).allowedHosts` equals `[]`
     - `resolveDevServerOptions({ VITE_DEV_ALLOWED_HOSTS: undefined }).allowedHosts` equals `[]`
  5. **Fail-closed guard on wildcard/bypass and malformed dot tokens**:
     - Calling `resolveDevServerOptions` with `VITE_DEV_ALLOWED_HOSTS` set to `'true'`, `'TRUE'`, `'*'`, `'.proxy.example.com, *'`, or `'dev.internal, true'` throws an `Error` matching `/cannot disable host checking/i`.
     - Calling `resolveDevServerOptions` with `VITE_DEV_ALLOWED_HOSTS` set to `'.'`, `'..'`, `'...'`, or `'.proxy.example.com, .'` throws an `Error` matching `/bare or malformed dot/i`.
- [ ] **Verify RED Failure**: Run `CI=1 corepack npm run test -- tests/unit/config/vite_config.test.ts` and confirm `[FAIL]` (non-zero exit code) before editing `vite.config.ts`.

---

### Task 2: Harden `vite.config.ts` (`GREEN`) (To be executed by Implementer)

**Files:**
- Modify: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vite.config.ts`
- Test: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/config/vite_config.test.ts`

**Dependencies:** Task 1 must complete and confirm `RED` failure first.

**Interfaces:**
- Consumes: Existing `vite.config.ts` (`defineConfig`, `inject-sw-version` plugin using `__dirname`, `node:fs`, `node:path`, `build` options, `port: 5173`, and `watch` polling options).
- Produces:
  - `export interface DevServerOptions` assignable to Vite's `ServerOptions` (`host: string | boolean`, `port: number`, `allowedHosts: string[]`, `watch: { usePolling: boolean; interval: number; ignored: string[] }`).
  - `export function resolveDevServerOptions(env: NodeJS.ProcessEnv = process.env): DevServerOptions` implementing the exact host, allowlist, fail-closed wildcard guard (`'true'`, `'*'`), port, and watch invariants.
  - `export default defineConfig({ ..., server: resolveDevServerOptions(process.env) })`.

**Steps:**
- [ ] **Audit**: Re-read `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vite.config.ts` lines 1–44 to confirm `base`, `define`, `plugins`, and `build` blocks remain byte-for-byte unchanged.
- [ ] **GREEN (Implement Minimal Config Hardening)**:
  - Add `export interface DevServerOptions` and `export function resolveDevServerOptions(env: NodeJS.ProcessEnv = process.env): DevServerOptions` in `vite.config.ts`.
  - Implement `host` resolution: trim `env.VITE_DEV_HOST ?? ''`; if empty or lowercase equals `'false'` return `'127.0.0.1'`; if lowercase equals `'true'` return `true`; otherwise return the trimmed string.
  - Implement `allowedHosts` resolution: split `env.VITE_DEV_ALLOWED_HOSTS ?? ''` on `','`, `.map((entry) => entry.trim())`, `.filter((entry) => entry.length > 0)`; if any entry's lowercase equals `'true'` or `'*'`, throw `new Error('VITE_DEV_ALLOWED_HOSTS cannot disable host checking with "true" or "*"; specify explicit hostnames or leading-dot domain suffixes (e.g. ".proxy.example.com").')`; if `/^\.+$/.test(entry) || entry.startsWith('..')`, throw `new Error('VITE_DEV_ALLOWED_HOSTS cannot contain bare or malformed dot entries ("." or ".."); specify explicit hostnames or leading-dot domain suffixes (e.g. ".proxy.example.com").')`; return the `string[]`.
  - Preserve `port: 5173` and `watch: { usePolling: true, interval: 200, ignored: ['**/dist/**', '**/.git/**', '**/node_modules/**'] }`.
  - Replace the literal `server: { ... }` block (lines 34–43) with `server: resolveDevServerOptions(process.env)`.
- [ ] **Verification**:
  - Run `CI=1 corepack npm run test -- tests/unit/config/vite_config.test.ts` and confirm `[PASS]` (all new tests green).
  - Run `corepack npm run typecheck` and confirm exit code `0`.

---

### Task 3: Sync `README.md` Documentation (To be executed by Implementer)

**Files:**
- Modify: `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/README.md` (lines 147–152, 265–289, 309–343)

**Dependencies:** Task 2 must complete first so documented code and env var names match the verified implementation.

**Interfaces:**
- Consumes: Finalized `resolveDevServerOptions` behavior (`host: '127.0.0.1'`, `allowedHosts: []`, `VITE_DEV_HOST`, `VITE_DEV_ALLOWED_HOSTS`, and `-- --host`) from `vite.config.ts`.
- Produces: Accurate `README.md` documentation with zero GitHub alert callout syntax, zero informal shorthand, and zero bare colored circles.

**Steps:**
- [ ] **Audit**: Read `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/README.md` lines 140–165 and 260–350 to confirm exact surrounding text and formatting.
- [ ] **Update Line 151 (Start Dev Server bullet)**: Document that `corepack npm run dev` runs Vite at `http://localhost:5173/` bound to loopback `127.0.0.1` by default, and note `VITE_DEV_HOST=0.0.0.0` or `-- --host 0.0.0.0` for explicit non-loopback binding.
- [ ] **Update Lines 265–289 (`ENOSPC` Repository-Level Solution snippet)**: Replace the stale `host: '0.0.0.0'` and `allowedHosts: true` snippet lines (279–281) with the hardened `resolveDevServerOptions(process.env)` wiring / default loopback (`host: '127.0.0.1'`, `port: 5173`, `allowedHosts: []`) while keeping the `watch` polling settings verbatim.
- [ ] **Update Lines 309–343 (`Remote Workstation & Web Proxy Host Blocking` and `Remote Workstation & Container Access`)**:
  - Replace the claim that `allowedHosts` is `true` and `host` is `'0.0.0.0'` by default with accurate documentation of the loopback-only default (`127.0.0.1`, `allowedHosts: []`).
  - Document SSH port-forwarding (`http://localhost:5173` works with defaults) vs. remote proxy / container opt-in via `VITE_DEV_ALLOWED_HOSTS=".proxy.example.com"` (comma-separated hostnames or leading-dot suffixes; `'true'`, `'*'`, and bare/malformed dot entries `'.'` / `'..'` are rejected fail-closed) and `VITE_DEV_HOST=0.0.0.0` (or `VITE_DEV_HOST=true` / `corepack npm run dev -- --host 0.0.0.0`).
- [ ] **Verification**: Run `rg -n "0\.0\.0\.0|allowedHosts|VITE_DEV" README.md` and confirm no stale claims remain stating that `vite.config.ts` defaults to `0.0.0.0` or `allowedHosts: true`, and verify zero GitHub alerts (`rg -n '\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]' README.md` returns 0 matches).

---

### Task 4: Full Verification, Independent Review & Commit Approval Gate (To be executed by Verifier, Reviewer & Orchestrator)

**Files:**
- Read-Only Verification Scope:
  - `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/plans/20261221-vite-dev-server-hardening.md`
  - `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/vite.config.ts`
  - `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/tests/unit/config/vite_config.test.ts`
  - `/usr/local/google/home/vakh/git/hub/aawc/LearningLogo/README.md`

**Dependencies:** Task 3 must complete first.

**Interfaces:**
- Consumes: Modified working tree (`vite.config.ts`, `tests/unit/config/vite_config.test.ts`, `README.md`, this plan).
- Produces: Raw `[PASS]` outputs across all checks, independent `gpowers-reviewer` `APPROVE`, independent `gpowers-verifier` report, and structured Commit 2 proposal awaiting explicit user approval.

**Steps:**
- [ ] **TypeScript Typecheck**: Run `corepack npm run typecheck` -> confirm exit code `0`.
- [ ] **Full Vitest Suite**: Run `CI=1 corepack npm run test` -> confirm exit code `0` with all test files and test cases passing (previous 44 files / 482 tests + new `tests/unit/config/vite_config.test.ts`).
- [ ] **Production Web Build**: Run `corepack npm run build` -> confirm exit code `0`.
- [ ] **Security Audit**: Run `corepack npm audit --audit-level=moderate` -> confirm exit code `0` (`found 0 vulnerabilities`).
- [ ] **Go Server & API Tests**: Run `go test -count=1 -v ./...` -> confirm exit code `0`.
- [ ] **Workspace Scope & Index Hygiene**: Run `git status --short` and `git diff --cached --name-only` -> confirm Commit 1's staged files (`package.json`, `package-lock.json`, `plans/20261221-vite-cve-2026-140097-remediation.md`) remain staged and unmodified in the working tree, `scripts/pre_commit.sh` and `PROMPT.md` remain untouched, and Commit 2's unstaged/untracked changes consist strictly of `vite.config.ts`, `tests/unit/config/vite_config.test.ts`, `README.md`, and `plans/20261221-vite-dev-server-hardening.md`.
- [ ] **Independent Code Review (`gpowers-reviewer`)**: Audit Commit 2 diff for spec compliance, fail-closed security invariants, TypeScript strictness, `README.md` accuracy, and strict Commit 1 / `PROMPT.md` / `scripts/pre_commit.sh` isolation.
- [ ] **Independent Verification (`gpowers-verifier`)**: Independently verify all commands pass on the final working tree.
- [ ] **Commit Proposal Gate (Orchestrator)**: Present results and structured Commit 2 message to the user and halt for explicit approval before staging/committing Commit 2. Both chat summary and commit body MUST include:
  - Verified root cause (`vite.config.ts` unconditionally setting `host: '0.0.0.0'` and `allowedHosts: true`), why it manifested (commit `fe3fdf1` added them for Cloudtop web proxies and `ENOSPC` watch polling), and how the fix eliminates it (loopback `'127.0.0.1'` and `allowedHosts: []` defaults with explicit fail-closed opt-ins).
  - Reference to `plans/20261221-vite-dev-server-hardening.md`.
  - **Non-visual exemption note**: Dev server configuration, unit tests, and `README.md` documentation updates only; no UI, layout, or visual rendering changes, so before/after screenshots are not applicable.
  - Omit `TAG=agy` and `CONV=<id>`.
