## Plan: GitLab-Flavored Markdown References Rendering (`@username`, `~label`)

**TL;DR**
Render `@username` and `~label`/`~"label name"` GitLab references in diff review comment bodies and webview overview panel with visual styling similar to GitLab's web UI. The approach adds a shared text-transform function used by both contexts: one for VS Code `MarkdownString` (diff comments) and one for the webview HTML (overview panel).

---

## Scope

**Included**
- `@username` references → rendered bold/styled in both diff comments and webview
- `~label` and `~"multi word label"` references → rendered bold/styled in both diff comments and webview
- New CSS classes in `media/overview.css` for webview styling
- Unit tests for the transform functions

**Excluded**
- Other GitLab references (`!MR`, `#issue`, `%milestone`, `$snippet`)
- Linking references to GitLab URLs (no click-through)
- Changes to how author names are displayed in the comment header

---

## Steps

### Phase 1: Create a Shared Transform Module

1. Create `src/comments/renderGitLabReferences.ts`
   - Depends on: none
   - Parallelizable: yes
   - Files:
     - `src/comments/renderGitLabReferences.ts` (new file)
       - function: `renderGitLabReferencesMarkdown` — transforms raw body text, wrapping `@username` and `~label` patterns in markdown bold
       - function: `renderGitLabReferencesHtml` — transforms raw body text, wrapping `@username` and `~label` patterns in HTML `<span>` with CSS classes
   - Details:
     - Regex for username: `/(?<![`\w])@([a-zA-Z0-9_][a-zA-Z0-9_.-]*)/g`
       - Negative lookbehind avoids matching inside backtick code blocks or mid-word
       - Captures: `username` in group 1
     - Regex for label (unquoted): `/(?<![`\w])~([a-zA-Z0-9_-]+)/g`
       - Captures: `label_name` in group 1
     - Regex for label (quoted): `/(?<![`\w])~"([^"]+)"/g`
       - Captures: `label name with spaces` in group 1
     - Both functions must skip matches that are inside fenced code blocks (``` ``` ```) or inline code (`` ` ``). Use a simple approach: split by code blocks first, only transform non-code segments.
     - For markdown output:
       - `@username` → `**\`@username\`**`
       - `~label` → `**\`~label\`**`
       - `~"multi word"` → `**\`~multi word\`**`
     - For HTML output:
       - `@username` → `<span class="gl-mention">@username</span>`
       - `~label` → `<span class="gl-label">~label</span>`
       - `~"multi word"` → `<span class="gl-label">~multi word</span>`

### Phase 2: Integrate into Diff Review Comments

2. Modify `src/comments/gitlabComment.ts` — `renderBody()` method
   - Depends on: Step 1
   - Parallelizable: no (after step 1)
   - Files:
     - `src/comments/gitlabComment.ts`
       - function: `renderBody` — add call to `renderGitLabReferencesMarkdown` before creating the `MarkdownString`
   - Details:
     - Import `renderGitLabReferencesMarkdown` from `./renderGitLabReferences`
     - In `renderBody()`, change:
       ```typescript
       // BEFORE
       const body = new vscode.MarkdownString(renderSuggestions(this.gqlNote.body, this.gqlNote.url));
       
       // AFTER
       const processed = renderGitLabReferencesMarkdown(renderSuggestions(this.gqlNote.body, this.gqlNote.url));
       const body = new vscode.MarkdownString(processed);
       ```
     - Order matters: suggestions are transformed first (they use code blocks), then references are styled (code-block-aware transform avoids corrupting suggestion diffs)

### Phase 3: Integrate into Webview Overview Panel

