import { register } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const rootDir = process.cwd();
const srcDir = path.join(rootDir, 'src');

function resolveFileCandidate(filePath) {
  const candidates = [
    filePath,
    `${filePath}.ts`,
    `${filePath}.tsx`,
    path.join(filePath, 'index.ts'),
    path.join(filePath, 'index.tsx'),
  ];
  for (const cand of candidates) {
    if (existsSync(cand) && statSync(cand).isFile()) {
      return pathToFileURL(cand).href;
    }
  }
  return null;
}

const hooksSource = `
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const srcDir = ${JSON.stringify(srcDir)};

function resolveCandidate(filePath) {
  const candidates = [
    filePath,
    filePath + '.ts',
    filePath + '.tsx',
    path.join(filePath, 'index.ts'),
    path.join(filePath, 'index.tsx'),
  ];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) {
      return pathToFileURL(c).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const target = path.join(srcDir, specifier.slice(2));
    const url = resolveCandidate(target);
    if (url) return { url, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const target = path.resolve(parentDir, specifier);
    const url = resolveCandidate(target);
    if (url) return { url, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(hooksSource)}`);
void resolveFileCandidate;
