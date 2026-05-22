import { getExtensionSettings } from '../config/settings';
import { resolveGitLabConnection } from './gitlabConnection';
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

  async resolveProjectContext(): Promise<ProjectContext> {
    if (this.cachedProjectContext) {
      log.info('Using cached project context for projectPath=%s', this.cachedProjectContext.projectPath);
      return this.cachedProjectContext;
    }

    const settings = getExtensionSettings();
    const configuredInstanceUrl = settings.instanceUrl ?? process.env.GITLAB_HOST ?? '<auto>';
    log.info('Resolving project context for configured instanceUrl=%s', configuredInstanceUrl);
    const resolvedConnection = await resolveGitLabConnection(settings);
    const [project, currentUser] = await Promise.all([
      this.gitlabClient.getProjectByPath(
        resolvedConnection.projectPath,
        resolvedConnection.instanceUrl,
      ),
      this.gitlabClient.getCurrentUser(resolvedConnection.instanceUrl),
    ]);

    this.cachedProjectContext = {
      repositoryRoot: resolvedConnection.repositoryRoot,
      instanceUrl: resolvedConnection.instanceUrl,
      projectPath: resolvedConnection.projectPath,
      projectId: project.id,
      currentUsername: currentUser.username,
    };

    log.info(
      'Resolved project context: projectId=%d, currentUsername=%s, repositoryRoot=%s',
      project.id,
      currentUser.username,
      resolvedConnection.repositoryRoot,
    );

    return this.cachedProjectContext;
  }

  clearCache(): void {
    log.info('Clearing cached project context');
    this.cachedProjectContext = undefined;
  }
}
