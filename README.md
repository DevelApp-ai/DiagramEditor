# DiagramEditor

A draw.io-compatible diagram editor exposed as an **MCP (Model Context Protocol) server**. MCP clients can create and edit node/edge diagrams through tool calls; diagrams import and export as JSON and as draw.io (mxGraphModel XML).

## Project Status

Core domain, JSON + draw.io XML persistence, an MCP server (stdio transport), and CI quality gates are in place. **Not production ready**: no tag or GitHub Release exists, and installable artifacts, independent compatibility, operations, release metadata, branch-protection verification, and final sign-off remain tracked in [#112](https://github.com/DevelApp-ai/DiagramEditor/issues/112). See [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) and the [acceptance criteria](./docs/ACCEPTANCE_CRITERIA.md).

## Quick Start

```bash
npm install
npm run build
npm start
```

`npm install` also installs a pre-commit hook (secret scan + eslint on staged files). `npm start` runs the MCP server on stdio. The client configuration is:

```json
{
  "mcpServers": {
    "diagrameditor": { "command": "node", "args": ["dist/src/server/main.js"] }
  }
}
```

This describes the transport, not completed independent-client certification. MCP SDK or Inspector, target-agent, and draw.io desktop compatibility evidence remains blocking in [#118](https://github.com/DevelApp-ai/DiagramEditor/issues/118).

## MCP Tools

| Tool | Description |
|---|---|
| `create_diagram` | Create a new empty diagram, replacing the current one |
| `add_node` | Add a node (unique, non-empty `id`; `label`) |
| `add_edge` | Add an edge between two nodes (optional `label`) |
| `validate_diagram` | Validate id uniqueness and edge endpoint integrity |
| `export_json` | Export the diagram as JSON |
| `import_json` | Import and validate a diagram from JSON |
| `export_drawio` | Export the diagram as draw.io XML |
| `import_drawio` | Import and validate a diagram from draw.io XML |

Each connection holds one stateful editor session. Limits: 10,000 nodes/edges, 10,000-char strings, 1,000,000-char import payloads (JSON and XML).

## Agent Skill

Agent workflow and safety instructions are available in [`skills/diagrameditor/SKILL.md`](skills/diagrameditor/SKILL.md). Copy or link the `skills/diagrameditor` directory into an Agent Skills-compatible client's skills root as `diagrameditor`, so the client sees `diagrameditor/SKILL.md`, and configure the MCP server as shown above.

MCP provides the tools; the skill tells the agent how to use them safely. It covers session replacement, stable IDs, bulk imports, validation, and the current draw.io fidelity limits. A contract test keeps the skill synchronized with the MCP tool list.

## Library API

Beyond the MCP tools, the domain and persistence layers are importable directly:

```ts
import { createDiagram, addNode, addEdge } from './src/domain/diagram.js';
import { exportDiagramToJson, importDiagramFromJson } from './src/persistence/json.js';
import { exportDiagramToDrawioXml, importDiagramFromDrawioXml } from './src/persistence/drawio.js';
```

draw.io XML support covers the vertex/edge subset with labels; geometry and styles are not preserved (see [Architecture](./docs/ARCHITECTURE.md)).

## Development

```bash
npm run lint
npm run typecheck
npm test
npm run test:coverage
```

Manual inspection example: `npx @modelcontextprotocol/inspector node dist/src/server/main.js`. This command is not attached acceptance evidence; see [#118](https://github.com/DevelApp-ai/DiagramEditor/issues/118).

## Documentation

- [Architecture](./docs/ARCHITECTURE.md)
- [Developer Setup](./docs/CONTRIBUTING.md)
- [Security Baseline](./docs/SECURITY_BASELINE.md)
- [Operations Runbook](./docs/OPERATIONS.md)
- [Release Strategy](./docs/RELEASE.md)
- [Production Sign-off Criteria](./docs/ACCEPTANCE_CRITERIA.md)
- [Changelog](./CHANGELOG.md)
- [Production Readiness Assessment](./PRODUCTION_READINESS.md)

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
