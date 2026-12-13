#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const ignoredDirectories = new Set(['.git', 'node_modules', 'dist', 'build']);
const markdownFiles = [];

function collectMarkdown(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) collectMarkdown(fullPath);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) markdownFiles.push(fullPath);
  }
}

function removeFencedCode(markdown) {
  return markdown.replace(/^\s*(```|~~~)[^\n]*\n[\s\S]*?^\s*\1\s*$/gm, match => match.replace(/[^\n]/g, ' '));
}

function targetFromMarkdownLink(rawTarget) {
  let target = rawTarget.trim();
  if (target.startsWith('<')) {
    const end = target.indexOf('>');
    if (end >= 0) target = target.slice(1, end);
  } else {
    target = target.split(/\s+['"]/, 1)[0];
  }
  return target.trim();
}

collectMarkdown(root);
const failures = [];

for (const file of markdownFiles) {
  const relativeFile = path.relative(root, file);
  const markdown = removeFencedCode(fs.readFileSync(file, 'utf8'));
  const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;
  let match;

  while ((match = linkPattern.exec(markdown))) {
    const target = targetFromMarkdownLink(match[1]);
    if (!target || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(target)) continue;
    if (target.startsWith('#') || target.startsWith('/')) continue; // In-page or application route.

    const pathPart = target.split('#', 1)[0].split('?', 1)[0];
    if (!pathPart) continue;

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(pathPart);
    } catch {
      failures.push(`${relativeFile}: invalid percent-encoding in link target "${target}"`);
      continue;
    }

    const resolved = path.resolve(path.dirname(file), decodedPath);
    if (!resolved.startsWith(`${root}${path.sep}`) && resolved !== root) {
      failures.push(`${relativeFile}: link leaves repository "${target}"`);
      continue;
    }
    if (!fs.existsSync(resolved)) failures.push(`${relativeFile}: missing target "${target}"`);
  }
}

if (failures.length) {
  process.stderr.write(`Found ${failures.length} broken local Markdown link(s):\n`);
  for (const failure of failures) process.stderr.write(`- ${failure}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Checked local Markdown links in ${markdownFiles.length} files; no missing targets found.\n`);
}\n