3. Modify `src/webview/overviewHtml.ts` — `renderMarkdown()` function
   - Depends on: Step 1
   - Parallelizable: yes (parallel with step 2)
   - Files:
     - `src/webview/overviewHtml.ts`
       - function: `renderMarkdown` — add call to `renderGitLabReferencesHtml` on the input text before passing to `markdown.render()`
   - Details:
     - Import `renderGitLabReferencesHtml` from `../comments/renderGitLabReferences`
     - In `renderMarkdown()`, change:
       ```typescript
       // BEFORE
       let html = markdown.render(input || '');
       
       // AFTER
       const processedInput = renderGitLabReferencesHtml(input || '');
       let html = markdown.render(processedInput);
       ```
     - Wait — actually this would double-escape since markdown-it will HTML-encode the span tags. Better approach: apply after markdown rendering as a post-process on the HTML:
       ```typescript
       // BETTER APPROACH - apply AFTER markdown render
       export function renderMarkdown(input: string, baseUrl?: string): string {
         let html = markdown.render(input || '');
         if (baseUrl) {
           html = resolveRelativeLinks(html, baseUrl);
         }
         html = renderGitLabReferencesHtml(html);
         return html;
       }
       ```
     - But this means `renderGitLabReferencesHtml` operates on HTML and needs to avoid replacing content inside HTML tags. Revised approach: make `renderGitLabReferencesHtml` operate on text nodes within HTML (skip `<code>`, `<pre>`, and attribute values). Use regex that avoids matches inside `<...>` and `<code>...</code>` blocks.

     **Simplest correct approach**: operate on the raw markdown input, but output raw HTML spans. Then tell markdown-it `html: true` (already configured). Markdown-it with `html: true` will pass through HTML spans in the input unchanged.
     
     So the approach is:
     ```typescript
     // Apply to input BEFORE markdown-it renders
     export function renderMarkdown(input: string, baseUrl?: string): string {
       const withRefs = renderGitLabReferencesHtml(input || '');
       let html = markdown.render(withRefs);
       if (baseUrl) {
         html = resolveRelativeLinks(html, baseUrl);
       }
       return html;
     }
     ```
     - `renderGitLabReferencesHtml` must still skip code blocks/inline code in the markdown source.
     - Since `markdown.render()` uses `html: true`, raw `<span>` tags in the input will be preserved in the output.

### Phase 4: Add CSS for Webview

4. Modify `media/overview.css` — add `.gl-mention` and `.gl-label` styles
   - Depends on: none
   - Parallelizable: yes
   - Files:
     - `media/overview.css`
       - class: `.gl-mention` — styled like a blue-ish mention pill
       - class: `.gl-label` — styled like a label chip
   - Details:
     - Append at end of file:
       ```css
       .gl-mention {
         font-weight: 600;
         color: var(--vscode-textLink-foreground);
         background: var(--vscode-textCodeBlock-background);
         padding: 1px 5px;
         border-radius: 4px;
         font-size: 0.92em;
       }

       .gl-label {
         font-weight: 600;
         color: var(--vscode-foreground);
         background: var(--vscode-textCodeBlock-background);
         padding: 1px 5px;
         border-radius: 4px;
         border: 1px solid var(--vscode-panel-border);
         font-size: 0.92em;
       }
       ```

### Phase 5: Add Tests

5. Create `src/comments/renderGitLabReferences.test.ts`
   - Depends on: Step 1
   - Parallelizable: yes (after step 1)
   - Files:
     - `src/comments/renderGitLabReferences.test.ts` (new file)
   - Details:
     - Test cases for `renderGitLabReferencesMarkdown`:
       - `@alice` → `**\`@alice\`**`
       - `~bug` → `**\`~bug\`**`
       - `~"in progress"` → `**\`~in progress\`**`
       - inside inline code `` `@alice` `` → unchanged
       - inside fenced code block → unchanged
       - email `user@example.com` → unchanged (preceded by word char)
       - `@@double` → only outer match if applicable or unchanged
     - Test cases for `renderGitLabReferencesHtml`:
       - `@alice` → `<span class="gl-mention">@alice</span>`
       - `~bug` → `<span class="gl-label">~bug</span>`
       - `~"in progress"` → `<span class="gl-label">~in progress</span>`
       - inside code block → unchanged

6. Add test case to existing `src/comments/gitlabComment.test.ts`
   - Depends on: Step 2
   - Parallelizable: no
   - Files:
     - `src/comments/gitlabComment.test.ts`
       - test: `renderBody_styles_at_mentions_and_labels`
   - Details:
     - Create a note with body `"@alice fixed ~bug"` and verify the rendered MarkdownString contains bold/code formatted mentions

---

## Implementation Mapping (CRITICAL)

### `src/comments/renderGitLabReferences.ts` (NEW)

**Role**
- Shared text-transform logic for GitLab-flavored references

**Change Type**
- create

**Exact Targets**

