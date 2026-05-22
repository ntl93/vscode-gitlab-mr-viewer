import * as vscode from 'vscode';
import {
  ConnectionSettingsInput,
  ExtensionSettings,
  updateExtensionSettings,
  validateExtensionSettings,
} from '../config/settings';
import { log } from '../log';

const TOKEN_SECRET_KEY = 'gitlabMrView.personalAccessToken';

export class ConnectionStore {
  constructor(private readonly context: vscode.ExtensionContext) { }

  async getToken(): Promise<string | undefined> {
    return this.context.secrets.get(TOKEN_SECRET_KEY);
  }

  async setToken(token: string): Promise<void> {
    await this.context.secrets.store(TOKEN_SECRET_KEY, token);
  }

  async hasConnection(settings: ExtensionSettings): Promise<boolean> {
    const hasValidSettings = validateExtensionSettings(settings).isValid;
    const hasToken = Boolean(await this.getToken());
    log.info('Connection status checked: validSettings=%s, hasToken=%s', hasValidSettings, hasToken);
    return hasValidSettings && hasToken;
  }
}

async function promptValue(options: vscode.InputBoxOptions): Promise<string | undefined> {
  const result = await vscode.window.showInputBox({ ignoreFocusOut: true, ...options });
  const trimmed = result?.trim();
  return trimmed ? trimmed : undefined;
}

export async function configureConnection(context: vscode.ExtensionContext): Promise<void> {
  log.info('Starting GitLab connection configuration');
  const instanceUrl = await promptValue({
    prompt: 'GitLab instance URL',
    placeHolder: 'https://gitlab.com',
  });
  if (!instanceUrl) {
    log.info('Connection configuration cancelled before instance URL input');
    return;
  }

  const projectPath = await promptValue({
    prompt: 'GitLab project path',
    placeHolder: 'group/project',
  });
  if (!projectPath) {
    log.info('Connection configuration cancelled before project path input');
    return;
  }

  const repositoryRootInput = await vscode.window.showInputBox({
    prompt: 'Optional repository root',
    placeHolder: '/path/to/local/repository',
    ignoreFocusOut: true,
  });
  if (repositoryRootInput === undefined) {
    log.info('Connection configuration cancelled before repository root input');
    return;
  }

  const token = await promptValue({
    prompt: 'GitLab Personal Access Token',
    password: true,
    ignoreFocusOut: true,
  });
  if (!token) {
    log.info('Connection configuration cancelled before token input');
    return;
  }

  const input: ConnectionSettingsInput = {
    instanceUrl,
    projectPath,
    repositoryRoot: repositoryRootInput.trim() || undefined,
  };

  await updateExtensionSettings(input);
  await new ConnectionStore(context).setToken(token);
  log.info(
    'Connection configuration saved: instanceUrl=%s, projectPath=%s, repositoryRoot=%s',
    input.instanceUrl,
    input.projectPath,
    input.repositoryRoot ?? '<workspace>',
  );
}
