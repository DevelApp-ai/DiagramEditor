import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../../scripts/release-notes.mjs';

const changelog = `# Changelog

## [Unreleased]

### Added
- Future entry that must not leak into a release.

## [0.2.0] - 2026-12-23

### Added
- Exact release entry.

### Fixed
- Exact release fix.

## 0.1.0 - 2026-09-25

### Added
- Old entry that must not leak into a release.
`;

describe('release notes extraction', () => {
  it('extracts only the exact bracketed version section', () => {
    const notes = extractReleaseNotes(changelog, 'v0.2.0');
    expect(notes).toContain('Exact release entry.');
    expect(notes).toContain('Exact release fix.');
    expect(notes).not.toContain('Future entry');
    expect(notes).not.toContain('Old entry');
  });

  it('supports an unbracketed version heading', () => {
    const notes = extractReleaseNotes(changelog, 'v0.1.0');
    expect(notes).toContain('Old entry');
    expect(notes).not.toContain('Exact release entry.');
  });

  it('refuses to fall back to Unreleased when the version is missing', () => {
    expect(() => extractReleaseNotes(changelog, 'v0.3.0')).toThrow(
      /no exact section for 0\.3\.0/
    );
  });

  it('rejects malformed tags and empty sections', () => {
    expect(() => extractReleaseNotes(changelog, '0.2.0')).toThrow(/vX\.Y\.Z/);
    expect(() =>
      extractReleaseNotes('## 0.2.0 - 2026-12-23\n\n## 0.1.0\n\n- Old\n', 'v0.2.0')
    ).toThrow(/empty/);
  });
});