- Functions:
  - `renderGitLabReferencesMarkdown(input: string): string`
    - Split input into code/non-code segments
    - Apply mention/label regex only to non-code segments
    - Replace `@username` with `**\`@username\`**`
    - Replace `~label` with `**\`~label\`**`
    - Replace `~"label name"` with `**\`~label name\`**`
    - Return joined result
  
  - `renderGitLabReferencesHtml(input: string): string`
    - Split input into code/non-code segments (fenced blocks and inline backtick code)
    - Apply mention/label regex only to non-code segments
    - Replace `@username` with `<span class="gl-mention">@username</span>`
    - Replace `~label` with `<span class="gl-label">~label</span>`
    - Replace `~"label name"` with `<span class="gl-label">~label name</span>`
    - Return joined result

  - `transformNonCodeSegments(input: string, transformFn: (segment: string) => string): string` (internal helper)
    - Splits by fenced code blocks (``` ``` ```) and inline code (`` ` ``)
    - Applies `transformFn` to text segments only
    - Preserves code segments verbatim

**Dependencies**
- None (pure string utility)

**Edge Cases**
- `user@example.com` → NOT matched (preceded by word char `r`)
- `@` alone → NOT matched (requires at least 1 char after)
- `~` alone → NOT matched
- Code block content → preserved unchanged
- Nested backticks → handled by splitting on triple-backtick first, then single-backtick

---

### `src/comments/gitlabComment.ts` (MODIFY)

**Role**
- Renders comment bodies for VS Code diff review comment threads

**Change Type**
- modify

**Exact Targets**

- Functions:
  - `renderBody(): GitLabComment`
    - current behavior: calls `renderSuggestions()` then wraps in `MarkdownString`
    - required change: pipe through `renderGitLabReferencesMarkdown()` after `renderSuggestions()`

- Imports:
  - Add: `import { renderGitLabReferencesMarkdown } from './renderGitLabReferences';`

**Dependencies**
- calls `renderGitLabReferencesMarkdown` from `./renderGitLabReferences`

**Edge Cases**
- Suggestion code blocks must not have their content transformed (the ordering `renderSuggestions` first → then `renderGitLabReferencesMarkdown` with code-aware splitting handles this)

---

### `src/webview/overviewHtml.ts` (MODIFY)

**Role**
- Renders HTML for the MR overview webview panel

**Change Type**
- modify

**Exact Targets**

- Functions:
  - `renderMarkdown(input: string, baseUrl?: string): string`
    - current behavior: `markdown.render(input)` then resolves relative links
    - required change: apply `renderGitLabReferencesHtml(input)` BEFORE `markdown.render()` so HTML spans pass through

- Imports:
  - Add: `import { renderGitLabReferencesHtml } from '../comments/renderGitLabReferences';`

**Dependencies**
- calls `renderGitLabReferencesHtml` from `../comments/renderGitLabReferences`
- relies on markdown-it `html: true` option (already configured)

**Edge Cases**
- Must not corrupt existing HTML in input (markdown-it's `html: true` passes it through)
- Must not transform content within fenced code blocks in markdown source

---

### `media/overview.css` (MODIFY)

**Role**
- Styles for the webview overview panel

**Change Type**
- modify (append)

**Exact Targets**

- Classes:
  - `.gl-mention` — add new class for styled `@username` references
  - `.gl-label` — add new class for styled `~label` references

**Dependencies**
- Used by HTML output from `renderGitLabReferencesHtml`

---

### `src/comments/renderGitLabReferences.test.ts` (NEW)

**Role**
- Unit tests for the transform functions

**Change Type**
- create

**Dependencies**
- imports from `./renderGitLabReferences`

---

## Pseudo-Implementation

```typescript
// src/comments/renderGitLabReferences.ts

const FENCED_CODE_RE = /(```[\s\S]*?```)/g;
const INLINE_CODE_RE = /(`[^`]+`)/g;

function transformNonCodeSegments(input: string, transformFn: (text: string) => string): string {
  // First split by fenced code blocks
  return input.split(FENCED_CODE_RE).map((segment, i) => {
    if (i % 2 === 1) return segment; // fenced code block — keep as-is
    // Within non-fenced segments, split by inline code
    return segment.split(INLINE_CODE_RE).map((inner, j) => {
      if (j % 2 === 1) return inner; // inline code — keep as-is
      return transformFn(inner);
    }).join('');
  }).join('');
}

const MENTION_RE = /(?<!\w)@([a-zA-Z0-9_][a-zA-Z0-9_.-]*)/g;
const LABEL_QUOTED_RE = /(?<!\w)~"([^"]+)"/g;
const LABEL_UNQUOTED_RE = /(?<!\w)~([a-zA-Z0-9_][a-zA-Z0-9_-]*)/g;

