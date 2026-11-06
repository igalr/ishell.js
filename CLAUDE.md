# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

`redleaf-ishell` is a Node.js library for building REST APIs that run both locally (Express + interactive CLI) and as AWS Lambda functions. The same `APIInterface` tree serves all runtimes — the library normalizes each event source into a common format and routes it through the same execution path.

It is written in TypeScript and published via tsup as CJS + ESM with `.d.ts` / `.d.cts` declarations for every module. (An older plain-JS implementation lived in `js/`; it was removed — see git history.)

## Repository Layout

```
src/
  API.ts               # Core APIInterface class + schema types (SchemaNode, Action, …)
  lambdaHandler.ts     # Lambda entry point — dispatches to handlers
  localServer.ts       # Express wrapper for local dev
  localCLI.ts          # Interactive readline CLI for local dev
  local.ts             # Example entry point (shows usage pattern)
  LambdaSimulatorAPI.ts# Sub-API that lets you POST a raw Lambda event locally
  OpenAPI.ts           # Auto-generates OpenAPI 3.0 JSON from schema tree
  response.ts          # Response types (ResponseJSON, ResponseText, etc.)
  errors.ts            # Typed error hierarchy (BaseError → NotFoundError, AuthError, …)
  exports.ts           # Root re-export surface ("redleaf-ishell")
  handlers/            # One class per AWS event source
  aws/                 # AWS-specific helpers (Kinesis)
  notifications/       # NotificationChannel, SNSPublisher
  __tests__/           # vitest suites
swagger/               # Bundled Swagger UI — served at /docs
skeleton/              # Starter template for new consumer projects (skeleton.zip)
tsconfig.json          # ES2022, NodeNext modules
tsconfig.build.json    # tsconfig minus tests, used by `npm run build`
tsup.config.ts         # Dual CJS+ESM build with declarations
pre-publish.js         # Writes dist/package.json for publishing
```

## Development Commands

```bash
npm install
npm run dev     # nodemon on dist/local.js  (requires a prior build)
npm start       # node dist/local.js
npm test        # vitest run
npm run build   # tsc → dist/  (unminified, for local dev/testing)
npm run hide    # tsup → dist/ + copy swagger/ + pre-publish.js (for publishing)
npm run publish # hide + npm publish dist/
```

`pre-publish.js` writes `dist/package.json`: drops `scripts`, `devDependencies` and `files`, and sets `main`/`module`/`types`/`exports` relative to `dist/` (which becomes the package root on `npm publish dist/`). The `"./*": "./*"` export keeps deep imports such as `redleaf-ishell/API.js` working, with types resolved from the sibling `.d.ts` / `.d.cts`.

## Core Architecture

### APIInterface (API.ts)

The API is a tree of schema nodes. Each node has:
- `action(params, body, headers)` — returns (sync or async) either a `Response` object (leaf) or another `APIInterface` (sub-tree, enabling nested routing)
- `method` — HTTP verb declared on the node
- `api: true, toplevel: true` — marks a node as a top-level API group; controls visibility in docs and is filtered by `ALLOW_API`/`DENY_API` env vars

`execute()` walks the path array, calling each node's `action` in turn. If an action returns an `APIInterface`, traversal continues into its schema.

### Input Handlers (handlers/)

`lambdaHandler.ts` calls `handlers.matchHandler(input)` which tries each handler's static `isXxx(input)` detector in order:

1. `LambdaURLHandler` — Lambda Function URL events (`requestContext.http`)
2. `ExpressURLHandler` — requests forwarded from the local Express server
3. `AmazonConnectHandler`, `KinesisHandler`, `S3Handler`, `SNSHandler`

Each handler normalizes the raw event into `.path`, `.params`, `.method`, `.payload`, `.headers`, and implements `processResponse()` to format the reply for that runtime.

### Response Types (response.ts)

All actions must return one of: `ResponseJSON`, `ResponseText`, `ResponseHTML`, `ResponseXML`, `ResponseCSV`, `ResponseJSON2CSV`. Call `.errorCode(n)` to set a non-200 status.

### Local Dev Modes

- **Express** (`localServer`): mounts all HTTP verbs, strips file extensions from paths, serves Swagger UI at `/docs`.
- **CLI** (`localCLI`): readline loop; input format is `seg1 seg2 --key value '<json-body>'`. Uses `ConsoleHandler`.

### OpenAPI Docs

`OpenAPI.ts` walks the schema tree recursively (calling `action()` on `api: true` nodes) to build an OpenAPI 3.0 document. Served at `/docs/?root=<topLevelKey>` by both the local server and the Lambda handler.

## Key Environment Variables

| Variable | Effect |
|---|---|
| `PORT` | Local server port (default 3001) |
| `JSON_BODY_LIMIT` | Max JSON request body size for the local server (default `10mb`) |
| `ALLOW_API` | Comma-separated list of top-level keys to expose; `all` (default) exposes everything |
| `DENY_API` | Comma-separated list to block; `all` blocks everything |
| `AWS_LOG_IO=true` | Log full Lambda input JSON (otherwise logs a truncated summary) |
| `AWS_LAMBDA_FUNCTION_NAME` | When set, appended to the API title in docs |

## Adding a New Endpoint

Follow the pattern in `src/local.ts`:
1. Add a node to a schema object with `method`, `description`, and `action`.
2. `action` receives `(params, body, headers)` and must return a `Response` subclass.
3. For nested APIs, return `new SomeAPIInterface()` from `action` and mark the node `api: true`.
4. Throw a `BaseError` subclass (e.g. `NotFoundError`, `AuthError`) for structured error responses.
