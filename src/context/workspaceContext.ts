import * as fs from 'node:fs/promises';
import * as vscode from 'vscode';
import { getExtensionSettings, type ExtensionSettings } from '../config/settings';
import { GitLabClient } from '../gitlab/gitlabClient';
import { log } from '../log';

export type ProjectContext = {
  repositoryRoot: string;
  instanceUrl: string;
  projectPath: string;
  projectId: number;
  currentUsername: string;
};

export class WorkspaceContext {
  private cachedProjectContext?: ProjectContext;

  constructor(private readonly gitlabClient: GitLabClient) { }

  async resolveRepositoryRoot(settings: ExtensionSettings): Promise<string> {
    if (settings.repositoryRoot) {
      try {
        const stats = await fs.stat(settings.repositoryRoot);
        if (!stats.isDirectory()) {
          throw new Error(`Configured repository root is not a directory: ${settings.repositoryRoot}`);
        }
        log.info('Using configured repository root: %s', settings.repositoryRoot);
        return settings.repositoryRoot;
      } catch (error) {
        log.error('Configured repository root is invalid: %s', settings.repositoryRoot);
        throw new Error(`Configured repository root does not exist: ${settings.repositoryRoot}`);
      }
    }

    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 1) {
      log.info('Using workspace folder as repository root: %s', folders[0].uri.fsPath);
      return folders[0].uri.fsPath;
    }
    if (folders.length === 0) {
      throw new Error('Open a workspace folder or configure gitlabMrView.repositoryRoot.');
    }
    throw new Error('Multiple workspace folders detected. Configure gitlabMrView.repositoryRoot.');
  }

  async resolveProjectContext(): Promise<ProjectContext> {
    if (this.cachedProjectContext) {
      log.info('Using cached project context for projectPath=%s', this.cachedProjectContext.projectPath);
      return this.cachedProjectContext;
    }

    const settings = getExtensionSettings();
    log.info('Resolving project context for instanceUrl=%s, projectPath=%s', settings.instanceUrl, settings.projectPath);
    const repositoryRoot = await this.resolveRepositoryRoot(settings);
    const [project, currentUser] = await Promise.all([
      this.gitlabClient.getProjectByPath(settings.projectPath),
      this.gitlabClient.getCurrentUser(),
    ]);

    this.cachedProjectContext = {
      repositoryRoot,
      instanceUrl: settings.instanceUrl,
      projectPath: settings.projectPath,
      projectId: project.id,
      currentUsername: currentUser.username,
    };

    log.info(
      'Resolved project context: projectId=%d, currentUsername=%s, repositoryRoot=%s',
      project.id,
      currentUser.username,
      repositoryRoot,
    );

    return this.cachedProjectContext;
  }

  clearCache(): void {
    log.info('Clearing cached project context');
    this.cachedProjectContext = undefined;
  }
}
