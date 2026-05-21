import * as fs from 'node:fs/promises';
import * as vscode from 'vscode';
import { getExtensionSettings, type ExtensionSettings } from '../config/settings';
import { GitLabClient } from '../gitlab/gitlabClient';

export type ProjectContext = {
  repositoryRoot: string;
  instanceUrl: string;
  projectPath: string;
  projectId: number;
  currentUsername: string;
};

export class WorkspaceContext {
  private cachedProjectContext?: ProjectContext;

  constructor(private readonly gitlabClient: GitLabClient) {}

  async resolveRepositoryRoot(settings: ExtensionSettings): Promise<string> {
    if (settings.repositoryRoot) {
      try {
        const stats = await fs.stat(settings.repositoryRoot);
        if (!stats.isDirectory()) {
          throw new Error(`Configured repository root is not a directory: ${settings.repositoryRoot}`);
        }
        return settings.repositoryRoot;
      } catch (error) {
        throw new Error(`Configured repository root does not exist: ${settings.repositoryRoot}`);
      }
    }

    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 1) {
      return folders[0].uri.fsPath;
    }
    if (folders.length === 0) {
      throw new Error('Open a workspace folder or configure gitlabMrView.repositoryRoot.');
    }
    throw new Error('Multiple workspace folders detected. Configure gitlabMrView.repositoryRoot.');
  }

  async resolveProjectContext(): Promise<ProjectContext> {
    if (this.cachedProjectContext) {
      return this.cachedProjectContext;
    }

    const settings = getExtensionSettings();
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

    return this.cachedProjectContext;
  }

  clearCache(): void {
    this.cachedProjectContext = undefined;
  }
}
