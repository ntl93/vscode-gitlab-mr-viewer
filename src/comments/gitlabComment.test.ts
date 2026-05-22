import * as vscode from 'vscode';
import { GitLabComment } from './gitlabComment';

describe('GitLabComment', () => {
  const note = {
    id: 'gid://gitlab/Note/1',
    author: { name: 'Alice', username: 'alice', avatarUrl: 'https://example.com/a.png' },
    createdAt: '2024-01-01T00:00:00Z',
    body: '```suggestion:-0+1\nhello\n```',
    bodyHtml: '',
    url: 'https://example.com/note',
    userPermissions: { resolveNote: true, adminNote: true, createNote: true },
    position: {
      positionType: 'text' as const,
      oldLine: null,
      newLine: 1,
      oldPath: 'a.ts',
      newPath: 'a.ts',
      diffRefs: { baseSha: 'a', headSha: 'b', startSha: 'c' },
    },
  };

  it('contextValue_includes_canAdmin_when_user_has_permission', () => {
    const comment = GitLabComment.fromGqlNote(note, {} as any);
    expect(comment.contextValue).toContain('canAdmin');
  });

  it('author_includes_at_username_when_available', () => {
    const comment = GitLabComment.fromGqlNote(note, {} as any);
    expect(comment.author.name).toBe('Alice (@alice)');
  });

  it('renderBody_converts_suggestion_blocks_to_markdown_diff', () => {
    const comment = GitLabComment.fromGqlNote(note, {} as any);
    expect(comment.body).toBeInstanceOf(vscode.MarkdownString);
    expect((comment.body as vscode.MarkdownString).value).toContain('```diff');
    expect((comment.body as vscode.MarkdownString).value).toContain('open suggestion on the web');
  });

  it('renderBody_styles_mentions_and_labels_outside_code', () => {
    const comment = GitLabComment.fromGqlNote(
      {
        ...note,
        body: '@alice fixed ~bug and `@inline ~code`',
      },
      {} as any,
    );

    expect((comment.body as vscode.MarkdownString).value).toContain('**`@alice`**');
    expect((comment.body as vscode.MarkdownString).value).toContain('**`~bug`**');
    expect((comment.body as vscode.MarkdownString).value).toContain('`@inline ~code`');
  });
});
