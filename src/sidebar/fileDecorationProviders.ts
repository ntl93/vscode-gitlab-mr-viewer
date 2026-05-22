import * as vscode from 'vscode';
import { MergeRequestDiffFile } from '../gitlab/types';

export const CHANGE_TYPE_QUERY_KEY = 'changeType';
export const HAS_COMMENTS_QUERY_KEY = 'hasComments';

export const ADDED = 'added';
export const MODIFIED = 'modified';
export const DELETED = 'deleted';
export const RENAMED = 'renamed';

export type ChangedFileChangeType =
  | typeof ADDED
  | typeof MODIFIED
  | typeof DELETED
  | typeof RENAMED;

export const getChangedFileChangeType = (file: MergeRequestDiffFile): ChangedFileChangeType => {
  if (file.new_file) {
    return ADDED;
  }
  if (file.deleted_file) {
    return DELETED;
  }
  if (file.renamed_file) {
    return RENAMED;
  }
  return MODIFIED;
};

export const buildChangedFileResourceUri = (
  filePath: string,
  file: MergeRequestDiffFile,
  hasComments: boolean,
): vscode.Uri => {
  const query = new URLSearchParams([
    [CHANGE_TYPE_QUERY_KEY, getChangedFileChangeType(file)],
    [HAS_COMMENTS_QUERY_KEY, String(hasComments)],
  ]).toString();

  return vscode.Uri.file(filePath).with({ query });
};

const changeTypeDecorations: Record<ChangedFileChangeType, vscode.FileDecoration> = {
  [ADDED]: {
    badge: 'A',
    color: new vscode.ThemeColor('gitDecoration.addedResourceForeground'),
  },
  [MODIFIED]: {
    badge: 'M',
  },
  [DELETED]: {
    badge: 'D',
    color: new vscode.ThemeColor('gitDecoration.deletedResourceForeground'),
  },
  [RENAMED]: {
    badge: 'R',
    color: new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'),
  },
};

export const hasCommentsDecorationProvider: vscode.FileDecorationProvider = {
  provideFileDecoration: uri => {
    if (uri.scheme !== 'file') {
      return undefined;
    }

    const hasComments = new URLSearchParams(uri.query).get(HAS_COMMENTS_QUERY_KEY) === 'true';
    return hasComments ? { badge: '💬' } : undefined;
  },
};

export const changeTypeDecorationProvider: vscode.FileDecorationProvider = {
  provideFileDecoration: uri => {
    if (uri.scheme !== 'file') {
      return undefined;
    }

    const changeType = new URLSearchParams(uri.query).get(CHANGE_TYPE_QUERY_KEY) as ChangedFileChangeType | null;
    return changeType ? changeTypeDecorations[changeType] : undefined;
  },
};