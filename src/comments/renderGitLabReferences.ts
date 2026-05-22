const MENTION_RE = /(?<![\w@])@([a-zA-Z0-9_][a-zA-Z0-9_.-]*)/g;
const LABEL_RE = /(?<![\w~])~(?:"([^"]+)"|([a-zA-Z0-9_][a-zA-Z0-9_-]*))/g;

export type GitLabReferenceSummary = {
    mentions: string[];
    labels: string[];
};

const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const transformOutsideMarkdownCode = (input: string, transform: (segment: string) => string): string => {
    let output = '';
    let index = 0;

    while (index < input.length) {
        const fencedStart = input.indexOf('```', index);
        const inlineStart = input.indexOf('`', index);
        const hasFenced = fencedStart !== -1;
        const hasInline = inlineStart !== -1;

        if (!hasFenced && !hasInline) {
            output += transform(input.slice(index));
            break;
        }

        const nextCodeStart = hasFenced && (!hasInline || fencedStart <= inlineStart) ? fencedStart : inlineStart;
        output += transform(input.slice(index, nextCodeStart));

        if (nextCodeStart === fencedStart) {
            const fencedEnd = input.indexOf('```', fencedStart + 3);
            if (fencedEnd === -1) {
                output += input.slice(fencedStart);
                break;
            }

            const fenceClose = fencedEnd + 3;
            output += input.slice(fencedStart, fenceClose);
            index = fenceClose;
            continue;
        }

        let ticks = 1;
        while (input[inlineStart + ticks] === '`') {
            ticks += 1;
        }

        const delimiter = '`'.repeat(ticks);
        const inlineEnd = input.indexOf(delimiter, inlineStart + ticks);
        if (inlineEnd === -1) {
            output += input.slice(inlineStart);
            break;
        }

        const codeClose = inlineEnd + ticks;
        output += input.slice(inlineStart, codeClose);
        index = codeClose;
    }

    return output;
};

const transformGitLabReferences = (input: string, replacements: {
    mention: (username: string) => string;
    label: (label: string) => string;
}): string =>
    transformOutsideMarkdownCode(input, segment =>
        segment
            .replace(LABEL_RE, (_, quotedLabel: string | undefined, unquotedLabel: string | undefined) => {
                return replacements.label(quotedLabel ?? unquotedLabel ?? '');
            })
            .replace(MENTION_RE, (_, username: string) => replacements.mention(username)),
    );

export const inspectGitLabReferences = (input: string): GitLabReferenceSummary => {
    const mentions: string[] = [];
    const labels: string[] = [];

    transformOutsideMarkdownCode(input, segment => {
        segment.replace(LABEL_RE, (_, quotedLabel: string | undefined, unquotedLabel: string | undefined) => {
            const label = quotedLabel ?? unquotedLabel;
            if (label) {
                labels.push(label);
            }
            return '';
        });

        segment.replace(MENTION_RE, (_, username: string) => {
            mentions.push(username);
            return '';
        });

        return segment;
    });

    return { mentions, labels };
};

export const renderGitLabReferencesMarkdown = (input: string): string =>
    transformGitLabReferences(input, {
        mention: username => `**\`@${username}\`**`,
        label: label => `**\`~${label}\`**`,
    });

export const renderGitLabReferencesHtml = (input: string): string =>
    transformGitLabReferences(input, {
        mention: username => `<span class="gl-mention">@${escapeHtml(username)}</span>`,
        label: label => `<span class="gl-label">~${escapeHtml(label)}</span>`,
    });
