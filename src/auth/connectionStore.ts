import * as vscode from 'vscode';
import {
  ConnectionSettingsInput,
  ExtensionSettings,
  updateExtensionSettings,
  validateExtensionSettings,
} from '../config/settings';
import { log } from '../log';

const TOKEN_SECRET_KEY = 'gitlabMrView.personalAccessToken';
const GITLAB_TOKEN_ENV_VAR = 'GITLAB_TOKEN';

export class ConnectionStore {
  constructor(private readonly context: vscode.ExtensionContext) { }

  async getToken(): Promise<string | undefined> {
    const envToken = process.env[GITLAB_TOKEN_ENV_VAR]?.trim();
    if (envToken) {
      return envToken;
    }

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

export async function configureConnection(context: vscode.ExtensionContext): Promise<void> {
  log.info('Starting GitLab connection configuration');
  const instanceUrlInput = await vscode.window.showInputBox({
    prompt: 'Optional GitLab instance URL',
    placeHolder: 'Leave empty to use GITLAB_HOST or infer from the git remote',
    ignoreFocusOut: true,
  });
  if (instanceUrlInput === undefined) {
    log.info('Connection configuration cancelled before optional instance URL input');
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

  const tokenInput = await vscode.window.showInputBox({
    prompt: 'Optional GitLab Personal Access Token',
    placeHolder: 'Leave empty to keep the saved token or use GITLAB_TOKEN',
    password: true,
    ignoreFocusOut: true,
  });
  if (tokenInput === undefined) {
    log.info('Connection configuration cancelled before optional token input');
    return;
  }

  const input: ConnectionSettingsInput = {
    instanceUrl: instanceUrlInput.trim() || undefined,
    repositoryRoot: repositoryRootInput.trim() || undefined,
  };

  await updateExtensionSettings(input);
  const token = tokenInput.trim();
  if (token) {
    await new ConnectionStore(context).setToken(token);
  }
  log.info(
    'Connection configuration saved: instanceUrl=%s, repositoryRoot=%s, tokenSource=%s',
    input.instanceUrl ?? '<auto>',
    input.repositoryRoot ?? '<workspace>',
    token ? 'secret-storage' : process.env[GITLAB_TOKEN_ENV_VAR] ? GITLAB_TOKEN_ENV_VAR : 'unchanged',
  );
}
