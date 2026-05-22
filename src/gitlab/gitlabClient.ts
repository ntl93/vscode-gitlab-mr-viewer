import { ConnectionStore } from '../auth/connectionStore';
import { getExtensionSettings, getPreferredInstanceUrl } from '../config/settings';
import { resolveGitLabConnection } from '../context/gitlabConnection';
import { log } from '../log';
import {
  DiffPositionInput,
  GitLabProject,
  GitLabUser,
  MergeRequestDetails,
  MergeRequestLabelEvent,
  MergeRequestNote,
  MergeRequestSummary,
  MergeRequestVersion,
  TextDiffDiscussion,
  TextDiffNote,
} from './types';

type GraphqlResponse<T> = {
  data?: T;
  errors?: Array<{ message: string }>;
};

type DiscussionNode = {
  id: string;
  replyId: string;
  createdAt: string;
  resolved: boolean;
  resolvable: boolean;
  notes: {
    nodes: Array<{
      id: string;
      createdAt: string;
      body: string;
      bodyHtml: string;
      url: string;
      author: {
        name: string;
        username: string;
        avatarUrl: string | null;
        webUrl?: string;
      };
      userPermissions: {
        resolveNote: boolean;
        adminNote: boolean;
        createNote: boolean;
      };
      position: {
        positionType: 'text' | 'image';
        oldLine: number | null;
        newLine: number | null;
        oldPath: string;
        newPath: string;
        diffRefs: {
          baseSha: string;
          headSha: string;
          startSha: string;
        };
      } | null;
    }>;
  };
};

const ensureTrailingSlash = (value: string): string => value.replace(/\/?$/, '/');

const toAbsoluteUrl = (baseUrl: string, value?: string | null): string | undefined => {
  if (!value) return undefined;
  try {
    return new URL(value, ensureTrailingSlash(baseUrl)).toString();
  } catch {
    return value;
  }
};

const graphqlNoteFields = `
  id
  createdAt
  body
  bodyHtml
  url
  author {
    name
    username
    avatarUrl
    webUrl
  }
  userPermissions {
    resolveNote
    adminNote
    createNote
  }
  position {
    positionType
    oldLine
    newLine
    oldPath
    newPath
    diffRefs {
      baseSha
      headSha
      startSha
    }
  }
`;

const graphqlDiscussionFields = `
  id
  replyId
  createdAt
  resolved
  resolvable
  notes {
    nodes {
      ${graphqlNoteFields}
    }
  }
`;

const legacyCreateNoteMutation = `
  mutation CreateNote($issuableId: NoteableID!, $body: String!, $replyId: DiscussionID) {
    createNote(input: { noteableId: $issuableId, body: $body, discussionId: $replyId }) {
      errors
      note {
        ${graphqlNoteFields}
      }
    }
  }
`;

const createNoteMutation = `
  mutation CreateNote(
    $issuableId: NoteableID!
    $body: String!
    $replyId: DiscussionID
    $mergeRequestDiffHeadSha: String
  ) {
    createNote(
      input: {
        noteableId: $issuableId
        body: $body
        discussionId: $replyId
        mergeRequestDiffHeadSha: $mergeRequestDiffHeadSha
      }
    ) {
      errors
      note {
        ${graphqlNoteFields}
      }
    }
  }
`;

const mapDiscussionNote = (instanceUrl: string, note: DiscussionNode['notes']['nodes'][number]): TextDiffNote | undefined => {
  if (!note.position || note.position.positionType !== 'text') {
    return undefined;
  }

  return {
    id: note.id,
    createdAt: note.createdAt,
    body: note.body,
    bodyHtml: note.bodyHtml,
    url: toAbsoluteUrl(instanceUrl, note.url) ?? note.url,
    author: {
      name: note.author.name,
      username: note.author.username,
      avatarUrl: toAbsoluteUrl(instanceUrl, note.author.avatarUrl) ?? null,
      webUrl: toAbsoluteUrl(instanceUrl, note.author.webUrl),
    },
    userPermissions: note.userPermissions,
    position: note.position,
  };
};

const mapDiscussion = (instanceUrl: string, discussion: DiscussionNode): TextDiffDiscussion | undefined => {
  const notes = discussion.notes.nodes
    .map(note => mapDiscussionNote(instanceUrl, note))
    .filter((note): note is TextDiffNote => Boolean(note));

  if (notes.length === 0) {
    return undefined;
  }

  return {
    id: discussion.id,
    replyId: discussion.replyId,
    createdAt: discussion.createdAt,
    resolved: discussion.resolved,
    resolvable: discussion.resolvable,
    notes,
  };
};

