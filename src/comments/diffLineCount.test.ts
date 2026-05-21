import { getAddedLinesForFile, getNewLineForOldUnchangedLine } from './diffLineCount';

const mrVersion = {
  id: 1,
  base_commit_sha: 'base',
  head_commit_sha: 'head',
  start_commit_sha: 'start',
  diffs: [
    {
      old_path: 'a.txt',
      new_path: 'a.txt',
      new_file: false,
      deleted_file: false,
      renamed_file: false,
      diff: '@@ -1,3 +1,4 @@\n line1\n+line2\n line3\n line4',
    },
  ],
};

describe('diffLineCount', () => {
  it('getAddedLinesForFile_returns_added_line_numbers', () => {
    expect(getAddedLinesForFile(mrVersion, 'a.txt')).toEqual([2]);
  });

  it('getNewLineForOldUnchangedLine_maps_correctly', () => {
    expect(getNewLineForOldUnchangedLine(mrVersion, 'a.txt', 3)).toBe(4);
  });

  it('getNewLineForOldUnchangedLine_returns_undefined_beyond_hunk', () => {
    expect(getNewLineForOldUnchangedLine(mrVersion, 'a.txt', 99)).toBeUndefined();
  });
});
