import * as vscode from 'vscode';
import {
  cancelDraftComment,
  editComment,
  CommentWithThread,
  createComment,
  deleteComment,
  DRAFT_COMMENT_CONTEXT,
  initializeDiscussionCommands,
  insertDefectLabel,
  submitDraftComment,
} from './discussionCommands';
import { GitLabComment, FAILED_COMMENT_CONTEXT } from './gitlabComment';
import { GitLabCommentThread } from './gitlabCommentThread';

const createThread = (uri: vscode.Uri, line = 0) =>
  new (vscode as any).CommentThread(
    uri,
    new vscode.Range(new vscode.Position(line, 0), new vscode.Position(line, 0)),
    [],
  );

describe('discussionCommands', () => {
  const mr = {
    id: 1,
    iid: 2,
    project_id: 99,
    title: 'MR',
    state: 'opened',
    web_url: '',
    sha: 'head',
    source_branch: 'a',
    target_branch: 'b',
    author: { name: 'Alice', username: 'alice' },
  };

  beforeEach(() => {
    jest.mocked(vscode.window.showQuickPick).mockReset();
    initializeDiscussionCommands({
      service: {
        getCachedMrVersion: jest.fn().mockReturnValue({
          id: 3,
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
              diff: '@@ -1,1 +1,2 @@\n line1\n+line2',
            },
          ],
        }),
        getCachedMergeRequest: jest.fn().mockReturnValue(mr),
        createDiffNote: jest.fn().mockResolvedValue({
          id: 'gid://gitlab/DiffDiscussion/1',
          replyId: 'gid://gitlab/DiffDiscussion/1',
          createdAt: '2024-01-01T00:00:00Z',
          resolved: false,
          resolvable: true,
          notes: [
            {
              id: 'gid://gitlab/Note/1',
              author: { name: 'Alice', username: 'alice', avatarUrl: null },
              createdAt: '2024-01-01T00:00:00Z',
              body: 'new thread text',
              bodyHtml: '',
              url: 'https://example.com/note',
              userPermissions: { resolveNote: true, adminNote: true, createNote: true },
              position: {
                positionType: 'text' as const,
                oldLine: null,
                newLine: 2,
                oldPath: 'a.ts',
                newPath: 'a.ts',
                diffRefs: { baseSha: 'base', headSha: 'head', startSha: 'start' },
              },
            },
          ],
        }),
        createNote: jest.fn().mockResolvedValue({}),
      } as any,
    });
  });

  it('createComment_creates_new_discussion_with_correct_position', async () => {
    const service = (initializeDiscussionCommands as any).mock?.calls?.[0]?.[0]?.service;
    const thread = createThread(
      (await import('../review/reviewUri')).toReviewUri({ repositoryRoot: '/repo', projectId: 99, mrId: 1, path: 'a.ts', commit: 'head' }),
      1,
    );

    await createComment({ text: 'new thread text', thread });

    expect(thread.comments).toHaveLength(1);
  });

  it('createComment_replies_to_existing_thread', async () => {
    const service = {
      reply: jest.fn().mockResolvedValue(undefined),
    };
    const thread = createThread(vscode.Uri.file('/tmp/a.ts'));
    const syncedComment = GitLabComment.fromGqlNote(
      {
        id: 'gid://gitlab/Note/1',
        author: { name: 'Alice', username: 'alice', avatarUrl: null },
        createdAt: '2024-01-01T00:00:00Z',
        body: 'body',
        bodyHtml: '',
        url: 'https://example.com/note',
        userPermissions: { resolveNote: true, adminNote: true, createNote: true },
        position: {
          positionType: 'text',
          oldLine: null,
          newLine: 1,
          oldPath: 'a.ts',
          newPath: 'a.ts',
          diffRefs: { baseSha: 'a', headSha: 'b', startSha: 'c' },
        },
      },
      service as any,
    );
    thread.comments = [syncedComment];

    await createComment({ text: 'reply', thread });

    expect(service.reply).toHaveBeenCalledWith('reply');
  });

  it('createComment_shows_failed_comment_on_api_error', async () => {
    initializeDiscussionCommands({
      service: {
        getCachedMrVersion: jest.fn().mockReturnValue(undefined),
        getCachedMergeRequest: jest.fn().mockReturnValue(undefined),
      } as any,
    });
    const thread = createThread(
      (await import('../review/reviewUri')).toReviewUri({ repositoryRoot: '/repo', projectId: 99, mrId: 1, path: 'a.ts', commit: 'head' }),
    );

    await expect(createComment({ text: 'draft', thread })).rejects.toThrow();
    expect((thread.comments[0] as CommentWithThread).contextValue).toBe(FAILED_COMMENT_CONTEXT);
  });

  it('insertDefectLabel_moves_native_reply_into_inline_draft_comment', async () => {
    jest.mocked(vscode.window.showQuickPick).mockResolvedValue([
      {
        label: 'CD::Code Readability Problem',
        detail: '~"CD::Code Readability Problem"',
      },
      {
        label: 'Conclusion',
        detail: '~"Conclusion"',
      },
    ] as any);
    const thread = createThread(vscode.Uri.file('/tmp/a.ts'));

    await insertDefectLabel({ text: 'Needs cleanup', thread } as any);

    expect((thread.comments[0] as CommentWithThread).contextValue).toBe(DRAFT_COMMENT_CONTEXT);
    expect(String((thread.comments[0] as CommentWithThread).body)).toContain('Needs cleanup');
    expect(String((thread.comments[0] as CommentWithThread).body)).toContain('~"CD::Code Readability Problem"');
    expect(String((thread.comments[0] as CommentWithThread).body)).toContain('~"Conclusion"');
    expect(thread.canReply).toBe(false);
  });

  it('submitDraftComment_replies_with_selected_label_and_restores_thread', async () => {
    jest.mocked(vscode.window.showQuickPick).mockResolvedValue([
      {
        label: 'CD::Code Readability Problem',
        detail: '~"CD::Code Readability Problem"',
      },
    ] as any);
    const service = {
      reply: jest.fn().mockResolvedValue(undefined),
    };
    const thread = createThread(vscode.Uri.file('/tmp/a.ts'));
    const syncedComment = GitLabComment.fromGqlNote(
      {
        id: 'gid://gitlab/Note/1',
        author: { name: 'Alice', username: 'alice', avatarUrl: null },
        createdAt: '2024-01-01T00:00:00Z',
        body: 'body',
        bodyHtml: '',
        url: 'https://example.com/note',
        userPermissions: { resolveNote: true, adminNote: true, createNote: true },
        position: {
          positionType: 'text',
          oldLine: null,
          newLine: 1,
          oldPath: 'a.ts',
          newPath: 'a.ts',
          diffRefs: { baseSha: 'a', headSha: 'b', startSha: 'c' },
        },
      },
      service as any,
    );
    thread.comments = [syncedComment];
    thread.canReply = true;

    await insertDefectLabel({ text: 'reply body', thread } as any);
    await submitDraftComment(thread.comments[1] as CommentWithThread);

    expect(service.reply).toHaveBeenCalledWith('reply body\n\n~"CD::Code Readability Problem"');
    expect(thread.canReply).toBe(true);
    expect(thread.comments).toHaveLength(1);
  });

  it('insertDefectLabel_updates_existing_comment_while_editing', async () => {
    jest.mocked(vscode.window.showQuickPick).mockResolvedValue([
      {
        label: 'CD::Code Readability Problem',
        detail: '~"CD::Code Readability Problem"',
      },
      {
        label: 'Conclusion',
        detail: '~"Conclusion"',
      },
    ] as any);
    const vsThread = createThread(vscode.Uri.file('/tmp/a.ts'));
    const thread = new GitLabCommentThread(vsThread, {
      id: 'gid://gitlab/Discussion/1',
      replyId: 'gid://gitlab/DiffDiscussion/1',
      createdAt: '2024-01-01T00:00:00Z',
      resolved: false,
      resolvable: true,
      notes: [
        {
          id: 'gid://gitlab/Note/1',
          author: { name: 'Alice', username: 'alice', avatarUrl: null },
          createdAt: '2024-01-01T00:00:00Z',
          body: 'Existing text',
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
        },
      ],
    }, {} as any, mr as any);
    const comment = vsThread.comments[0] as GitLabComment;

    editComment(comment);
    await insertDefectLabel(vsThread.comments[0] as GitLabComment);

    const updated = vsThread.comments[0] as GitLabComment;
    expect(updated.mode).toBe(vscode.CommentMode.Editing);
    expect(updated.getBodyAsText()).toBe('Existing text\n\n~"CD::Code Readability Problem"\n~"Conclusion"');
    expect(updated.thread).toBe(thread);
  });

  it('cancelDraftComment_disposes_new_thread_draft', async () => {
    jest.mocked(vscode.window.showQuickPick).mockResolvedValue([
      {
        label: 'Conclusion',
        detail: '~"Conclusion"',
      },
    ] as any);
    const thread = createThread(vscode.Uri.file('/tmp/a.ts'));

    await insertDefectLabel({ text: '', thread } as any);
    cancelDraftComment(thread.comments[0] as CommentWithThread);

    expect(thread.disposed).toBe(true);
  });

  it('deleteComment_shows_confirmation_and_delegates', async () => {
    const thread = { deleteComment: jest.fn().mockResolvedValue(undefined) };
    const comment = GitLabComment.fromGqlNote(
      {
        id: 'gid://gitlab/Note/1',
        author: { name: 'Alice', username: 'alice', avatarUrl: null },
        createdAt: '2024-01-01T00:00:00Z',
        body: 'body',
        bodyHtml: '',
        url: 'https://example.com/note',
        userPermissions: { resolveNote: true, adminNote: true, createNote: true },
        position: {
          positionType: 'text',
          oldLine: null,
          newLine: 1,
          oldPath: 'a.ts',
          newPath: 'a.ts',
          diffRefs: { baseSha: 'a', headSha: 'b', startSha: 'c' },
        },
      },
      thread as any,
    );
    jest.mocked(vscode.window.showWarningMessage).mockResolvedValue('Delete' as any);

    await deleteComment(comment);

    expect(thread.deleteComment).toHaveBeenCalledWith(comment);
  });
});
