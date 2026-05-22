import { MergeRequestVersion, type MergeRequestDiffFile } from '../gitlab/types';

type AddedLine = { type: 'ADDED'; newLine: number };
type RemovedLine = { type: 'REMOVED'; oldLine: number };
type UnchangedLine = { type: 'UNCHANGED'; oldLine: number; newLine: number };

export type HunkLine = AddedLine | RemovedLine | UnchangedLine;

const parseHeader = (header: string): { oldStart: number; newStart: number } | undefined => {
  const match = header.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
  if (!match) return undefined;
  return {
    oldStart: Number(match[1]),
    newStart: Number(match[2]),
  };
};

const rawHunks = (diffText: string): string[] => {
  const segments = diffText.match(/@@ [^@]+ @@[\s\S]*?(?=(?:\n@@ )|$)/g);
  return segments ?? [];
};

export function parseHunks(diffText: string): HunkLine[] {
  return rawHunks(diffText).flatMap(hunk => {
    const [header, ...bodyLines] = hunk.split('\n');
    const start = parseHeader(header);
    if (!start) return [];

    let oldLine = start.oldStart;
    let newLine = start.newStart;
    const parsed: HunkLine[] = [];

    for (const line of bodyLines) {
      if (!line || line.startsWith('\\')) continue;
      const prefix = line[0];
      if (prefix === '+') {
        parsed.push({ type: 'ADDED', newLine });
        newLine += 1;
        continue;
      }
      if (prefix === '-') {
        parsed.push({ type: 'REMOVED', oldLine });
        oldLine += 1;
        continue;
      }
      if (prefix === ' ') {
        parsed.push({ type: 'UNCHANGED', oldLine, newLine });
        oldLine += 1;
        newLine += 1;
      }
    }

    return parsed;
  });
}

const findDiff = (
  mrVersion: MergeRequestVersion,
  matcher: (diff: MergeRequestDiffFile) => boolean,
): MergeRequestDiffFile | undefined => mrVersion.diffs.find(matcher);

export function getAddedLinesForFile(mrVersion: MergeRequestVersion, newPath: string): number[] {
  const diff = findDiff(mrVersion, file => file.new_path === newPath);
  if (!diff) return [];
  return parseHunks(diff.diff)
    .filter((line): line is AddedLine => line.type === 'ADDED')
    .map(line => line.newLine);
}

export function getCommentableLinesForNewFile(mrVersion: MergeRequestVersion, newPath: string): number[] {
  const diff = findDiff(mrVersion, file => file.new_path === newPath);
  if (!diff) return [];
  return parseHunks(diff.diff)
    .filter((line): line is AddedLine | UnchangedLine => line.type === 'ADDED' || line.type === 'UNCHANGED')
    .map(line => line.newLine);
}

export function getOldLineForNewUnchangedLine(
  mrVersion: MergeRequestVersion,
  newPath: string,
  newLine: number,
): number | undefined {
  const diff = findDiff(mrVersion, file => file.new_path === newPath);
  if (!diff) return undefined;
  const hunks = parseHunks(diff.diff);
  const unchanged = hunks.find(
    (line): line is UnchangedLine => line.type === 'UNCHANGED' && line.newLine === newLine,
  );
  return unchanged?.oldLine;
}

export function getNewLineForOldUnchangedLine(
  mrVersion: MergeRequestVersion,
  oldPath: string,
  oldLine: number,
): number | undefined {
  const diff = findDiff(mrVersion, file => file.old_path === oldPath);
  if (!diff) return undefined;

  const hunks = parseHunks(diff.diff);
  const unchanged = hunks.find(
    (line): line is UnchangedLine => line.type === 'UNCHANGED' && line.oldLine === oldLine,
  );
  if (unchanged) {
    return unchanged.newLine;
  }

  let offset = 0;
  for (const line of hunks) {
    if (line.type === 'ADDED') {
      offset += 1;
      continue;
    }
    if (line.type === 'REMOVED') {
      offset -= 1;
      continue;
    }
    if (line.oldLine > oldLine) {
      return oldLine + offset;
    }
  }

  const lastLine = [...hunks].reverse().find(line => 'oldLine' in line) as
    | RemovedLine
    | UnchangedLine
    | undefined;
  if (!lastLine || lastLine.oldLine < oldLine) {
    return undefined;
  }

  return oldLine + offset;
}
