import type { FileChanges } from './github/eventParser.ts';

/**
 * Which project each path in the repo belongs to. First matching prefix wins; anything unmatched counts as
 * "Other files". These are examples: replace them with the folders in your own repo.
 */
const PROJECTS: [prefix: string, name: string][] = [
  ['apps/mobile/', 'Mobile app'],
  ['apps/web/', 'Web app'],
  ['docs/', 'Docs'],
  ['.github/', 'CI'],
];
export const OTHER = 'Other files';

export const PROJECT_NAMES = [...new Set(PROJECTS.map(([, name]) => name)), OTHER].sort();

export function projectOf(path: string): string {
  return PROJECTS.find(([prefix]) => path.startsWith(prefix))?.[1] ?? OTHER;
}

/** The path inside its project folder: "apps/mobile/app.js" → "app.js". */
export function shortPath(path: string): string {
  const prefix = PROJECTS.find(([p]) => path.startsWith(p))?.[0];
  return prefix?.endsWith('/') ? path.slice(prefix.length) : path;
}

/** Distinct projects touched by these paths, in a stable order. */
export function projectsOf(paths: string[]): string[] {
  return [...new Set(paths.map(projectOf))].sort();
}

/** Splits a push's file changes per project, biggest project first. */
export function groupByProject(files: FileChanges): [project: string, files: FileChanges][] {
  const groups = new Map<string, FileChanges>();
  for (const kind of ['added', 'modified', 'removed'] as const) {
    for (const path of files[kind]) {
      const project = projectOf(path);
      if (!groups.has(project)) groups.set(project, { added: [], modified: [], removed: [] });
      groups.get(project)![kind].push(path);
    }
  }
  const size = (f: FileChanges) => f.added.length + f.modified.length + f.removed.length;
  return [...groups].sort((a, b) => size(b[1]) - size(a[1]) || a[0].localeCompare(b[0]));
}
