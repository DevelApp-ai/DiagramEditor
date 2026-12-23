#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const VERSION = String.raw`\d+\.\d+\.\d+`;
const TAG_PATTERN = new RegExp(`^v${VERSION}$`);
const HEADING_PATTERN = new RegExp(
  `^##\\s+\\[?(${VERSION})\\]?(?:\\s+-\\s+.*)?$`
);

export function extractReleaseNotes(changelog, tag) {
  const normalizedTag = String(tag).trim();
  if (!TAG_PATTERN.test(normalizedTag)) {
    throw new Error(`Release tag must have the exact form vX.Y.Z; received ${normalizedTag}`);
  }
  const version = normalizedTag.slice(1);
  const lines = String(changelog).split(/\r?\n/);
  const headingIndex = lines.findIndex(line => {
    const match = line.match(HEADING_PATTERN);
    return match?.[1] === version;
  });

  if (headingIndex < 0) {
    throw new Error(
      `CHANGELOG.md has no exact section for ${version}. ` +
      'Move the applicable Unreleased entries into that version heading before tagging.'
    );
  }

  const notes = [];
  for (let index = headingIndex + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      break;
    }
    notes.push(lines[index]);
  }

  while (notes.length > 0 && notes[0].trim() === '') {
    notes.shift();
  }
  while (notes.length > 0 && notes[notes.length - 1].trim() === '') {
    notes.pop();
  }
  if (notes.length === 0) {
    throw new Error(`CHANGELOG.md section ${version} is empty`);
  }

  return `${notes.join('\n')}\n`;
}

function runCli() {
  const [changelogPath, tag, outputPath] = process.argv.slice(2);
  if (!changelogPath || !tag) {
    throw new Error('Usage: node scripts/release-notes.mjs CHANGELOG.md vX.Y.Z [output.md]');
  }
  const notes = extractReleaseNotes(readFileSync(changelogPath, 'utf8'), tag);
  if (outputPath) {
    writeFileSync(outputPath, notes, 'utf8');
    console.log(`Wrote ${outputPath} for ${tag}`);
  } else {
    process.stdout.write(notes);
  }
}

const isMain = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  try {
    runCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
