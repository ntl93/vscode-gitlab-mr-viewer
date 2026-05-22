import * as fs from 'node:fs/promises';
import * as vscode from 'vscode';
import { getPreferredInstanceUrl, type ExtensionSettings } from '../config/settings';
import { resolveGitLabProjectFromRemotes } from '../git/localGit';
import { log } from '../log';

export type ResolvedGitLabConnection = {
    repositoryRoot: string;
    instanceUrl: string;
    projectPath: string;
};

export async function resolveRepositoryRoot(settings: ExtensionSettings): Promise<string> {
    if (settings.repositoryRoot) {
        try {
            const stats = await fs.stat(settings.repositoryRoot);
            if (!stats.isDirectory()) {
                throw new Error(`Configured repository root is not a directory: ${settings.repositoryRoot}`);
            }
            log.info('Using configured repository root: %s', settings.repositoryRoot);
            return settings.repositoryRoot;
        } catch {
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

export async function resolveGitLabConnection(
    settings: ExtensionSettings,
): Promise<ResolvedGitLabConnection> {
    const repositoryRoot = await resolveRepositoryRoot(settings);
    const preferredInstanceUrl = getPreferredInstanceUrl(settings);
    const resolvedProject = await resolveGitLabProjectFromRemotes(
        repositoryRoot,
        preferredInstanceUrl,
    );

    log.info(
        'Resolved GitLab connection: instanceUrl=%s, projectPath=%s, repositoryRoot=%s, remote=%s',
        resolvedProject.instanceUrl,
        resolvedProject.projectPath,
        repositoryRoot,
        resolvedProject.remoteName,
    );

    return {
        repositoryRoot,
        instanceUrl: resolvedProject.instanceUrl,
        projectPath: resolvedProject.projectPath,
    };
}