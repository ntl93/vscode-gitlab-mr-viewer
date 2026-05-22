export type GitLabUser = {
  id?: number;
  name: string;
  username: string;
  avatarUrl?: string | null;
  webUrl?: string;
};

export type GitLabProject = {
  id: number;
  path_with_namespace: string;
  web_url?: string;
  default_branch?: string;
};

export type MergeRequestSummary = {
  id: number;
  iid: number;
  project_id: number;
  title: string;
  description?: string;
  state: string;
  web_url: string;
  draft?: boolean;
  sha?: string;
  source_branch: string;
  target_branch: string;
  author: {
    name: string;
    username: string;
    avatar_url?: string | null;
  };
  assignees?: Array<{ name: string; username: string; avatar_url?: string | null }>;
  reviewers?: Array<{ name: string; username: string; avatar_url?: string | null }>;
};

export type MergeRequestDetails = MergeRequestSummary & {
  labels: string[];
  created_at: string;
  updated_at: string;
};

export type MergeRequestNote = {
  id: number;
  body: string;
  created_at: string;
  system: boolean;
  type?: string | null;
  position?: {
    new_path?: string;
    old_path?: string;
  } | null;
  author: {
    name: string;
    username: string;
    avatar_url?: string | null;
  };
};

export type MergeRequestLabelEvent = {
  id: number;
  action: 'add' | 'remove';
  created_at: string;
  label: {
    name: string;
    color: string;
  };
  user: {
    name: string;
    username: string;
    avatar_url?: string | null;
  };
};

export type MergeRequestDiffFile = {
  old_path: string;
  new_path: string;
  new_file: boolean;
  deleted_file: boolean;
  renamed_file: boolean;
  diff: string;
};

export type MergeRequestVersion = {
  id: number;
  base_commit_sha: string;
  head_commit_sha: string;
  start_commit_sha: string;
  diffs: MergeRequestDiffFile[];
};

export type MergeRequestQueryDefinition = {
  label: string;
  query: Record<string, string>;
};

export type OverviewTimelineEvent =
  | {
    type: 'note';
    id: string;
    createdAt: string;
    authorName: string;
    authorAvatarUrl?: string | null;
    body: string;
    system: boolean;
    filePath?: string;
  }
  | {
    type: 'label';
    id: string;
    createdAt: string;
    authorName: string;
    authorAvatarUrl?: string | null;
    action: 'add' | 'remove';
    labelName: string;
    labelColor: string;
  };

export type DiffRefs = {
  baseSha: string;
  headSha: string;
  startSha: string;
};

export type DiffPosition = {
  positionType: 'text' | 'image';
  oldLine: number | null;
  newLine: number | null;
  oldPath: string;
  newPath: string;
  diffRefs: DiffRefs;
};

export type DiffPositionInput = {
  baseSha: string;
  headSha: string;
  startSha: string;
  paths: {
    oldPath: string;
    newPath: string;
  };
  oldLine?: number;
  newLine?: number;
};

export type NotePermissions = {
  resolveNote: boolean;
  adminNote: boolean;
  createNote: boolean;
};

export type TextDiffNote = {
  id: string;
  author: GitLabUser;
  createdAt: string;
  body: string;
  bodyHtml: string;
  url: string;
  userPermissions: NotePermissions;
  position: DiffPosition;
};

export type TextDiffDiscussion = {
  id: string;
  replyId: string;
  createdAt: string;
  resolved: boolean;
  resolvable: boolean;
  notes: TextDiffNote[];
};
