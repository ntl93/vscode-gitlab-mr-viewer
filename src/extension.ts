import * as vscode from 'vscode';
import { ConnectionStore, configureConnection } from './auth/connectionStore';
import { CommentControllerProvider } from './comments/commentControllerProvider';
import { log } from './log';
import {
  cancelDraftComment,
  cancelEdit,
  cancelFailedComment,
  createComment,
  deleteComment,
  editComment,
  initializeDiscussionCommands,
  insertDefectLabel,
  retryFailedComment,
  submitDraftComment,
  submitEdit,
  toggleResolved,
} from './comments/discussionCommands';
import { WorkspaceContext } from './context/workspaceContext';
import { GitLabClient } from './gitlab/gitlabClient';
import { MergeRequestService } from './gitlab/mergeRequestService';
import { REVIEW_URI_SCHEME } from './review/reviewUri';
import { ReviewContentProvider } from './review/reviewContentProvider';
import { MrTreeProvider } from './sidebar/mrTreeProvider';
import { changeTypeDecorationProvider, hasCommentsDecorationProvider } from './sidebar/fileDecorationProviders';
import { MergeRequestSummary } from './gitlab/types';
import { MrOverviewPanel } from './webview/mrOverviewPanel';

export type ExtensionDependencies = {
  connectionStore: ConnectionStore;
  gitlabClient: GitLabClient;
  workspaceContext: WorkspaceContext;
  mergeRequestService: MergeRequestService;
  mrTreeProvider: MrTreeProvider;
  mrOverviewPanel: MrOverviewPanel;
  reviewContentProvider: ReviewContentProvider;
  commentControllerProvider: CommentControllerProvider;
};

export function activate(context: vscode.ExtensionContext): void {
  log.info('GitLab MR View extension activating');
  const connectionStore = new ConnectionStore(context);
  const gitlabClient = new GitLabClient(connectionStore);
  const workspaceContext = new WorkspaceContext(gitlabClient);
  const mergeRequestService = new MergeRequestService(gitlabClient, workspaceContext);
  const commentControllerProvider = new CommentControllerProvider();
  const mrTreeProvider = new MrTreeProvider(connectionStore, mergeRequestService, commentControllerProvider);
  const mrOverviewPanel = new MrOverviewPanel(context.extensionUri, mergeRequestService);
  const reviewContentProvider = new ReviewContentProvider(mergeRequestService);

  const deps: ExtensionDependencies = {
    connectionStore,
    gitlabClient,
    workspaceContext,
    mergeRequestService,
    mrTreeProvider,
    mrOverviewPanel,
    reviewContentProvider,
    commentControllerProvider,
  };

  initializeDiscussionCommands({ service: mergeRequestService });
  registerProviders(context, deps);
  registerCommands(context, deps);
  registerCommentCommands(context, deps);
}

export function registerCommands(
  context: vscode.ExtensionContext,
  deps: ExtensionDependencies,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitlabMrView.configureConnection', async () => {
      await configureConnection(context);
      await deps.mrTreeProvider.resetCaches();
      deps.mrTreeProvider.refresh();
    }),
    vscode.commands.registerCommand('gitlabMrView.refresh', async () => {
      await deps.mrTreeProvider.resetCaches();
      deps.mrTreeProvider.refresh();
    }),
    vscode.commands.registerCommand('gitlabMrView.openOverview', async (mr: MergeRequestSummary) => {
      await deps.mrOverviewPanel.show(mr);
    }),
    vscode.commands.registerCommand('gitlabMrView.showUnsupportedImageDiff', async () => {
      await vscode.window.showInformationMessage('Image diffs are not supported in GitLab MR View.');
    }),
  );
}

export function registerCommentCommands(
  context: vscode.ExtensionContext,
  _deps: ExtensionDependencies,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitlabMrView.createComment', createComment),
    vscode.commands.registerCommand('gitlabMrView.resolveThread', toggleResolved),
    vscode.commands.registerCommand('gitlabMrView.unresolveThread', toggleResolved),
    vscode.commands.registerCommand('gitlabMrView.deleteComment', deleteComment),
    vscode.commands.registerCommand('gitlabMrView.editComment', editComment),
    vscode.commands.registerCommand('gitlabMrView.insertDefectLabel', insertDefectLabel),
    vscode.commands.registerCommand('gitlabMrView.cancelEditComment', cancelEdit),
    vscode.commands.registerCommand('gitlabMrView.cancelDraftComment', cancelDraftComment),
    vscode.commands.registerCommand('gitlabMrView.submitDraftComment', submitDraftComment),
    vscode.commands.registerCommand('gitlabMrView.submitEditComment', submitEdit),
    vscode.commands.registerCommand('gitlabMrView.cancelFailedComment', cancelFailedComment),
    vscode.commands.registerCommand('gitlabMrView.retryFailedComment', retryFailedComment),
  );
}

export function registerProviders(
  context: vscode.ExtensionContext,
  deps: ExtensionDependencies,
): void {
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('gitlabMrView.mergeRequests', deps.mrTreeProvider),
    vscode.window.registerFileDecorationProvider(hasCommentsDecorationProvider),
    vscode.window.registerFileDecorationProvider(changeTypeDecorationProvider),
    vscode.workspace.registerTextDocumentContentProvider(
      REVIEW_URI_SCHEME,
      deps.reviewContentProvider,
    ),
    {
      dispose: () => deps.commentControllerProvider.disposeAll(),
    },
  );
}
