import * as path from 'node:path';
import * as vscode from 'vscode';
import { CommentControllerProvider } from '../comments/commentControllerProvider';
import { CommentingRangeProvider } from '../comments/commentingRangeProvider';
import { GitLabCommentThread } from '../comments/gitlabCommentThread';
import { commentRangeFromPosition, commitFromPosition, pathFromPosition } from '../comments/positionParser';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import {
  MergeRequestDiffFile,
  MergeRequestQueryDefinition,
  MergeRequestSummary,
  MergeRequestVersion,
  TextDiffDiscussion,
} from '../gitlab/types';
import { toReviewUri } from '../review/reviewUri';
import { log } from '../log';
import { inspectGitLabReferences } from '../comments/renderGitLabReferences';
import { buildChangedFileResourceUri } from './fileDecorationProviders';

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.tiff',
  '.bmp',
  '.avif',
  '.apng',
]);

const looksLikeImage = (filePath: string): boolean => IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());

const discussionUri = (repositoryRoot: string, mr: MergeRequestSummary, discussion: TextDiffDiscussion): vscode.Uri => {
  const firstNote = discussion.notes[0];
  if (!firstNote) {
    throw new Error('Discussion should contain at least one note.');
  }
  return toReviewUri({
    repositoryRoot,
    projectId: mr.project_id,
    mrId: mr.id,
    path: pathFromPosition(firstNote.position),
    commit: commitFromPosition(firstNote.position),
  });
};

const buildReviewUris = (
  mr: MergeRequestSummary,
  version: MergeRequestVersion,
  file: MergeRequestDiffFile,
  repositoryRoot: string,
): { base: vscode.Uri; head: vscode.Uri } => {
  const common = {
    repositoryRoot,
    projectId: mr.project_id,
    mrId: mr.id,
  };
  const empty = toReviewUri(common);
  return {
    base: file.new_file
      ? empty
      : toReviewUri({
        ...common,
        path: file.old_path,
        commit: version.base_commit_sha,
      }),
    head: file.deleted_file
      ? empty
      : toReviewUri({
        ...common,
        path: file.new_path,
        commit: version.head_commit_sha,
      }),
  };
};

export class SetupActionItem extends vscode.TreeItem {
  constructor() {
    super('Configure GitLab Connection', vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon('gear');
    this.command = {
      command: 'gitlabMrView.configureConnection',
      title: 'Configure GitLab Connection',
    };
  }

  getTreeItem(): vscode.TreeItem {
    return this;
  }
}

export class MessageItem extends vscode.TreeItem {
  constructor(message: string) {
    super(message, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon('info');
  }

  getTreeItem(): vscode.TreeItem {
    return this;
  }
}

export class MrQueryGroupItem extends vscode.TreeItem {
  constructor(readonly group: MergeRequestQueryDefinition) {
    super(group.label, vscode.TreeItemCollapsibleState.Expanded);
    this.iconPath = new vscode.ThemeIcon('list-tree');
  }

  getTreeItem(): vscode.TreeItem {
    return this;
  }

  async getChildren(service: MergeRequestService): Promise<vscode.TreeItem[]> {
    const mergeRequests = await service.listGroupMergeRequests(this.group);
    return mergeRequests.map(mr => new MergeRequestItem(mr));
  }
}

export type FolderTreeItem = { path: string; item: ChangedFileItem };

export class MergeRequestItem extends vscode.TreeItem {
  private urisWithComments?: string[];