const isUnsupportedMergeRequestDiffHeadShaError = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.message.includes('mergeRequestDiffHeadSha');
};

export class GitLabClient {
  constructor(private readonly connectionStore: ConnectionStore) { }

  private async getAuthState(instanceUrlOverride?: string): Promise<{ instanceUrl: string; token: string }> {
    const settings = getExtensionSettings();
    const token = await this.connectionStore.getToken();
    const instanceUrl = instanceUrlOverride
      ?? getPreferredInstanceUrl(settings)
      ?? (await resolveGitLabConnection(settings)).instanceUrl;
    if (!token) {
      throw new Error('GitLab Personal Access Token is not configured. Set GITLAB_TOKEN or run Configure Connection.');
    }
    return { instanceUrl, token };
  }

  private async handleResponse(response: Response, path: string): Promise<Response> {
    if (response.ok) {
      return response;
    }

    const body = await response.text().catch(() => '');
    const msg = `GitLab request failed for ${path} with status ${response.status}${body ? `: ${body}` : ''}`;
    log.error(msg);
    throw new Error(msg);
  }

  private async buildRestUrl(path: string, instanceUrlOverride?: string): Promise<string> {
    const { instanceUrl } = await this.getAuthState(instanceUrlOverride);
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return new URL(`./api/v4${normalizedPath}`, ensureTrailingSlash(instanceUrl)).toString();
  }

