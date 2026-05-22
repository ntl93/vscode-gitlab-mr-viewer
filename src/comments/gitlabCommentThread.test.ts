import * as vscode from 'vscode';
import { GitLabComment } from './gitlabComment';
import { GitLabCommentThread } from './gitlabCommentThread';

const createDiscussion = () => ({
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
      body: 'hello',
      bodyHtml: '',
      url: 'https://example.com/note/1',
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
});

describe('GitLabCommentThread', () => {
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

  const createVsThread = () =>
    new (vscode as any).CommentThread(
      vscode.Uri.file('/tmp/a.ts'),
      new vscode.Range(new vscode.Position(0, 0), new vscode.Position(0, 0)),
      [],
    );

  it('populates_vs_thread_with_comments_from_discussion', () => {
    const vsThread = createVsThread();
    new GitLabCommentThread(vsThread, createDiscussion(), {} as any, mr as any);
    expect(vsThread.comments[0]).toBeInstanceOf(GitLabComment);
  });

  it('toggleResolved_calls_service_and_updates_context', async () => {
    const service = { setDiscussionResolved: jest.fn().mockResolvedValue(undefined) } as any;
    const vsThread = createVsThread();
    const thread = new GitLabCommentThread(vsThread, createDiscussion(), service, mr as any);

    await thread.toggleResolved();

    expect(service.setDiscussionResolved).toHaveBeenCalledWith('gid://gitlab/DiffDiscussion/1', true);
    expect(vsThread.contextValue).toBe('resolved');
  });

  it('deleteComment_removes_comment_and_disposes_empty_thread', async () => {
    const service = { deleteNote: jest.fn().mockResolvedValue(undefined) } as any;
    const vsThread = createVsThread();
    new GitLabCommentThread(vsThread, createDiscussion(), service, mr as any);

    await (vsThread.comments[0] as GitLabComment).thread.deleteComment(vsThread.comments[0] as GitLabComment);

    expect(vsThread.comments).toHaveLength(0);
    expect(vsThread.disposed).toBe(true);
  });

  it('reply_appends_new_comment_to_thread', async () => {
    const service = {
      createNote: jest.fn().mockResolvedValue({
        ...createDiscussion().notes[0],
        id: 'gid://gitlab/Note/2',
        body: 'reply',
      }),
    } as any;
    const vsThread = createVsThread();
    const thread = new GitLabCommentThread(vsThread, createDiscussion(), service, mr as any);

    await thread.reply('reply');

    expect(vsThread.comments).toHaveLength(2);
  });

  it('submitEdit_rejects_when_body_changed_since_last_view', async () => {
    const service = {
      updateNoteBody: jest.fn().mockRejectedValue(new Error('changed')),
    } as any;
    const vsThread = createVsThread();
    new GitLabCommentThread(vsThread, createDiscussion(), service, mr as any);

    await expect(
      (vsThread.comments[0] as GitLabComment).thread.submitEdit(vsThread.comments[0] as GitLabComment),
    ).rejects.toThrow('changed');
  });

  it('cancelEdit_restores_reply_box_after_editing', () => {
    const vsThread = createVsThread();
    const thread = new GitLabCommentThread(vsThread, createDiscussion(), {} as any, mr as any);
    const comment = vsThread.comments[0] as GitLabComment;

    thread.startEdit(comment);
    expect(vsThread.canReply).toBe(false);

    thread.cancelEdit(vsThread.comments[0] as GitLabComment);

    expect(vsThread.canReply).toBe(true);
    expect((vsThread.comments[0] as GitLabComment).mode).toBe(vscode.CommentMode.Preview);
  });
});
