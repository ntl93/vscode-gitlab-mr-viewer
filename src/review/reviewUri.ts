import * as vscode from 'vscode';

export const REVIEW_URI_SCHEME = 'gitlab-mr-review';

export type ReviewUriParams = {
  repositoryRoot: string;
  projectId: number;
  mrId: number;
  path?: string;
  commit?: string;
};

const stripLeadingSlash = (value: string): string => value.replace(/^\/+/, '');

export function toReviewUri(params: ReviewUriParams): vscode.Uri {
  const query = JSON.stringify({
    repositoryRoot: params.repositoryRoot,
    projectId: params.projectId,
    mrId: params.mrId,
    commit: params.commit,
  });

  return vscode.Uri.from({
    scheme: REVIEW_URI_SCHEME,
    path: params.path ? `/${stripLeadingSlash(params.path)}` : '',
    query,
  });
}

export function fromReviewUri(uri: vscode.Uri): ReviewUriParams {
  const parsed = JSON.parse(uri.query) as Omit<ReviewUriParams, 'path'>;
  return {
    ...parsed,
    path: uri.path ? stripLeadingSlash(uri.path) : undefined,
  };
}

export function isEmptyReviewUri(uri: vscode.Uri): boolean {
  const params = fromReviewUri(uri);
  return !params.path || !params.commit;
}
