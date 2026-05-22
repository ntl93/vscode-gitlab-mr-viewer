import * as vscode from 'vscode';
import { ConnectionStore } from '../auth/connectionStore';
import { CommentControllerProvider } from '../comments/commentControllerProvider';
import { getExtensionSettings, validateExtensionSettings } from '../config/settings';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { DEFAULT_QUERY_GROUPS } from './queryDefinitions';
import { ChangedFileItem, ChangedFolderItem, MergeRequestItem, MessageItem, MrQueryGroupItem, SetupActionItem } from './treeItems';

export type MrTreeNode =
  | SetupActionItem
  | MessageItem
  | MrQueryGroupItem
  | MergeRequestItem
  | ChangedFolderItem
  | ChangedFileItem
  | vscode.TreeItem;

export class MrTreeProvider implements vscode.TreeDataProvider<MrTreeNode> {
  private readonly emitter = new vscode.EventEmitter<MrTreeNode | undefined>();

  readonly onDidChangeTreeData = this.emitter.event;

  constructor(
    private readonly connectionStore: ConnectionStore,
    private readonly service: MergeRequestService,
    private readonly commentControllerProvider: CommentControllerProvider,
  ) { }

  async getChildren(item?: MrTreeNode): Promise<MrTreeNode[]> {
    if (!item) {
      const settings = getExtensionSettings();
      const validation = validateExtensionSettings(settings);
      const hasConnection = await this.connectionStore.hasConnection(settings);
      if (!validation.isValid || !hasConnection) {
        const message = validation.isValid
          ? 'Personal Access Token is not configured.'
          : validation.errors.join(' ');
        return [new SetupActionItem(), new MessageItem(message)];
      }

      try {
        await this.service.getProjectContext();
      } catch (error) {
        const message = error instanceof Error
          ? error.message
          : 'Unable to resolve the GitLab project from the repository.';
        return [new SetupActionItem(), new MessageItem(message)];
      }

      return DEFAULT_QUERY_GROUPS.map(group => new MrQueryGroupItem(group));
    }

    if (item instanceof MrQueryGroupItem) {
      return (await item.getChildren(this.service)) as MrTreeNode[];
    }
    if (item instanceof MergeRequestItem) {
      return (await item.getChildren(this.service, this.commentControllerProvider)) as MrTreeNode[];
    }
    if (item instanceof ChangedFolderItem) {
      return item.getChildren() as MrTreeNode[];
    }
    return [];
  }

  getTreeItem(item: MrTreeNode): vscode.TreeItem {
    return 'getTreeItem' in item ? item.getTreeItem() : item;
  }

  refresh(): void {
    this.commentControllerProvider.disposeAll();
    this.service.clearCache();
    this.emitter.fire(undefined);
  }

  async resetCaches(): Promise<void> {
    this.refresh();
  }
}
