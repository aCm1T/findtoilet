#!/usr/bin/env node
// Preserve the existing command while always applying audited overrides last.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const build = fileURLToPath(new URL('./build-catalog.py', import.meta.url));
execFileSync('python3', [build], { stdio: 'inherit' });
