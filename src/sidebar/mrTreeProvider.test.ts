import * as vscode from 'vscode';
import { MrTreeProvider } from './mrTreeProvider';
import { MergeRequestItem, MrQueryGroupItem, SetupActionItem } from './treeItems';

describe('MrTreeProvider', () => {
  beforeEach(() => {
    (vscode as any).__reset();
  });

  it('shows_setup_item_when_connection_is_incomplete', async () => {
    const provider = new MrTreeProvider(
      { hasConnection: jest.fn().mockResolvedValue(false) } as any,
      {} as any,
      { disposeAll: jest.fn() } as any,
    );

    const items = await provider.getChildren();
    expect(items[0]).toBeInstanceOf(SetupActionItem);
  });

  it('returns_fixed_query_groups_when_connection_is_valid', async () => {
    const provider = new MrTreeProvider(
      { hasConnection: jest.fn().mockResolvedValue(true) } as any,
      { getProjectContext: jest.fn().mockResolvedValue({ projectPath: 'group/project' }) } as any,
      { disposeAll: jest.fn() } as any,
    );

    const items = await provider.getChildren();
    expect(items).toHaveLength(5);
    expect(items[0]).toBeInstanceOf(MrQueryGroupItem);
    expect(items[4]).toMatchObject({
      label: 'All merge requests',
      group: {
        query: {
          scope: 'all',
          state: 'all',
        },
      },
    });
  });

  it('shows_setup_item_when_project_auto_detection_fails', async () => {
    const provider = new MrTreeProvider(
      { hasConnection: jest.fn().mockResolvedValue(true) } as any,
      { getProjectContext: jest.fn().mockRejectedValue(new Error('No git remotes were found.')) } as any,
      { disposeAll: jest.fn() } as any,
    );

    const items = await provider.getChildren();
    expect(items[0]).toBeInstanceOf(SetupActionItem);
  });

  it('returns_overview_then_changed_files_for_merge_request_item', async () => {
    const mr = new MergeRequestItem({
      id: 1,
      iid: 2,
      project_id: 99,
      title: 'MR',
      state: 'opened',
      web_url: '',
      source_branch: 'a',
      target_branch: 'b',
      author: { name: 'A', username: 'a' },
    } as any);
    const items = await mr.getChildren(
      {
        getLatestDiffVersion: jest.fn().mockResolvedValue({
          id: 1,
          base_commit_sha: 'base',
          head_commit_sha: 'head',
          start_commit_sha: 'start',
          diffs: [
            { old_path: 'src/a.ts', new_path: 'src/a.ts', new_file: false, deleted_file: false, renamed_file: false, diff: '' },
          ],
        }),
        getProjectContext: jest.fn().mockResolvedValue({ repositoryRoot: '/repo' }),
        getDiscussions: jest.fn().mockResolvedValue([]),
        canUserComment: jest.fn().mockResolvedValue(false),
      } as any,
      { borrowCommentController: jest.fn().mockReturnValue({ createCommentThread: jest.fn() }) } as any,
    );

    expect(items[0].label).toBe('Overview');
    expect(items.length).toBeGreaterThan(1);
  });

  it('returns_plain_tree_items_without_custom_wrapping', () => {
    const provider = new MrTreeProvider(
      { hasConnection: jest.fn().mockResolvedValue(true) } as any,
      {} as any,
      { disposeAll: jest.fn() } as any,
    );
    const item = new vscode.TreeItem('Overview', vscode.TreeItemCollapsibleState.None);

    expect(provider.getTreeItem(item)).toBe(item);
  });

  it('initializes_comment_threads_when_expanding_mr', async () => {
    const controller = { createCommentThread: jest.fn().mockReturnValue({ comments: [] }) };
    const mr = new MergeRequestItem({
      id: 1,
      iid: 2,
      project_id: 99,
      title: 'MR',
      state: 'opened',
      web_url: '',
      source_branch: 'a',
      target_branch: 'b',
      author: { name: 'A', username: 'a' },
    } as any);
    await mr.getChildren(
      {
        getLatestDiffVersion: jest.fn().mockResolvedValue({ id: 1, base_commit_sha: 'base', head_commit_sha: 'head', start_commit_sha: 'start', diffs: [] }),
        getProjectContext: jest.fn().mockResolvedValue({ repositoryRoot: '/repo' }),
        getDiscussions: jest.fn().mockResolvedValue([
          {
            id: 'gid://gitlab/DiffDiscussion/1',
            replyId: 'gid://gitlab/DiffDiscussion/1',
            createdAt: '',
            resolved: false,
            resolvable: true,
            notes: [
              {
                id: 'gid://gitlab/Note/1',
                author: { name: 'A', username: 'a', avatarUrl: null },
                createdAt: '',
                body: 'body',
                bodyHtml: '',
                url: 'https://example.com',
                userPermissions: { resolveNote: true, adminNote: true, createNote: true },
                position: {
                  positionType: 'text',
                  oldLine: null,
                  newLine: 1,
                  oldPath: 'a.ts',
                  newPath: 'a.ts',
                  diffRefs: { baseSha: 'base', headSha: 'head', startSha: 'start' },
                },
              },
            ],
          },
        ]),
        canUserComment: jest.fn().mockResolvedValue(true),
      } as any,
      { borrowCommentController: jest.fn().mockReturnValue(controller) } as any,
    );

    expect(controller.createCommentThread).toHaveBeenCalled();
  });
});
