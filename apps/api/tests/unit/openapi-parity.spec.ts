import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const API_SRC = path.join(REPO_ROOT, 'apps/api/src');
const OPENAPI_PATH = path.join(REPO_ROOT, 'docs/OPENAPI_SPEC.yaml');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.controller.ts') || entry.name.endsWith('.module.ts')) out.push(full);
  }
  return out;
}

const norm = (p: string) => p.replace(/\{[^}]+\}/g, '{}');

function extractNestRoutes(): Set<string> {
  const result = new Set<string>();
  for (const file of walk(API_SRC)) {
    const src = fs.readFileSync(file, 'utf8');
    const ctrlRe = /@Controller\(([^)]*)\)[\s\S]*?(?=(?:@Controller\(|$))/g;
    let m: RegExpExecArray | null;
    while ((m = ctrlRe.exec(src))) {
      const base = m[1].match(/['"`]([^'"`]*)['"`]/)?.[1] ?? '';
      const rtRe = /@(Get|Post|Patch|Put|Delete)\(([^)]*)\)/g;
      let rm: RegExpExecArray | null;
      while ((rm = rtRe.exec(m[0]))) {
        const sub = rm[2].match(/['"`]([^'"`]*)['"`]/)?.[1] ?? '';
        let full = '/' + [base, sub].filter(Boolean).join('/');
        full = full.replace(/\/+/g, '/').replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
        if (full.length > 1 && full.endsWith('/')) full = full.slice(0, -1);
        result.add(`${rm[1].toUpperCase()} ${norm(full)}`);
      }
    }
  }
  return result;
}

function extractOpenApiOps(): { all: Set<string>; planned: Set<string>; pathCount: number } {
  const spec = fs.readFileSync(OPENAPI_PATH, 'utf8');
  const compIdx = spec.indexOf('\ncomponents:');
  const pathsSection = compIdx >= 0 ? spec.slice(0, compIdx) : spec;
  const all = new Set<string>();
  const planned = new Set<string>();
  let curPath: string | null = null;
  let curOp: string | null = null;
  const seenPaths = new Set<string>();

  for (const line of pathsSection.split('\n')) {
    const pm = line.match(/^  (\/[^:]+):\s*$/);
    if (pm) {
      curPath = pm[1].trim();
      curOp = null;
      seenPaths.add(curPath);
      continue;
    }
    const mm = line.match(/^    (get|post|patch|put|delete):\s*$/);
    if (mm && curPath) {
      curOp = `${mm[1].toUpperCase()} ${norm(curPath)}`;
      all.add(curOp);
      continue;
    }
    if (curOp && line.includes('x-implementation-status: planned')) {
      planned.add(curOp);
    }
  }
  return { all, planned, pathCount: seenPaths.size };
}

describe('OpenAPI contract parity', () => {
  it('documents 100% of implemented NestJS controller routes in docs/OPENAPI_SPEC.yaml', () => {
    const nestRoutes = extractNestRoutes();
    const { all, planned, pathCount } = extractOpenApiOps();

    expect(nestRoutes.size).toBeGreaterThanOrEqual(164);
    expect(pathCount).toBeGreaterThan(100);

    const missing = [...nestRoutes].filter((r) => !all.has(r)).sort();
    expect(missing).toEqual([]);

    // Ensure no implemented route is falsely labeled planned
    const mislabeled = [...nestRoutes].filter((r) => planned.has(r)).sort();
    expect(mislabeled).toEqual([]);
  });
});
