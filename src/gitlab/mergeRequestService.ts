import { WorkspaceContext, type ProjectContext } from '../context/workspaceContext';
import { GitLabClient } from './gitlabClient';
import {
  DiffPositionInput,
  MergeRequestDetails,
  MergeRequestQueryDefinition,
  MergeRequestSummary,
  MergeRequestVersion,
  OverviewTimelineEvent,
  TextDiffDiscussion,
  TextDiffNote,
} from './types';

export type OverviewPayload = {
  mr: MergeRequestDetails;
  timeline: OverviewTimelineEvent[];
};

export type ReviewFileRequest = {
  projectId: number;
  path: string;
  ref: string;
};

const CURRENT_USER_PLACEHOLDER = '<current_user>';

const getRestIdFromGqlId = (gqlId: string): number => Number(gqlId.split('/').pop());

export class MergeRequestService {
  private readonly cachedVersions = new Map<number, MergeRequestVersion>();

  private readonly cachedMergeRequests = new Map<number, MergeRequestSummary>();

  constructor(
    private readonly gitlabClient: GitLabClient,
    private readonly workspaceContext: WorkspaceContext,
  ) { }

  getProjectContext(): Promise<ProjectContext> {
    return this.workspaceContext.resolveProjectContext();
  }

  async listGroupMergeRequests(group: MergeRequestQueryDefinition): Promise<MergeRequestSummary[]> {
    const projectContext = await this.getProjectContext();
    const query = Object.fromEntries(
      Object.entries(group.query).map(([key, value]) => [
        key,
        value === CURRENT_USER_PLACEHOLDER ? projectContext.currentUsername : value,
      ]),
    );

    const mrs = await this.gitlabClient.listMergeRequests(projectContext.projectId, query);
    mrs.forEach(mr => this.cachedMergeRequests.set(mr.id, mr));
    return mrs;
  }

  async getOverviewPayload(mr: MergeRequestSummary): Promise<OverviewPayload> {
    const [details, notes, labelEvents] = await Promise.all([
      this.gitlabClient.getMergeRequest(mr.project_id, mr.iid),
      this.gitlabClient.listMergeRequestNotes(mr.project_id, mr.iid),
      this.gitlabClient.listMergeRequestLabelEvents(mr.project_id, mr.iid),
    ]);

    const timeline: OverviewTimelineEvent[] = [
      ...notes.map(note => ({
        type: 'note' as const,
        id: String(note.id),
        createdAt: note.created_at,
        authorName: note.author.name,
        authorAvatarUrl: note.author.avatar_url,
        body: note.body,
        system: note.system,
        filePath: note.position?.new_path || note.position?.old_path || undefined,
      })),
      ...labelEvents.map(event => ({
        type: 'label' as const,
        id: String(event.id),
        createdAt: event.created_at,
        authorName: event.user.name,
        authorAvatarUrl: event.user.avatar_url,
        action: event.action,
        labelName: event.label.name,
        labelColor: event.label.color,
      })),
    ].sort((left, right) => left.createdAt.localeCompare(right.createdAt));

    this.cachedMergeRequests.set(mr.id, { ...mr, ...details });
    return { mr: details, timeline };
  }

  async getLatestDiffVersion(mr: MergeRequestSummary): Promise<MergeRequestVersion> {
    const cached = this.cachedVersions.get(mr.id);
    if (cached) {
      return cached;
    }

    const versions = await this.gitlabClient.listMergeRequestVersions(mr.project_id, mr.iid);
    const latest = versions[0];
    if (!latest) {
      throw new Error(`No diff versions found for merge request !${mr.iid}.`);
    }

    const fullVersion = await this.gitlabClient.getMergeRequestVersion(mr.project_id, mr.iid, latest.id);
    this.cachedVersions.set(mr.id, fullVersion);
    this.cachedMergeRequests.set(mr.id, mr);
    return fullVersion;
  }

  getReviewFileContent(reviewRequest: ReviewFileRequest): Promise<string> {
    return this.gitlabClient.getRepositoryFileRaw(
      reviewRequest.projectId,
      reviewRequest.path,
      reviewRequest.ref,
    );
  }

  async getDiscussions(mr: MergeRequestSummary): Promise<TextDiffDiscussion[]> {
    const projectContext = await this.getProjectContext();
    this.cachedMergeRequests.set(mr.id, mr);
    return this.gitlabClient.getDiscussions(projectContext.projectPath, mr.iid);
  }

  async canUserComment(mr: MergeRequestSummary): Promise<boolean> {
    const projectContext = await this.getProjectContext();
    this.cachedMergeRequests.set(mr.id, mr);
    const permissions = await this.gitlabClient.getMrPermissions(projectContext.projectPath, mr.iid);
    return permissions.createNote;
  }

  createDiffNote(mrId: number, body: string, position: DiffPositionInput): Promise<TextDiffDiscussion> {
    return this.gitlabClient.createDiffNote(`gid://gitlab/MergeRequest/${mrId}`, body, position);
  }

  createNote(mrId: number, body: string, replyId?: string, headSha?: string): Promise<TextDiffNote> {
    return this.gitlabClient.createNote(`gid://gitlab/MergeRequest/${mrId}`, body, replyId, headSha);
  }

  deleteNote(noteGqlId: string): Promise<void> {
    return this.gitlabClient.deleteNote(noteGqlId);
  }

  async updateNoteBody(
    noteGqlId: string,
    newBody: string,
    originalBody: string,
    mr: MergeRequestSummary,
  ): Promise<void> {
    const latest = await this.gitlabClient.getMrNote(mr.project_id, mr.iid, getRestIdFromGqlId(noteGqlId));
    if (latest.body !== originalBody) {
      throw new Error('This comment changed after you last viewed it and cannot be edited safely.');
    }
    await this.gitlabClient.updateNoteBody(noteGqlId, newBody);
  }

  setDiscussionResolved(replyId: string, resolved: boolean): Promise<void> {
    return this.gitlabClient.setDiscussionResolved(replyId, resolved);
  }

  getCachedMrVersion(mrId: number): MergeRequestVersion | undefined {
    return this.cachedVersions.get(mrId);
  }

  getCachedMergeRequest(mrId: number): MergeRequestSummary | undefined {
    return this.cachedMergeRequests.get(mrId);
  }

  clearCache(): void {
    this.cachedVersions.clear();
    this.cachedMergeRequests.clear();
    this.workspaceContext.clearCache();
  }
}