export function renderGitLabReferencesMarkdown(input: string): string {
  return transformNonCodeSegments(input, (text) => {
    return text
      .replace(LABEL_QUOTED_RE, '**`~$1`**')
      .replace(LABEL_UNQUOTED_RE, '**`~$1`**')
      .replace(MENTION_RE, '**`@$1`**');
  });
}

export function renderGitLabReferencesHtml(input: string): string {
  return transformNonCodeSegments(input, (text) => {
    return text
      .replace(LABEL_QUOTED_RE, '<span class="gl-label">~$1</span>')
      .replace(LABEL_UNQUOTED_RE, '<span class="gl-label">~$1</span>')
      .replace(LABEL_UNQUOTED_RE, '<span class="gl-label">~$1</span>') // already done above; remove duplicate
      .replace(MENTION_RE, '<span class="gl-mention">@$1</span>');
  });
}
```

```typescript
// src/comments/gitlabComment.ts — renderBody() change

import { renderGitLabReferencesMarkdown } from './renderGitLabReferences';

renderBody(): GitLabComment {
  const processed = renderGitLabReferencesMarkdown(
    renderSuggestions(this.gqlNote.body, this.gqlNote.url)
  );
  const body = new vscode.MarkdownString(processed);
  body.isTrusted = true;
  return this.copyWith({ body });
}
```

```typescript
// src/webview/overviewHtml.ts — renderMarkdown() change

import { renderGitLabReferencesHtml } from '../comments/renderGitLabReferences';

export function renderMarkdown(input: string, baseUrl?: string): string {
  const withRefs = renderGitLabReferencesHtml(input || '');
  let html = markdown.render(withRefs);
  if (baseUrl) {
    html = resolveRelativeLinks(html, baseUrl);
  }
  return html;
}
```

```css
/* media/overview.css — append */

.gl-mention {
  font-weight: 600;
  color: var(--vscode-textLink-foreground);
  background: var(--vscode-textCodeBlock-background);
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 0.92em;
}

.gl-label {
  font-weight: 600;
  color: var(--vscode-foreground);
  background: var(--vscode-textCodeBlock-background);
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--vscode-panel-border);
  font-size: 0.92em;
}
```

---

## Verification

### Automated

- Test file: `src/comments/renderGitLabReferences.test.ts`
- Add tests:
  - `renders @username as bold code in markdown` → input `"hello @alice"` → output `"hello **\`@alice\`**"`
  - `renders ~label as bold code in markdown` → input `"fix ~bug"` → output `"fix **\`~bug\`**"`
  - `renders ~"quoted label" as bold code in markdown` → input `"add ~\"in progress\""` → output `"add **\`~in progress\`**"`
  - `does not transform inside code blocks` → input `` "`@alice`" `` → output unchanged
  - `does not transform email addresses` → input `"user@example.com"` → output unchanged
  - `renders @username as HTML span` → input `"hello @alice"` → output `"hello <span class=\"gl-mention\">@alice</span>"`

### Manual

- Command:
    ```bash
    npx tsc --noEmit && npx jest
    ```
- Visual: Open a merge request with comments containing `@username` and `~label` references → verify they appear bold/styled in the diff review panel and webview.

### Regression

- Ensure:
  - Suggestion blocks still render correctly (test in `gitlabComment.test.ts`)
  - Code blocks in comments are not corrupted
  - Email addresses are not falsely matched

---

## Options Considered

- **Option A**: Transform in `renderBody()` for diff comments + post-process HTML for webview
  - Pros: Direct, targeted
  - Cons: Duplicated regex logic in two places

- **Option B**: Single shared module with two output modes (markdown / HTML)
  - Pros: DRY, testable, consistent behavior
  - Cons: Slightly more files

---

## Chosen Option

- Option B — shared module with two exported functions
  - Reason: DRY, easy to test, consistent behavior across both contexts

---

## Decisions

- Regex uses negative lookbehind `(?<!\w)` to avoid matching `user@example.com`
- Code-block awareness via split-by-delimiter approach (simpler than full parser)
- Quoted labels (`~"name"`) are replaced first to avoid the unquoted regex consuming the first word
- For MarkdownString (diff comments): bold + inline code (`**\`@user\`**`) gives visual distinction
- For HTML (webview): CSS-styled `<span>` gives GitLab-like pill appearance
- Ordering: suggestions → references → MarkdownString (ensures code in suggestions is not double-processed)

---

## Further Considerations

1. Could add click-to-open-on-GitLab links in a future iteration (using `vscode.Uri` command links in MarkdownString)
2. Could extend to `!MR`, `#issue`, `%milestone` references in a follow-up
