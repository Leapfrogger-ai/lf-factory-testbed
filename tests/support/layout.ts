import { posix } from 'node:path';

const FORBIDDEN = ['tests', 'preview'];

// Static imports and re-exports (`... from '<spec>'`) and dynamic imports (`import('<spec>')`).
const SPECIFIER = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/** `"<file>: <specifier>"` for every relative import in these files that resolves under tests/ or preview/. */
export function importsIntoForbiddenDirs(files: { file: string; text: string }[]): string[] {
  const found: string[] = [];
  for (const { file, text } of files) {
    for (const match of text.matchAll(SPECIFIER)) {
      const specifier = match[1] ?? match[2]!;
      if (!specifier.startsWith('.')) continue;
      const top = posix.normalize(posix.join(posix.dirname(file), specifier)).split('/')[0]!;
      if (FORBIDDEN.includes(top)) found.push(`${file}: ${specifier}`);
    }
  }
  return found;
}
