import * as vscode from 'vscode';
import { CommentingRangeProvider } from './commentingRangeProvider';
import { toReviewUri } from '../review/reviewUri';

const mrVersion = {
  id: 1,
  base_commit_sha: 'base',
  head_commit_sha: 'head',
  start_commit_sha: 'start',
  diffs: [
    {
      old_path: 'a.ts',
      new_path: 'a.ts',
      new_file: false,
      deleted_file: false,
      renamed_file: false,
      diff: '@@ -1,2 +1,3 @@\n line1\n+line2\n line3',
    },
  ],
};

const documentFor = (uri: vscode.Uri, lines: string[]) => ({
  uri,
  lineCount: lines.length,
  lineAt(index: number) {
    return { isEmptyOrWhitespace: !lines[index].trim() };
  },
}) as any;

describe('CommentingRangeProvider', () => {
  it('returns_full_range_for_old_side_document', () => {
    const provider = new CommentingRangeProvider(2, 1, mrVersion as any);
    const ranges = provider.provideCommentingRanges(
      documentFor(
        toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2, path: 'a.ts', commit: 'base' }),
        ['line1', 'line2'],
      ),
    );
    expect(ranges).toHaveLength(1);
    expect(ranges[0].start.line).toBe(0);
    expect(ranges[0].end.line).toBe(1);
  });

  it('returns_added_and_unchanged_lines_for_new_side_document', () => {
    const provider = new CommentingRangeProvider(2, 1, mrVersion as any);
    const ranges = provider.provideCommentingRanges(
      documentFor(
        toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2, path: 'a.ts', commit: 'head' }),
        ['line1', 'line2', 'line3'],
      ),
    );
    expect(ranges).toHaveLength(3);
    expect(ranges[0].start.line).toBe(0);
    expect(ranges[1].start.line).toBe(1);
    expect(ranges[2].start.line).toBe(2);
  });

  it('returns_empty_for_non_review_uri_scheme', () => {
    const provider = new CommentingRangeProvider(2, 1, mrVersion as any);
    const ranges = provider.provideCommentingRanges(documentFor(vscode.Uri.file('/tmp/a.ts'), ['line1']));
    expect(ranges).toEqual([]);
  });
});
