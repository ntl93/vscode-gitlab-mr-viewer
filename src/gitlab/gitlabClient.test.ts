const execFileMock = jest.fn();

jest.mock('node:child_process', () => ({
    execFile: (...args: unknown[]) => execFileMock(...args),
}));

import * as vscode from 'vscode';
import { ConnectionStore } from '../auth/connectionStore';
import { __reset, __setConfiguration } from '../../test/support/vscode';
import { GitLabClient } from './gitlabClient';

type MockResponse = {
    ok: boolean;
    json: () => Promise<unknown>;
    text: () => Promise<string>;
};

const createResponse = (payload: unknown): MockResponse => ({
    ok: true,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
});

describe('GitLabClient', () => {
    beforeEach(() => {
        __reset();
        execFileMock.mockReset();
        delete process.env.GITLAB_HOST;
        delete process.env.GITLAB_TOKEN;
        __setConfiguration({
            'gitlabMrView.instanceUrl': 'https://gitlab.example.com',
        });
    });

    it('uses GITLAB_HOST and GITLAB_TOKEN when manual project settings are not configured', async () => {
        process.env.GITLAB_HOST = 'http://gitlab.example.com';
        process.env.GITLAB_TOKEN = 'env-token';
        (vscode as any).workspace.workspaceFolders = [{ uri: vscode.Uri.file('/repo') }];
        execFileMock.mockImplementation(
            (_command: unknown, _args: unknown, _options: unknown, callback: (...callbackArgs: unknown[]) => void) => {
                callback(
                    null,
                    [
                        'origin\tgit@gitlab.example.com:group/project.git (fetch)',
                        'origin\tgit@gitlab.example.com:group/project.git (push)',
                    ].join('\n'),
                    '',
                );
            },
        );
        global.fetch = jest.fn().mockResolvedValue(createResponse({ id: 1, username: 'alice' })) as unknown as typeof fetch;

        const client = new GitLabClient(
            new ConnectionStore({
                secrets: { get: jest.fn().mockResolvedValue(undefined), store: jest.fn() },
            } as any),
        );

        const user = await client.getCurrentUser();

        expect(user.username).toBe('alice');
        expect(global.fetch).toHaveBeenCalledWith(
            'http://gitlab.example.com/api/v4/user',
            expect.objectContaining({
                headers: expect.objectContaining({ 'PRIVATE-TOKEN': 'env-token' }),
            }),
        );
    });

    it('retries createNote without mergeRequestDiffHeadSha when the server rejects it', async () => {
        const fetchMock = jest.fn()
            .mockResolvedValueOnce(createResponse({
                errors: [{ message: "InputObject 'CreateNoteInput' doesn't accept argument 'mergeRequestDiffHeadSha'" }],
            }))
            .mockResolvedValueOnce(createResponse({
                data: {
                    createNote: {
                        errors: [],
                        note: {
                            id: 'gid://gitlab/Note/2',
                            createdAt: '2024-01-01T00:00:00Z',
                            body: 'reply',
                            bodyHtml: '<p>reply</p>',
                            url: 'https://gitlab.example.com/group/project/-/merge_requests/1#note_2',
                            author: {
                                name: 'Alice',
                                username: 'alice',
                                avatarUrl: null,
                                webUrl: 'https://gitlab.example.com/alice',
                            },
                            userPermissions: {
                                resolveNote: true,
                                adminNote: true,
                                createNote: true,
                            },
                            position: null,
                        },
                    },
                },
            }));
        global.fetch = fetchMock as unknown as typeof fetch;

        const client = new GitLabClient({
            getToken: jest.fn().mockResolvedValue('token'),
        } as any);

        const note = await client.createNote(
            'gid://gitlab/MergeRequest/1',
            'reply',
            'gid://gitlab/DiffDiscussion/1',
            'head-sha',
        );

        expect(note.body).toBe('reply');
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(String(fetchMock.mock.calls[0]?.[1]?.body)).toContain('mergeRequestDiffHeadSha');
        expect(String(fetchMock.mock.calls[1]?.[1]?.body)).not.toContain('mergeRequestDiffHeadSha');
    });
});