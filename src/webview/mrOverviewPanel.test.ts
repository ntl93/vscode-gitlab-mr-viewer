import * as vscode from 'vscode';
import { MrOverviewPanel } from './mrOverviewPanel';

describe('MrOverviewPanel', () => {
  beforeEach(() => {
    (vscode as any).__reset();
  });

  const mr = {
    id: 1,
    iid: 2,
    project_id: 99,
    title: 'MR title',
    state: 'opened',
    web_url: '',
    source_branch: 'feature',
    target_branch: 'main',
    author: { name: 'Alice', username: 'alice' },
  };

  const payload = {
    mr: {
      ...mr,
      labels: ['backend'],
      description: 'Body',
      created_at: '2024-01-01T10:00:00.000Z',
      updated_at: '2024-01-02T11:00:00.000Z',
      assignees: [{ name: 'Bob', username: 'bob', avatar_url: 'https://example.com/bob.png' }],
      reviewers: [{ name: 'Carol', username: 'carol' }],
    },
    timeline: [{ type: 'note' as const, id: '1', createdAt: '2024-01-03T12:00:00.000Z', authorName: 'Alice', authorAvatarUrl: 'https://example.com/alice.png', body: 'Hello' }],
  };

  it('reuses_panel_for_same_merge_request', async () => {
    const panel = new MrOverviewPanel(vscode.Uri.file('/ext'), { getOverviewPayload: jest.fn().mockResolvedValue(payload) } as any);

    await panel.show(mr as any);
    await panel.show(mr as any);

    expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(1);
  });

  it('renders_title_description_and_timeline_sections', async () => {
    const instance = new MrOverviewPanel(vscode.Uri.file('/ext'), { getOverviewPayload: jest.fn().mockResolvedValue(payload) } as any);

    await instance.show(mr as any);

    const createdPanel = jest.mocked(vscode.window.createWebviewPanel).mock.results[0].value;
    expect(createdPanel.webview.html).toContain('MR title');
    expect(createdPanel.webview.html).toContain('Open in GitLab');
    expect(createdPanel.webview.html).toContain('Description');
    expect(createdPanel.webview.html).toContain('Comments');
    expect(createdPanel.webview.html).toContain('Timeline');
    expect(createdPanel.webview.html).toContain('Assignees');
    expect(createdPanel.webview.html).toContain('@bob');
    expect(createdPanel.webview.html).toContain('Alice');
    expect(createdPanel.webview.html).not.toContain('Branches');
    expect(createdPanel.webview.html).not.toContain('Activity');
  });

  it('renders_empty_states_for_missing_description_labels_and_activity', async () => {
    const instance = new MrOverviewPanel(vscode.Uri.file('/ext'), {
      getOverviewPayload: jest.fn().mockResolvedValue({
        mr: {
          ...mr,
          labels: [],
          description: '',
          created_at: '2024-01-01T10:00:00.000Z',
          updated_at: '2024-01-02T11:00:00.000Z',
          assignees: [],
          reviewers: [],
        },
        timeline: [],
      }),
    } as any);

    await instance.show(mr as any);

    const createdPanel = jest.mocked(vscode.window.createWebviewPanel).mock.results[0].value;
    expect(createdPanel.webview.html).toContain('No description provided.');
    expect(createdPanel.webview.html).toContain('No labels');
    expect(createdPanel.webview.html).toContain('No comments yet.');
    expect(createdPanel.webview.html).toContain('No timeline events yet.');
  });
});
