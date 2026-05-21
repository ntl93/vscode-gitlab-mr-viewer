import * as vscode from 'vscode';
import { DiffPosition } from '../gitlab/types';

const isOldSide = (position: DiffPosition): boolean => position.oldLine !== null;

export function pathFromPosition(position: DiffPosition): string {
  return isOldSide(position) ? position.oldPath : position.newPath;
}

export function commitFromPosition(position: DiffPosition): string {
  return isOldSide(position) ? position.diffRefs.baseSha : position.diffRefs.headSha;
}

export function commentRangeFromPosition(position: DiffPosition): vscode.Range {
  const line = (position.oldLine ?? position.newLine ?? 1) - 1;
  const point = new vscode.Position(line, 0);
  return new vscode.Range(point, point);
}
