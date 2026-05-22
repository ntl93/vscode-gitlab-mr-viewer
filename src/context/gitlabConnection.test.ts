const execFileMock = jest.fn();

jest.mock('node:child_process', () => ({
    execFile: (...args: unknown[]) => execFileMock(...args),
}));

import * as vscode from 'vscode';
import { __reset } from '../../test/support/vscode';
import { getExtensionSettings } from '../config/settings';
import { resolveGitLabConnection } from './gitlabConnection';

const mockGitRemotes = (stdout: string): void => {
    execFileMock.mockImplementation(
        (_command: unknown, _args: unknown, _options: unknown, callback: (...callbackArgs: unknown[]) => void) => {
            callback(null, stdout, '');
        },
    );
};

describe('resolveGitLabConnection', () => {
    beforeEach(() => {
        __reset();
        execFileMock.mockReset();
        delete process.env.GITLAB_HOST;
    });

    it('derives the project path from the git remote and prefers GITLAB_HOST', async () => {
        process.env.GITLAB_HOST = 'http://gitlab.example.com';
        (vscode as any).workspace.workspaceFolders = [{ uri: vscode.Uri.file('/repo') }];
        mockGitRemotes(
            [
                'origin\tgit@gitlab.example.com:group/project.git (fetch)',
                'origin\tgit@gitlab.example.com:group/project.git (push)',
            ].join('\n'),
        );

        const result = await resolveGitLabConnection(getExtensionSettings());

        expect(result).toEqual({
            repositoryRoot: '/repo',
            instanceUrl: 'http://gitlab.example.com',
            projectPath: 'group/project',
        });
    });
});