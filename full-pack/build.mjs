#!/usr/bin/env node
// build.mjs — inline data/engine/narrative/workflow/app into ONE self-contained HTML file that opens
// from file:// with no server, no network and no dependencies. This is the artifact you demo with.
//
// Usage: node build.mjs   ->  dist/client-scenario-studio.html

import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'demo', 'src');
const OUT = join(here, 'dist', 'client-scenario-studio.html');
const ORDER = ['data.js', 'engine.js', 'narrative.js', 'workflow.js', 'app.js'];

const strip = src => src
  .replace(/^import\s+\{[^}]*\}\s+from\s+'[^']+';\s*$/gm, '')
  .replace(/^export\s+(?=(?:const|let|function|class)\b)/gm, '');

const parts = ORDER.map(f => `// ---- ${f} ----\n${strip(readFileSync(join(SRC, f), 'utf8'))}`);
const js = parts.join('\n;\n');
const leftover = js.match(/^\s*(?:import|export)\b.*$/m);
if (leftover) throw new Error(`Un-inlinable module syntax left behind: ${leftover[0]}`);

const html = readFileSync(join(SRC, 'index.html'), 'utf8');
const tag = '<script type="module" src="./app.js"></script>';
if (!html.includes(tag)) throw new Error('index.html is missing the module script tag');

// Replacer must be a function: a replacement *string* would interpret `$'` sequences in the source
// (e.g. path = '$') as "the text after the match" and corrupt the bundle.
const bundle = html.replace(tag, () => `<script>\n(function () {\n"use strict";\n${js}\n})();\n</script>`);
mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(OUT, bundle);
const sha = createHash('sha256').update(bundle).digest('hex').slice(0, 16);
console.log(`built ${OUT} (${(bundle.length / 1024).toFixed(1)} KB, sha256:${sha}...)`);
// Fail the build if the inlined bundle does not parse (a broken demo is worse than no demo).
import { spawnSync } from 'node:child_process';
const tmp = join(tmpdir(), `proof-pack-bundle-${process.pid}.js`);
writeFileSync(tmp, bundle.slice(bundle.indexOf('<script>') + 8, bundle.lastIndexOf('</script>')));
const check = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
rmSync(tmp, { force: true });
if (check.status !== 0) { console.error('Bundle syntax check FAILED:\n' + check.stderr); process.exit(1); }
console.log('bundle syntax OK');
