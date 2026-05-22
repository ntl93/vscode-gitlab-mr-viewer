type Disposable = { dispose(): void };

class Uri {
  scheme: string;

  path: string;

  query: string;

  fsPath: string;

  constructor({ scheme, path = '', query = '' }: { scheme: string; path?: string; query?: string }) {
    this.scheme = scheme;
    this.path = path;
    this.query = query;
    this.fsPath = path;
  }

  static parse(value: string): Uri {
    const parsed = new URL(value);
    return new Uri({ scheme: parsed.protocol.replace(':', ''), path: parsed.pathname, query: parsed.search.slice(1) });
  }

  static from(components: { scheme: string; path?: string; query?: string }): Uri {
    return new Uri(components);
  }

  static file(path: string): Uri {
    return new Uri({ scheme: 'file', path });
  }

  static joinPath(base: Uri, ...segments: string[]): Uri {
    const path = [base.path, ...segments].join('/').replace(/\/+/g, '/');
    return new Uri({ scheme: base.scheme, path, query: base.query });
  }

  with(change: Partial<Pick<Uri, 'scheme' | 'path' | 'query'>>): Uri {
    return new Uri({
      scheme: change.scheme ?? this.scheme,
      path: change.path ?? this.path,
      query: change.query ?? this.query,
    });
  }

  toString(): string {
    const query = this.query ? `?${this.query}` : '';
    return `${this.scheme}:${this.path}${query}`;
  }
}

class Position {
  constructor(
    public readonly line: number,
    public readonly character: number,
  ) { }
}

class Range {
  constructor(
    public readonly start: Position,
    public readonly end: Position,
  ) { }
}

class ThemeIcon {
  constructor(public readonly id: string) { }

  static readonly Folder = new ThemeIcon('folder');
}

class ThemeColor {
  constructor(public readonly id: string) { }
}

class MarkdownString {
  isTrusted = false;

  constructor(public readonly value: string) { }
}

class EventEmitter<T> {
  private listeners: Array<(value: T) => void> = [];

  readonly event = (listener: (value: T) => void): Disposable => {
    this.listeners.push(listener);
    return { dispose: () => { } };
  };

  fire(data: T): void {
    this.listeners.forEach(listener => listener(data));
  }
}

class TreeItem {
  label?: string;
  description?: string;
  iconPath?: unknown;
  command?: unknown;
  contextValue?: string;
  resourceUri?: Uri;

  constructor(label: string, public readonly collapsibleState: number = 0) {
    this.label = label;
  }
}

const commentControllers: CommentController[] = [];

class CommentThread {
  comments: unknown[];

  canReply = false;

  contextValue?: string;

  collapsibleState?: number;

  disposed = false;

  constructor(public readonly uri: Uri, public readonly range: Range, comments: unknown[]) {
    this.comments = comments;
  }

  dispose(): void {
    this.disposed = true;
  }
}

class CommentController {
  commentingRangeProvider?: unknown;

  threads: CommentThread[] = [];

  disposed = false;

  constructor(public readonly id: string, public readonly label: string) { }

  createCommentThread(uri: Uri, range: Range, comments: unknown[]): CommentThread {
    const thread = new CommentThread(uri, range, comments);
    this.threads.push(thread);
    return thread;
  }

  dispose(): void {
    this.disposed = true;
  }
}

const configurationValues = new Map<string, unknown>();

const createConfig = (section: string) => ({
  get<T>(key: string): T | undefined {
    return configurationValues.get(`${section}.${key}`) as T | undefined;
  },
  async update(key: string, value: unknown): Promise<void> {
    configurationValues.set(`${section}.${key}`, value);
  },
});

const commandsRegistry = new Map<string, (...args: unknown[]) => unknown>();

const windowApi = {
  showInputBox: jest.fn(),
  showQuickPick: jest.fn(),
  showWarningMessage: jest.fn(),
  showInformationMessage: jest.fn(),
  createOutputChannel: jest.fn((_name: string, _options?: unknown) => ({
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    append: jest.fn(),
    appendLine: jest.fn(),
    clear: jest.fn(),
    show: jest.fn(),
    hide: jest.fn(),
    dispose: jest.fn(),
  })),
  createWebviewPanel: jest.fn((_viewType, title) => ({
    title,
    webview: {
      html: '',
      cspSource: 'vscode-test',
      asWebviewUri: (uri: Uri) => uri,
    },
    reveal: jest.fn(),
    onDidDispose: jest.fn(),
  })),
  registerTreeDataProvider: jest.fn((_id, provider) => ({ dispose: jest.fn(), provider })),
  registerFileDecorationProvider: jest.fn(provider => ({ dispose: jest.fn(), provider })),
};

const workspaceApi = {
  workspaceFolders: undefined as Array<{ uri: Uri }> | undefined,
  getConfiguration: jest.fn((section: string) => createConfig(section)),
  registerTextDocumentContentProvider: jest.fn((_scheme, provider) => ({ dispose: jest.fn(), provider })),
};

const commentsApi = {
  createCommentController: jest.fn((id: string, label: string) => {
    const controller = new CommentController(id, label);
    commentControllers.push(controller);
    return controller;
  }),
};

const commandsApi = {
  registerCommand: jest.fn((name: string, callback: (...args: unknown[]) => unknown) => {
    commandsRegistry.set(name, callback);
    return { dispose: jest.fn() };
  }),
  executeCommand: jest.fn(async (name: string, ...args: unknown[]) => commandsRegistry.get(name)?.(...args)),
};

export const __reset = (): void => {
  configurationValues.clear();
  commandsRegistry.clear();
  commentControllers.length = 0;
  workspaceApi.workspaceFolders = undefined;
  jest.clearAllMocks();
};

export const __setConfiguration = (values: Record<string, unknown>): void => {
  Object.entries(values).forEach(([key, value]) => configurationValues.set(key, value));
};

export const __getCommentControllers = (): CommentController[] => commentControllers;

export {
  CommentController,
  CommentThread,
  EventEmitter,
  MarkdownString,
  Position,
  Range,
  ThemeIcon,
  ThemeColor,
  TreeItem,
  Uri,
  commandsApi as commands,
  commentsApi as comments,
  windowApi as window,
  workspaceApi as workspace,
};

export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
export const CommentThreadCollapsibleState = { Collapsed: 0, Expanded: 1 };
export const CommentMode = { Editing: 0, Preview: 1 };
export const ViewColumn = { Active: 1 };
export const ConfigurationTarget = { Global: 1 };