  constructor(readonly mr: MergeRequestSummary) {
    super(`!${mr.iid} · ${mr.title}`, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = 'gitlab-mr-view.merge-request';
    if (mr.author.avatar_url) {
      this.iconPath = vscode.Uri.parse(mr.author.avatar_url);
    }
  }

  getTreeItem(): vscode.TreeItem {
    return this;
  }

  createOverviewItem(): vscode.TreeItem {
    const item = new vscode.TreeItem('Overview', vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon('note');
    item.command = {
      command: 'gitlabMrView.openOverview',
      title: 'Open Overview',
      arguments: [this.mr],
    };
    return item;
  }

  async getChildren(
    service: MergeRequestService,
    commentControllerProvider: CommentControllerProvider,
  ): Promise<vscode.TreeItem[]> {
    const [version, repositoryContext] = await Promise.all([
      service.getLatestDiffVersion(this.mr),
      service.getProjectContext(),
    ]);

    if (!this.urisWithComments) {
      this.urisWithComments = await this.initializeComments(version, commentControllerProvider, service);
    }

    return [
      this.createOverviewItem(),
      ...this.createChangedFileItems(version, this.urisWithComments, repositoryContext.repositoryRoot),
    ];
  }

  createChangedFileItems(
    version: MergeRequestVersion,
    urisWithComments: string[],
    repositoryRoot: string,
  ): vscode.TreeItem[] {
    const files: FolderTreeItem[] = version.diffs.map(file => ({
      path: file.new_path || file.old_path,
      item: new ChangedFileItem(
        this.mr,
        version,
        file,
        repositoryRoot,
        urisWithComments.some(uri => {
          const reviewUris = buildReviewUris(this.mr, version, file, repositoryRoot);
          return uri === reviewUris.base.toString() || uri === reviewUris.head.toString();
        }),
      ),
    }));

    return new ChangedFolderItem('', files).getChildren();
  }

  async initializeComments(
    version: MergeRequestVersion,
    commentControllerProvider: CommentControllerProvider,
    service: MergeRequestService,
  ): Promise<string[]> {
    const [projectContext, discussions, canComment] = await Promise.all([
      service.getProjectContext(),
      service.getDiscussions(this.mr),
      service.canUserComment(this.mr),
    ]);

    const commentController = commentControllerProvider.borrowCommentController(
      `${this.mr.project_id}-${this.mr.id}`,
      this.mr.title,
      canComment ? new CommentingRangeProvider(this.mr.id, this.mr.project_id, version) : undefined,
    );

    const noteCount = discussions.reduce((count, discussion) => count + discussion.notes.length, 0);
    const referenceSummary = discussions.reduce(
      (summary, discussion) => {
        discussion.notes.forEach(note => {
          const references = inspectGitLabReferences(note.body);
          summary.mentions += references.mentions.length;
          summary.labels += references.labels.length;
        });
        return summary;
      },
      { mentions: 0, labels: 0 },
    );
    log.info(
      'Initializing inline comments for MR !%d: discussions=%d, notes=%d, canComment=%s, mentions=%d, labels=%d',
      this.mr.iid,
      discussions.length,
      noteCount,
      canComment,
      referenceSummary.mentions,
      referenceSummary.labels,
    );

    discussions.forEach(discussion => {
      const firstNote = discussion.notes[0];
      if (!firstNote) return;
      const uri = discussionUri(projectContext.repositoryRoot, this.mr, discussion);
      const thread = commentController.createCommentThread(
        uri,
        commentRangeFromPosition(firstNote.position),
        [],
      );
      new GitLabCommentThread(thread, discussion, service, this.mr);
    });

    return discussions.map(discussion =>
      discussionUri(projectContext.repositoryRoot, this.mr, discussion).toString(),
    );
  }
}

export class ChangedFolderItem extends vscode.TreeItem {
  private readonly files: FolderTreeItem[];

  private readonly subfolders: FolderTreeItem[];

  private readonly subfolderNames: string[];

  constructor(folderName: string, allFilesInFolder: FolderTreeItem[], private readonly folderPath = '') {
    super(folderName || 'Changed files', vscode.TreeItemCollapsibleState.Expanded);
    this.iconPath = vscode.ThemeIcon.Folder;

    const isFolderItem = (entry: FolderTreeItem) => entry.path.includes(path.posix.sep);
    const isFileItem = (entry: FolderTreeItem) => !isFolderItem(entry);
    this.files = allFilesInFolder.filter(isFileItem);
    this.subfolders = allFilesInFolder.filter(isFolderItem);
    this.subfolderNames = [...new Set(this.subfolders.map(entry => entry.path.split(path.posix.sep)[0]))];

    this.resourceUri = vscode.Uri.file(folderPath);
  }

  getTreeItem(): vscode.TreeItem {
    return this;
  }

  getChildren(): vscode.TreeItem[] {
    return [
      ...this.subfolderNames.map(name =>
        new ChangedFolderItem(
          name,
          this.subfolders
            .filter(entry => entry.path.startsWith(`${name}${path.posix.sep}`))
            .map(entry => ({
              ...entry,
              path: entry.path.slice(name.length + 1),
            })),
          path.posix.join(this.folderPath, name),
        ),
      ),
      ...this.files.map(file => file.item),
    ];
  }
}

export class ChangedFileItem extends vscode.TreeItem {
  readonly headFileUri: vscode.Uri;

  readonly baseFileUri: vscode.Uri;

  constructor(
    mr: MergeRequestSummary,
    version: MergeRequestVersion,
    file: MergeRequestDiffFile,
    repositoryRoot: string,
    hasComments: boolean,
  ) {
    const filePath = file.new_path || file.old_path;

    super(path.posix.basename(filePath), vscode.TreeItemCollapsibleState.None);
    this.description = path.posix.dirname(filePath).replace(/^\.$/, '');
    this.contextValue = 'gitlab-mr-view.changed-file';
    this.resourceUri = buildChangedFileResourceUri(filePath, file, hasComments);

    const uris = buildReviewUris(mr, version, file, repositoryRoot);
    this.baseFileUri = uris.base;
    this.headFileUri = uris.head;

    if (looksLikeImage(file.old_path) || looksLikeImage(file.new_path)) {
      this.command = {
        command: 'gitlabMrView.showUnsupportedImageDiff',
        title: 'Image diffs are not supported',
      };
      return;
    }

    this.command = {
      command: 'vscode.diff',
      title: 'Open diff',
      arguments: [
        this.baseFileUri,
        this.headFileUri,
        `${path.posix.basename(filePath)} (!${mr.iid})`,
      ],
    };
  }

  getTreeItem(): vscode.TreeItem {
    return this;
  }
}
