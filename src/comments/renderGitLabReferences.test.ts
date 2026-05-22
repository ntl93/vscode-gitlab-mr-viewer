import {
    inspectGitLabReferences,
    renderGitLabReferencesHtml,
    renderGitLabReferencesMarkdown,
} from './renderGitLabReferences';

describe('renderGitLabReferencesMarkdown', () => {
    it('renders mentions and labels in plain markdown text', () => {
        expect(renderGitLabReferencesMarkdown('hello @alice fix ~bug and ~"in progress"')).toBe(
            'hello **`@alice`** fix **`~bug`** and **`~in progress`**',
        );
    });

    it('does not render references inside inline or fenced code', () => {
        expect(renderGitLabReferencesMarkdown('mention @alice and `@inline ~code`')).toBe(
            'mention **`@alice`** and `@inline ~code`',
        );

        expect(renderGitLabReferencesMarkdown('```ts\nconst a = "@alice ~bug";\n```')).toBe(
            '```ts\nconst a = "@alice ~bug";\n```',
        );
    });

    it('does not treat email addresses or doubled sigils as references', () => {
        expect(renderGitLabReferencesMarkdown('user@example.com @@alice ~~bug')).toBe(
            'user@example.com @@alice ~~bug',
        );
    });
});

describe('renderGitLabReferencesHtml', () => {
    it('renders mentions and labels as styled spans', () => {
        expect(renderGitLabReferencesHtml('hello @alice fix ~bug and ~"in progress"')).toBe(
            'hello <span class="gl-mention">@alice</span> fix <span class="gl-label">~bug</span> and <span class="gl-label">~in progress</span>',
        );
    });

    it('leaves code spans unchanged', () => {
        expect(renderGitLabReferencesHtml('`@alice ~bug` and @bob')).toBe(
            '`@alice ~bug` and <span class="gl-mention">@bob</span>',
        );
    });
});

describe('inspectGitLabReferences', () => {
    it('collects references outside markdown code spans', () => {
        expect(inspectGitLabReferences('hello @alice ~bug `@skip ~skip` ~"ready soon"')).toEqual({
            mentions: ['alice'],
            labels: ['bug', 'ready soon'],
        });
    });
});