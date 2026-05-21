jest.mock('../git/localGit', () => ({
  readFileAtCommit: jest.fn(),
}));

import { readFileAtCommit } from '../git/localGit';
import { ReviewContentProvider } from './reviewContentProvider';
import { toReviewUri } from './reviewUri';

describe('ReviewContentProvider', () => {
  const service = {
    getReviewFileContent: jest.fn().mockResolvedValue('api-content'),
  } as any;

  beforeEach(() => {
    jest.mocked(readFileAtCommit).mockReset();
    service.getReviewFileContent.mockClear();
  });

  it('returns_empty_string_for_empty_review_uri', async () => {
    const provider = new ReviewContentProvider(service);
    const result = await provider.provideTextDocumentContent(
      toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2 }),
    );

    expect(result).toBe('');
  });

  it('uses_local_git_content_before_api_fallback', async () => {
    jest.mocked(readFileAtCommit).mockResolvedValue('local-content');
    const provider = new ReviewContentProvider(service);

    const result = await provider.provideTextDocumentContent(
      toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2, path: 'a.ts', commit: 'abc' }),
    );

    expect(result).toBe('local-content');
    expect(service.getReviewFileContent).not.toHaveBeenCalled();
  });

  it('falls_back_to_gitlab_raw_file_api_when_local_git_misses', async () => {
    jest.mocked(readFileAtCommit).mockResolvedValue(undefined);
    const provider = new ReviewContentProvider(service);

    const result = await provider.provideTextDocumentContent(
      toReviewUri({ repositoryRoot: '/repo', projectId: 1, mrId: 2, path: 'a.ts', commit: 'abc' }),
    );

    expect(result).toBe('api-content');
    expect(service.getReviewFileContent).toHaveBeenCalledWith({ projectId: 1, path: 'a.ts', ref: 'abc' });
  });
});
