import * as vscode from 'vscode';
import { ChangedFileItem } from './treeItems';

describe('ChangedFileItem', () => {
  beforeEach(() => {
    (vscode as any).__reset();
  });

  it('uses a resource uri instead of a hard-coded file icon', () => {
    const item = new ChangedFileItem(
      {
        id: 1,
        iid: 2,
        project_id: 3,
      } as any,
      {
        base_commit_sha: 'base',
        head_commit_sha: 'head',
      } as any,
      {
        old_path: 'src/example.ts',
        new_path: 'src/example.ts',
        new_file: false,
        deleted_file: false,
        renamed_file: false,
        diff: '',
      } as any,
      '/repo',
      true,
    );

    expect(item.iconPath).toBeUndefined();
    expect(item.resourceUri?.path).toBe('src/example.ts');
    expect(item.resourceUri?.query).toContain('changeType=modified');
    expect(item.resourceUri?.query).toContain('hasComments=true');
  });
});