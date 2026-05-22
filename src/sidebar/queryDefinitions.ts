import { MergeRequestQueryDefinition } from '../gitlab/types';

export function buildReviewerQuery(username: string): Record<string, string> {
  return {
    reviewer_username: username,
    state: 'opened',
  };
}

export const DEFAULT_QUERY_GROUPS: MergeRequestQueryDefinition[] = [
  {
    label: 'All merge requests',
    query: {
      scope: 'all',
      state: 'all',
    },
  },
  {
    label: 'Assigned to me',
    query: {
      scope: 'assigned_to_me',
      state: 'opened',
    },
  },
  {
    label: 'Review requested',
    query: buildReviewerQuery('<current_user>'),
  },
  {
    label: 'Created by me',
    query: {
      scope: 'created_by_me',
      state: 'opened',
    },
  },
  {
    label: 'All open merge requests',
    query: {
      scope: 'all',
      state: 'opened',
    },
  },
];
