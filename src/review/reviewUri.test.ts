import * as vscode from 'vscode';
import { fromReviewUri, isEmptyReviewUri, toReviewUri } from './reviewUri';

describe('reviewUri', () => {
  it('round_trips_review_uri', () => {
    const uri = toReviewUri({
      repositoryRoot: '/repo',
      projectId: 1,
      mrId: 2,
      path: 'src/file.ts',
      commit: 'abc123',
    });

    expect(fromReviewUri(uri)).toEqual({
      repositoryRoot: '/repo',
      projectId: 1,
      mrId: 2,
      path: 'src/file.ts',
      commit: 'abc123',
    });
  });

  it('treats_missing_path_or_commit_as_empty_file_uri', () => {
    expect(isEmptyReviewUri(toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2 }))).toBe(true);
    expect(
      isEmptyReviewUri(
        toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2, path: 'a.ts' }),
      ),
    ).toBe(true);
  });
});
