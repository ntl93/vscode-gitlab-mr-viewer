import * as vscode from 'vscode';
import { registerProviders } from './extension';

describe('registerProviders', () => {
  beforeEach(() => {
    (vscode as any).__reset();
  });

  it('registers file decoration providers for changed files', () => {
    const context = { subscriptions: [] as Array<{ dispose(): void }> } as any;

    registerProviders(context, {
      mrTreeProvider: {} as any,
      reviewContentProvider: {} as any,
      commentControllerProvider: { disposeAll: jest.fn() } as any,
    } as any);

    expect(vscode.window.registerFileDecorationProvider).toHaveBeenCalledTimes(2);
  });
});