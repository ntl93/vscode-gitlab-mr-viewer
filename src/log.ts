import { format } from 'node:util';
import * as vscode from 'vscode';

let outputChannel: vscode.LogOutputChannel | undefined;

const formatMessage = (message: string, args: unknown[]): string =>
  args.length > 0 ? format(message, ...args) : message;

export function getOutputChannel(): vscode.LogOutputChannel {
  if (!outputChannel) {
    outputChannel = vscode.window.createOutputChannel('GitLab MR View', { log: true });
  }
  return outputChannel;
}

export const log = {
  info(message: string, ...args: unknown[]): void {
    getOutputChannel().info(formatMessage(message, args));
  },
  debug(message: string, ...args: unknown[]): void {
    getOutputChannel().debug(formatMessage(message, args));
  },
  warn(message: string, ...args: unknown[]): void {
    getOutputChannel().warn(formatMessage(message, args));
  },
  error(message: string, ...args: unknown[]): void {
    getOutputChannel().error(formatMessage(message, args));
  },
};
