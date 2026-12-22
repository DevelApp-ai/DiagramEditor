import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type DiagramDocument,
  validateDiagram
} from '../../src/domain/diagram.js';
import { toolDefinitions } from '../../src/mcp/tools.js';

const skill = readFileSync(
  new URL('../../skills/diagrameditor/SKILL.md', import.meta.url),
  'utf8'
);

describe('DiagramEditor agent skill', () => {
  it('has routing frontmatter', () => {
    const frontmatter = skill.match(
      /^---\r?\n([\s\S]*?)\r?\n---\r?\n/
    )?.[1];
    if (frontmatter === undefined) {
      throw new Error('SKILL.md must start with YAML frontmatter');
    }

    expect(frontmatter).toMatch(/^name: diagrameditor$/m);
    const description = frontmatter
      .match(/^description:\s*(.+)$/m)?.[1]
      ?.trim();
    if (!description) {
      throw new Error('SKILL.md must have a non-empty description');
    }

    expect(description).toContain('DiagramEditor MCP');
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it('documents every MCP tool', () => {
    for (const tool of toolDefinitions) {
      expect(skill).toContain(`\`${tool.name}\``);
    }
  });

  it('keeps critical session, limit, and format guidance', () => {
    const requiredGuidance = [
      'one stateful diagram per connection',
      'replace the current diagram',
      'geometry and styles are not preserved',
      '10,000 nodes',
      '10,000 edges',
      '1,000,000 characters'
    ];

    for (const guidance of requiredGuidance) {
      expect(skill).toContain(guidance);
    }
  });

  it('has a valid canonical JSON example', () => {
    const example = skill.match(
      /```json\r?\n([\s\S]*?)\r?\n```/
    )?.[1];
    if (example === undefined) {
      throw new Error('SKILL.md must contain a JSON example');
    }

    const diagram = JSON.parse(example) as DiagramDocument;
    expect(() => validateDiagram(diagram)).not.toThrow();
  });
});