  async requestJson<T>(path: string, init: RequestInit = {}, instanceUrlOverride?: string): Promise<T> {
    const { token } = await this.getAuthState(instanceUrlOverride);
    const url = await this.buildRestUrl(path, instanceUrlOverride);
    log.info('REST request: %s %s', init.method || 'GET', url);
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        'PRIVATE-TOKEN': token,
        ...(init.headers ?? {}),
      },
    });

    await this.handleResponse(response, path);
    return (await response.json()) as T;
  }

  async requestText(path: string, init: RequestInit = {}, instanceUrlOverride?: string): Promise<string> {
    const { token } = await this.getAuthState(instanceUrlOverride);
    const url = await this.buildRestUrl(path, instanceUrlOverride);
    const response = await fetch(url, {
      ...init,
      headers: {
        'PRIVATE-TOKEN': token,
        ...(init.headers ?? {}),
      },
    });

    await this.handleResponse(response, path);
    return response.text();
  }

  async graphqlRequest<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const { instanceUrl, token } = await this.getAuthState();
    const endpoint = new URL('./api/graphql', ensureTrailingSlash(instanceUrl)).toString();
    log.info('GraphQL request to %s, variables: %s', endpoint, JSON.stringify(variables));
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query, variables }),
    });

    await this.handleResponse(response, '/api/graphql');
    const payload = (await response.json()) as GraphqlResponse<T>;
    if (payload.errors?.length) {
      const message = payload.errors.map(error => error.message).join(', ');
      log.error('GraphQL request failed: %s', message);
      throw new Error(message);
    }
    if (!payload.data) {
      throw new Error('GitLab GraphQL response did not include data.');
    }
    return payload.data;
  }

  getCurrentUser(instanceUrlOverride?: string): Promise<GitLabUser> {
    return this.requestJson<GitLabUser>('/user', {}, instanceUrlOverride);
  }

  getProjectByPath(projectPath: string, instanceUrlOverride?: string): Promise<GitLabProject> {
    return this.requestJson<GitLabProject>(
      `/projects/${encodeURIComponent(projectPath)}`,
      {},
      instanceUrlOverride,
    );
  }

  listMergeRequests(projectId: number, query: Record<string, string>): Promise<MergeRequestSummary[]> {
    const params = new URLSearchParams(query);
    return this.requestJson<MergeRequestSummary[]>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests?${params.toString()}`,
    );
  }

  getMergeRequest(projectId: number, iid: number): Promise<MergeRequestDetails> {
    return this.requestJson<MergeRequestDetails>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests/${iid}`,
    );
  }

  listMergeRequestNotes(projectId: number, iid: number): Promise<MergeRequestNote[]> {
    return this.requestJson<MergeRequestNote[]>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests/${iid}/notes?sort=asc&order_by=created_at`,
    );
  }

  listMergeRequestLabelEvents(projectId: number, iid: number): Promise<MergeRequestLabelEvent[]> {
    return this.requestJson<MergeRequestLabelEvent[]>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests/${iid}/resource_label_events?sort=asc`,
    );
  }

  listMergeRequestVersions(projectId: number, iid: number): Promise<MergeRequestVersion[]> {
    return this.requestJson<MergeRequestVersion[]>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests/${iid}/versions`,
    );
  }

  getMergeRequestVersion(projectId: number, iid: number, versionId: number): Promise<MergeRequestVersion> {
    return this.requestJson<MergeRequestVersion>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests/${iid}/versions/${versionId}`,
    );
  }

  getRepositoryFileRaw(projectId: number, path: string, ref: string): Promise<string> {
    const encodedProject = encodeURIComponent(String(projectId));
    const encodedPath = encodeURIComponent(path.replace(/^\/+/, ''));
    const encodedRef = encodeURIComponent(ref);
    return this.requestText(
      `/projects/${encodedProject}/repository/files/${encodedPath}/raw?ref=${encodedRef}`,
    );
  }

  async getDiscussions(projectPath: string, mrIid: number): Promise<TextDiffDiscussion[]> {
    const { instanceUrl } = await this.getAuthState();
    const query = `
      query GetMrDiscussions($namespaceWithPath: ID!, $iid: String!, $afterCursor: String) {
        project(fullPath: $namespaceWithPath) {
          mergeRequest(iid: $iid) {
            discussions(after: $afterCursor) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                ${graphqlDiscussionFields}
              }
            }
          }
        }
      }
    `;

    const pages: TextDiffDiscussion[] = [];
    let afterCursor: string | undefined;

    do {
      const result = await this.graphqlRequest<{
        project?: {
          mergeRequest?: {
            discussions: {
              pageInfo: { hasNextPage: boolean; endCursor?: string };
              nodes: DiscussionNode[];
            };
          };
        };
      }>(query, {
        namespaceWithPath: projectPath,
        iid: String(mrIid),
        afterCursor,
      });

      const discussions = result.project?.mergeRequest?.discussions;
      if (!discussions) {
        throw new Error(`Merge request !${mrIid} discussions were not found.`);
      }

      pages.push(
        ...discussions.nodes
          .map(discussion => mapDiscussion(instanceUrl, discussion))
          .filter((discussion): discussion is TextDiffDiscussion => Boolean(discussion)),
      );

      afterCursor = discussions.pageInfo.hasNextPage ? discussions.pageInfo.endCursor : undefined;
    } while (afterCursor);

    return pages;
  }

  async createDiffNote(
    mrGqlId: string,
    body: string,
    position: DiffPositionInput,
  ): Promise<TextDiffDiscussion> {
    const { instanceUrl } = await this.getAuthState();
    const mutation = `
      mutation CreateDiffNote($issuableId: NoteableID!, $body: String!, $position: DiffPositionInput!) {
        createDiffNote(input: { noteableId: $issuableId, body: $body, position: $position }) {
          errors
          note {
            discussion {
              ${graphqlDiscussionFields}
            }
          }
        }
      }
    `;

    const result = await this.graphqlRequest<{
      createDiffNote: { errors: string[]; note?: { discussion?: DiscussionNode } };
    }>(mutation, { issuableId: mrGqlId, body, position });

    if (result.createDiffNote.errors.length) {
      throw new Error(result.createDiffNote.errors.join(', '));
    }

    const discussion = result.createDiffNote.note?.discussion;
    const mapped = discussion ? mapDiscussion(instanceUrl, discussion) : undefined;
    if (!mapped) {
      throw new Error('GitLab did not return the created diff discussion.');
    }

    return mapped;
  }

  async createNote(
    mrGqlId: string,
    body: string,
    replyId?: string,
    mergeRequestDiffHeadSha?: string,
  ): Promise<TextDiffNote> {
    const { instanceUrl } = await this.getAuthState();
    const runCreateNote = async (includeHeadSha: boolean) =>
      this.graphqlRequest<{
        createNote: { errors: string[]; note?: DiscussionNode['notes']['nodes'][number] };
      }>(includeHeadSha ? createNoteMutation : legacyCreateNoteMutation, {
        issuableId: mrGqlId,
        body,
        replyId,
        mergeRequestDiffHeadSha: includeHeadSha ? mergeRequestDiffHeadSha : undefined,
      });

    let result;
    try {
      result = await runCreateNote(Boolean(mergeRequestDiffHeadSha));
    } catch (error) {
      if (!mergeRequestDiffHeadSha || !isUnsupportedMergeRequestDiffHeadShaError(error)) {
        throw error;
      }
      log.warn('Retrying createNote without mergeRequestDiffHeadSha for server compatibility.');
      result = await runCreateNote(false);
    }

    if (result.createNote.errors.length) {
      throw new Error(result.createNote.errors.join(', '));
    }

    const rawNote = result.createNote.note;
    if (!rawNote) {
      throw new Error('GitLab did not return the created note.');
    }

    const mapped = mapDiscussionNote(instanceUrl, rawNote);
    if (mapped) {
      return mapped;
    }

    // Reply notes may not have a position — build a minimal TextDiffNote
    return {
      id: rawNote.id,
      createdAt: rawNote.createdAt,
      body: rawNote.body,
      bodyHtml: rawNote.bodyHtml,
      url: toAbsoluteUrl(instanceUrl, rawNote.url) ?? rawNote.url,
      author: {
        name: rawNote.author.name,
        username: rawNote.author.username,
        avatarUrl: toAbsoluteUrl(instanceUrl, rawNote.author.avatarUrl) ?? null,
        webUrl: toAbsoluteUrl(instanceUrl, rawNote.author.webUrl),
      },
      userPermissions: rawNote.userPermissions,
      position: rawNote.position ?? {
        positionType: 'text',
        oldLine: null,
        newLine: null,
        oldPath: '',
        newPath: '',
        diffRefs: { baseSha: '', headSha: '', startSha: '' },
      },
    };
  }

  async deleteNote(noteGqlId: string): Promise<void> {
    const mutation = `
      mutation DestroyNote($noteId: NoteID!) {
        destroyNote(input: { id: $noteId }) {
          errors
        }
      }
    `;
    const result = await this.graphqlRequest<{ destroyNote: { errors: string[] } }>(mutation, {
      noteId: noteGqlId,
    });
    if (result.destroyNote.errors.length) {
      throw new Error(result.destroyNote.errors.join(', '));
    }
  }

  async updateNoteBody(noteGqlId: string, body: string): Promise<void> {
    const mutation = `
      mutation UpdateNote($noteId: NoteID!, $body: String) {
        updateNote(input: { id: $noteId, body: $body }) {
          errors
        }
      }
    `;
    const result = await this.graphqlRequest<{ updateNote: { errors: string[] } }>(mutation, {
      noteId: noteGqlId,
      body,
    });
    if (result.updateNote.errors.length) {
      throw new Error(result.updateNote.errors.join(', '));
    }
  }

  async setDiscussionResolved(replyId: string, resolved: boolean): Promise<void> {
    const mutation = `
      mutation DiscussionToggleResolve($replyId: DiscussionID!, $resolved: Boolean!) {
        discussionToggleResolve(input: { id: $replyId, resolve: $resolved }) {
          errors
        }
      }
    `;
    const result = await this.graphqlRequest<{ discussionToggleResolve: { errors: string[] } }>(
      mutation,
      { replyId, resolved },
    );
    if (result.discussionToggleResolve.errors.length) {
      throw new Error(result.discussionToggleResolve.errors.join(', '));
    }
  }

  async getMrPermissions(projectPath: string, mrIid: number): Promise<{ createNote: boolean }> {
    const query = `
      query GetMrPermissions($namespaceWithPath: ID!, $iid: String!) {
        project(fullPath: $namespaceWithPath) {
          mergeRequest(iid: $iid) {
            userPermissions {
              createNote
            }
          }
        }
      }
    `;

    const result = await this.graphqlRequest<{
      project?: { mergeRequest?: { userPermissions?: { createNote?: boolean } } };
    }>(query, {
      namespaceWithPath: projectPath,
      iid: String(mrIid),
    });

    return {
      createNote: Boolean(result.project?.mergeRequest?.userPermissions?.createNote),
    };
  }

  getMrNote(projectId: number, mrIid: number, noteId: number): Promise<{ body: string }> {
    return this.requestJson<{ body: string }>(
      `/projects/${encodeURIComponent(String(projectId))}/merge_requests/${mrIid}/notes/${noteId}`,
    );
  }
}
