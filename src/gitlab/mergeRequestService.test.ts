import { MergeRequestService } from './mergeRequestService';

describe('MergeRequestService', () => {
  const projectContext = {
    repositoryRoot: '/repo',
    instanceUrl: 'https://gitlab.example.com',
    projectPath: 'group/project',
    projectId: 99,
    currentUsername: 'alice',
  };

  const workspaceContext = {
    resolveProjectContext: jest.fn().mockResolvedValue(projectContext),
    clearCache: jest.fn(),
  } as any;

  it('expands_current_user_for_review_requested_query', async () => {
    const gitlabClient = {
      listMergeRequests: jest.fn().mockResolvedValue([]),
    } as any;
    const service = new MergeRequestService(gitlabClient, workspaceContext);

    await service.listGroupMergeRequests({
      label: 'Review requested',
      query: { reviewer_username: '<current_user>', state: 'opened' },
    });

    expect(gitlabClient.listMergeRequests).toHaveBeenCalledWith(99, {
      reviewer_username: 'alice',
      state: 'opened',
    });
  });

  it('passes through all-state queries for tree groups', async () => {
    const gitlabClient = {
      listMergeRequests: jest.fn().mockResolvedValue([]),
    } as any;
    const service = new MergeRequestService(gitlabClient, workspaceContext);

    await service.listGroupMergeRequests({
      label: 'All merge requests',
      query: { scope: 'all', state: 'all' },
    });

    expect(gitlabClient.listMergeRequests).toHaveBeenCalledWith(99, {
      scope: 'all',
      state: 'all',
    });
  });

  it('merges_notes_and_label_events_in_ascending_order', async () => {
    const gitlabClient = {
      getMergeRequest: jest.fn().mockResolvedValue({ id: 1, iid: 2, project_id: 99, title: 'MR', state: 'opened', web_url: '', source_branch: 'a', target_branch: 'b', author: { name: 'A', username: 'a' }, labels: [], created_at: '', updated_at: '' }),
      listMergeRequestNotes: jest.fn().mockResolvedValue([
        { id: 2, body: 'later', created_at: '2024-01-02T00:00:00Z', system: false, author: { name: 'A', username: 'a' } },
        { id: 1, body: 'first', created_at: '2024-01-01T00:00:00Z', system: false, author: { name: 'A', username: 'a' } },
      ]),
      listMergeRequestLabelEvents: jest.fn().mockResolvedValue([
        { id: 3, action: 'add', created_at: '2024-01-01T12:00:00Z', label: { name: 'backend', color: '#000' }, user: { name: 'B', username: 'b' } },
      ]),
    } as any;
    const service = new MergeRequestService(gitlabClient, workspaceContext);

    const result = await service.getOverviewPayload({
      id: 1,
      iid: 2,
      project_id: 99,
      title: 'MR',
      state: 'opened',
      web_url: '',
      source_branch: 'a',
      target_branch: 'b',
      author: { name: 'A', username: 'a' },
    });

    expect(result.timeline.map(event => event.id)).toEqual(['1', '3', '2']);
  });

  it('loads_latest_diff_version_from_versions_endpoint', async () => {
    const gitlabClient = {
      listMergeRequestVersions: jest.fn().mockResolvedValue([{ id: 10 }]),
      getMergeRequestVersion: jest.fn().mockResolvedValue({ id: 10, diffs: [], base_commit_sha: 'a', head_commit_sha: 'b', start_commit_sha: 'c' }),
    } as any;
    const service = new MergeRequestService(gitlabClient, workspaceContext);

    const result = await service.getLatestDiffVersion({
      id: 1,
      iid: 2,
      project_id: 99,
      title: 'MR',
      state: 'opened',
      web_url: '',
      source_branch: 'a',
      target_branch: 'b',
      author: { name: 'A', username: 'a' },
    });

    expect(result.id).toBe(10);
    expect(gitlabClient.getMergeRequestVersion).toHaveBeenCalledWith(99, 2, 10);
  });
});
