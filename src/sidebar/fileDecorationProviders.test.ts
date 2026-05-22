import * as vscode from 'vscode';
import {
  ADDED,
  CHANGE_TYPE_QUERY_KEY,
  DELETED,
  HAS_COMMENTS_QUERY_KEY,
  MODIFIED,
  RENAMED,
  buildChangedFileResourceUri,
  changeTypeDecorationProvider,
  hasCommentsDecorationProvider,
} from './fileDecorationProviders';

describe('fileDecorationProviders', () => {
  const token = {} as vscode.CancellationToken;

  beforeEach(() => {
    (vscode as any).__reset();
  });

  it.each([
    [ADDED, { new_file: true, deleted_file: false, renamed_file: false }],
    [DELETED, { new_file: false, deleted_file: true, renamed_file: false }],
    [RENAMED, { new_file: false, deleted_file: false, renamed_file: true }],
    [MODIFIED, { new_file: false, deleted_file: false, renamed_file: false }],
  ])('encodes %s changed-file metadata on the resource uri', (changeType, flags) => {
    const uri = buildChangedFileResourceUri(
      'src/example.ts',
      {
        old_path: 'src/example.ts',
        new_path: 'src/example.ts',
        diff: '',
        ...flags,
      } as any,
      true,
    );

    expect(uri.path).toBe('src/example.ts');
    expect(uri.query).toContain(`${CHANGE_TYPE_QUERY_KEY}=${changeType}`);
    expect(uri.query).toContain(`${HAS_COMMENTS_QUERY_KEY}=true`);
  });

  it('adds a comment badge when the file has discussions', () => {
    const decoration = hasCommentsDecorationProvider.provideFileDecoration(
      vscode.Uri.file('src/example.ts').with({ query: `${HAS_COMMENTS_QUERY_KEY}=true` }),
      token,
    );

    expect(decoration).toEqual({ badge: '💬' });
  });

  it('adds the expected change-type badge and color', () => {
    const added = changeTypeDecorationProvider.provideFileDecoration(
      vscode.Uri.file('src/example.ts').with({ query: `${CHANGE_TYPE_QUERY_KEY}=${ADDED}` }),
      token,
    );
    const deleted = changeTypeDecorationProvider.provideFileDecoration(
      vscode.Uri.file('src/example.ts').with({ query: `${CHANGE_TYPE_QUERY_KEY}=${DELETED}` }),
      token,
    );
    const renamed = changeTypeDecorationProvider.provideFileDecoration(
      vscode.Uri.file('src/example.ts').with({ query: `${CHANGE_TYPE_QUERY_KEY}=${RENAMED}` }),
      token,
    );
    const modified = changeTypeDecorationProvider.provideFileDecoration(
      vscode.Uri.file('src/example.ts').with({ query: `${CHANGE_TYPE_QUERY_KEY}=${MODIFIED}` }),
      token,
    );

    expect(added).toEqual({
      badge: 'A',
      color: new vscode.ThemeColor('gitDecoration.addedResourceForeground'),
    });
    expect(deleted).toEqual({
      badge: 'D',
      color: new vscode.ThemeColor('gitDecoration.deletedResourceForeground'),
    });
    expect(renamed).toEqual({
      badge: 'R',
      color: new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'),
    });
    expect(modified).toEqual({ badge: 'M' });
  });
});