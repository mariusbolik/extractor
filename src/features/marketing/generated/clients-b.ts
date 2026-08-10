import type { IntegrationArticle } from './types';
import { CURRENT_YEAR as YEAR } from '../year';

const MCP_URL = 'https://webstractor.com/mcp';
const MCP_DOCS = 'https://webstractor.com/docs/mcp/';

const webstractorReferences = [
  { label: 'Webstractor MCP guide', url: MCP_DOCS },
  { label: 'Webstractor MCP Server Card', url: 'https://webstractor.com/.well-known/mcp/server-card.json' },
];

export const clientsBArticles: IntegrationArticle[] = [
  {
    slug: 'add-web-search-to-openhands-with-mcp',
    platform: 'OpenHands',
    headline: `How to Add Web Search to OpenHands with MCP in ${YEAR}`,
    eyebrow: `OpenHands MCP web search / ${YEAR}`,
    sourcePath: '/docs/mcp/',
    sourceLinkLabel: 'See every Webstractor MCP tool',
    exampleUrl: MCP_DOCS,
    apiExample: `openhands mcp add webstractor --transport http ${MCP_URL}`,
    quickAnswerTitle: 'Add one remote HTTP server, then verify it with /mcp.',
    quickAnswer: 'OpenHands can register remote HTTP MCP servers from its CLI. Add the Webstractor endpoint, start a new conversation, confirm that webstractor is active with /mcp, and ask the agent to use search_web for a source-finding task.',
    ctaPath: '/docs/mcp/',
    ctaLabel: 'Connect Webstractor to OpenHands',
    description: `Add live, source-linked web search to OpenHands with Webstractor's hosted MCP server. Exact CLI setup, test prompts, and fixes for ${YEAR}.`,
    introduction: 'OpenHands is most useful when it can validate a coding decision against current public documentation instead of relying only on model knowledge. Its native MCP command supports remote HTTP servers, so Webstractor needs no local server process. This guide focuses on discovery: finding a small ordered set of public pages before OpenHands chooses which source to read.',
    extracts: ['Ordered public web results with titles, URLs, and snippets', 'Up to 10 results per search request', 'Optional language, country, and hostname restrictions', 'Direct PDF-source discovery when the agent requests PDF results'],
    aiUseCases: ['Find current library documentation before changing code', 'Locate migration notes and release information', 'Discover primary sources for an implementation plan', 'Restrict research to a project or vendor domain'],
    boundaries: ['Search is for discovery; the agent should extract a selected URL when it needs the full page.', 'A newly added server is mounted when a new OpenHands conversation starts.', 'Only public sources are available; credentials and private URLs must not be sent.'],
    keywords: ['OpenHands web search', 'OpenHands MCP server', 'OpenHands MCP web search', 'Webstractor OpenHands', 'add web search to OpenHands'],
    articleKind: 'integration',
    integrationType: 'search',
    readTime: '8 min read',
    prerequisites: ['OpenHands CLI 1.0 or later', 'Network access to webstractor.com', 'A model in OpenHands that supports tool calling'],
    steps: [
      {
        title: 'Register Webstractor as a remote HTTP server',
        body: 'Run the command once in your terminal. OpenHands stores the entry in ~/.openhands/mcp.json and enables it by default. Webstractor does not require an authentication header for the public allowance.',
        code: { title: 'Terminal', language: 'bash', code: `openhands mcp add webstractor --transport http ${MCP_URL}` },
      },
      {
        title: 'Confirm the server before researching',
        body: 'Use the list command outside a session, then start OpenHands and enter /mcp. The interactive command is a status view: it should show webstractor among the active servers. If OpenHands was already running, restart the conversation so it mounts the new configuration.',
        code: { title: 'Check and start', language: 'bash', code: 'openhands mcp list\nopenhands' },
      },
      {
        title: 'Run a bounded search test',
        body: 'Name the server and tool in the first test so tool selection is unambiguous. Ask for URLs and brief evidence rather than an answer from memory.',
        code: { title: 'Validation prompt', language: 'bash', code: '# Paste into OpenHands\nUse the webstractor search_web tool to find the current Astro upgrade guide. Return the 5 best source URLs with one sentence explaining each result.' },
      },
    ],
    sections: [
      {
        eyebrow: 'Research workflow',
        heading: 'Search first, read second, implement last',
        paragraphs: ['Let search_web identify candidate sources, then tell OpenHands to call extract_public_url on the one or two pages that actually answer the question. This keeps the context smaller and makes the final code change easier to audit.', 'For repository-specific work, use the site filter instead of asking for a broad search. For example, restrict an Astro question to docs.astro.build or a package question to its official documentation hostname.'],
        bullets: ['Request 3–5 results for focused questions', 'Keep result URLs in the plan or final answer', 'Read the selected page before editing code'],
      },
      {
        eyebrow: 'Troubleshooting',
        heading: 'When OpenHands does not call the search tool',
        paragraphs: ['Check `openhands mcp get webstractor`, ensure the server is enabled, and begin a new conversation after configuration changes. In the prompt, say “use webstractor search_web” once; OpenHands documentation notes that configured tools become available automatically, but the model still decides when a tool is useful.', 'If the server is present but a request fails, test network access to the HTTPS hostname and inspect the CLI error. Do not add an Authorization header unless your account setup explicitly requires one.'],
      },
    ],
    faq: [
      { question: 'Does OpenHands need a local Webstractor process?', answer: 'No. OpenHands supports remote HTTP MCP servers, and the hosted Webstractor URL is sufficient.' },
      { question: 'Why does /mcp show a pending change?', answer: 'OpenHands mounts MCP configuration at conversation startup. Restart the conversation after adding or editing a server.' },
      { question: 'Can OpenHands search only one website?', answer: 'Yes. Ask it to pass the target hostname in the search_web site parameter.' },
    ],
    references: [
      { label: 'OpenHands MCP servers documentation', url: 'https://docs.openhands.dev/openhands/usage/cli/mcp-servers' },
      ...webstractorReferences,
    ],
  },
  {
    slug: 'fetch-web-pages-in-openhands-with-mcp',
    platform: 'OpenHands',
    headline: `How to Fetch Web Pages in OpenHands with Webstractor MCP in ${YEAR}`,
    eyebrow: `OpenHands URL extraction / ${YEAR}`,
    sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP extraction guide', exampleUrl: 'https://docs.astro.build/en/guides/upgrade-to/v6/',
    apiExample: `openhands mcp add webstractor --transport http ${MCP_URL}`,
    quickAnswerTitle: 'Give OpenHands a clean reader for known public URLs.',
    quickAnswer: 'Connect the hosted Webstractor endpoint through OpenHands HTTP transport, then ask OpenHands to call extract_public_url with a specific URL. Use Markdown for reading and JSON only when the task needs typed fields.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Add URL extraction',
    description: `Let OpenHands fetch and read public URLs as clean Markdown with Webstractor MCP. Includes exact setup, focused extraction, and debugging.`,
    introduction: 'A coding agent often has the exact documentation, issue, product, or article URL but still needs a compact representation it can reason over. Webstractor gives OpenHands a read-only URL tool that removes page-interface noise while preserving the source link. This is a different workflow from web search: use extraction when the URL is already known.',
    extracts: ['Readable Markdown from a known public URL', 'Optional focused extraction for a topic such as migration or pricing', 'Normalized JSON for typed application logic', 'Canonical URL and public metadata for attribution'],
    aiUseCases: ['Read a migration guide before updating dependencies', 'Summarize a linked issue or public article', 'Compare documentation statements with repository code', 'Extract one relevant section from a long reference page'],
    boundaries: ['The tool reads one public URL; it does not crawl an entire site.', 'Login walls, paywalls, and access controls are not bypassed.', 'Do not send URLs containing secrets, session tokens, or private hostnames.'],
    keywords: ['OpenHands fetch URL', 'OpenHands web browsing MCP', 'OpenHands webpage reader', 'OpenHands URL extraction', 'Webstractor MCP OpenHands'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '8 min read',
    prerequisites: ['OpenHands CLI 1.0 or later', 'A public HTTP or HTTPS page to read', 'Tool calling enabled for the selected model'],
    steps: [
      { title: 'Add the hosted reader', body: 'Register the endpoint with the HTTP transport. The command writes the persistent user-level MCP configuration.', code: { title: 'Terminal', language: 'bash', code: `openhands mcp add webstractor --transport http ${MCP_URL}` } },
      { title: 'Start a fresh conversation', body: 'Run OpenHands, enter /mcp, and confirm that webstractor is active. Configuration changes made during an existing conversation appear as pending until the next conversation.', code: { title: 'Status check', language: 'bash', code: 'openhands\n# In the conversation, enter:\n/mcp' } },
      { title: 'Validate extraction with a focused request', body: 'Provide the exact public URL, request Markdown, and name the topic. The focus hint helps a long generic page return the section that matters without turning the request into a site crawl.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into OpenHands\nUse webstractor extract_public_url to read https://docs.astro.build/en/guides/upgrade-to/v6/ as Markdown with focus "breaking changes". List only changes relevant to this repository and cite the URL.' } },
    ],
    sections: [
      { eyebrow: 'Tool choice', heading: 'Use extraction only after you have a URL', paragraphs: ['If a task starts with a named URL, call extract_public_url directly. If it starts with a question and no known source, search first and extract only a promising result. This distinction avoids unnecessary discovery requests.', 'Markdown is best for comprehension and summarization. JSON is useful when an OpenHands task needs stable fields such as semantic type, title, author, dates, or collection items.'], bullets: ['Known URL → extract_public_url', 'Unknown source → search_web, then extract', 'Human-readable evidence → Markdown'] },
      { eyebrow: 'Troubleshooting', heading: 'Separate connection errors from page errors', paragraphs: ['If /mcp does not list webstractor, inspect `openhands mcp get webstractor` and restart the conversation. If only one URL fails, test another ordinary public page: the original may require login, block automated access, or be unavailable.', 'A focused request can legitimately omit unrelated sections. Retry without focus when completeness matters, then narrow the result in the prompt.'] },
    ],
    faq: [
      { question: 'Can OpenHands read a URL without searching for it?', answer: 'Yes. Pass the exact public URL to extract_public_url; no search step is needed.' },
      { question: 'Should I request Markdown or JSON?', answer: 'Choose Markdown when the model needs to read the page. Choose JSON when downstream logic needs normalized fields.' },
      { question: 'Does this let OpenHands access private documentation?', answer: 'No. Webstractor accepts public URLs and does not take site credentials or bypass access controls.' },
    ],
    references: [{ label: 'OpenHands MCP servers documentation', url: 'https://docs.openhands.dev/openhands/usage/cli/mcp-servers' }, ...webstractorReferences],
  },
  {
    slug: 'add-web-search-to-qwen-code-with-mcp',
    platform: 'Qwen Code',
    headline: `How to Add Web Search to Qwen Code with MCP in ${YEAR}`,
    eyebrow: `Qwen Code MCP web search / ${YEAR}`,
    sourcePath: '/docs/mcp/', sourceLinkLabel: 'Explore Webstractor MCP tools', exampleUrl: MCP_DOCS,
    apiExample: `qwen mcp add --transport http webstractor ${MCP_URL}`,
    quickAnswerTitle: 'Use Qwen Code’s native HTTP MCP command.',
    quickAnswer: 'Add Webstractor with `qwen mcp add --transport http`, open Qwen Code, and use /mcp to confirm the connection. The search_web tool then gives the coding agent bounded, source-linked results.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Connect Qwen Code',
    description: `Configure live web search in Qwen Code through Webstractor MCP. Copy the exact command and test source-grounded coding research.`,
    introduction: 'Qwen Code can load MCP servers at user or project scope and recommends HTTP for hosted services. That makes it straightforward to add current public-web discovery without maintaining a subprocess. The best coding workflow is not “search everything”: ask a narrow question, retain the URLs, and read the best result before relying on it.',
    extracts: ['Relevant public result titles, URLs, and snippets', 'Country and BCP 47 language controls', 'Optional site-restricted discovery', 'A bounded list of up to 10 ordered results'],
    aiUseCases: ['Check current framework conventions', 'Find an official API reference from a vague question', 'Locate recent migration or compatibility notes', 'Discover PDF specifications and technical papers'],
    boundaries: ['Search results are candidates, not complete page content.', 'Project-level configuration should be committed only when the team intends to share it.', 'MCP access does not make private or authenticated sources available.'],
    keywords: ['Qwen Code web search', 'Qwen Code MCP', 'Qwen MCP server', 'add web search Qwen Code', 'Webstractor Qwen Code'],
    articleKind: 'integration', integrationType: 'search', readTime: '8 min read',
    prerequisites: ['A current Qwen Code installation', 'A configured Qwen Code model', 'HTTPS access to webstractor.com'],
    steps: [
      { title: 'Choose user or project scope', body: 'The default command writes to user scope in ~/.qwen/settings.json. Add `--scope project` when the integration belongs only to the current repository and should live in .qwen/settings.json.', code: { title: 'User-scope setup', language: 'bash', code: `qwen mcp add --scope user --transport http webstractor ${MCP_URL}` } },
      { title: 'Inspect the MCP connection', body: 'Start Qwen Code and open /mcp. If the CLI was already running when you added the server, restart it in the same project before testing.', code: { title: 'Launch and inspect', language: 'bash', code: 'qwen\n# Then enter:\n/mcp' } },
      { title: 'Test discovery with explicit evidence', body: 'The validation prompt asks for a small result set and makes URLs part of the answer, which reveals whether the MCP tool actually ran.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into Qwen Code\nUse webstractor search_web to find the current Qwen Code MCP configuration reference. Return 5 results with title, URL, and why each could answer the question.' } },
    ],
    sections: [
      { eyebrow: 'Configuration', heading: 'The equivalent settings.json entry', paragraphs: ['Qwen Code stores remote Streamable HTTP servers under `mcpServers` with `httpUrl`. The CLI command is less error-prone, but the JSON form is useful for reviewing project scope or setting a longer connection timeout.'], code: { title: '.qwen/settings.json', language: 'json', code: `{
  "mcpServers": {
    "webstractor": {
      "httpUrl": "${MCP_URL}",
      "timeout": 15000
    }
  }
}` } },
      { eyebrow: 'Troubleshooting', heading: 'Check scope, allowlists, and tool selection', paragraphs: ['If /mcp cannot see the server, verify whether you wrote user or project settings and restart Qwen Code. A global `mcp.allowed` list can also hide any server name that is not included.', 'If the connection is healthy but no search runs, mention `webstractor` and `search_web` explicitly. For repeatable behavior, phrase the task as source discovery and require returned URLs.'] },
    ],
    faq: [
      { question: 'Which Qwen Code MCP transport should I use?', answer: 'Use HTTP. Qwen Code recommends `http` for remote services and represents it as `httpUrl` in settings.json.' },
      { question: 'Can I share the MCP setup with a repository?', answer: 'Yes. Use project scope to write .qwen/settings.json, then review the file before committing it.' },
      { question: 'Can Qwen Code find only PDFs?', answer: 'Yes. Tell it to use search_web with the PDF file-type constraint when you need direct PDF sources.' },
    ],
    references: [{ label: 'Qwen Code MCP documentation', url: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/' }, ...webstractorReferences],
  },
  {
    slug: 'fetch-web-pages-in-qwen-code-with-mcp', platform: 'Qwen Code',
    headline: `How to Fetch Web Pages in Qwen Code with Webstractor MCP in ${YEAR}`,
    eyebrow: `Qwen Code URL extraction / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP guide', exampleUrl: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/',
    apiExample: `qwen mcp add --transport http webstractor ${MCP_URL}`,
    quickAnswerTitle: 'Connect once, then give Qwen Code the exact URL.',
    quickAnswer: 'After adding the remote HTTP server, ask Qwen Code to call extract_public_url on a known public page. Request Markdown for analysis, add a short focus topic for long pages, and require the canonical source URL in its answer.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Enable page fetching',
    description: `Use Qwen Code to fetch public web pages as clean Markdown through Webstractor MCP, with scoped config, focused reads, and fixes.`,
    introduction: 'Web search discovers pages; URL extraction reads one. Keeping those jobs separate matters in a coding agent because it prevents broad searches when a user has already supplied the authoritative documentation URL. Qwen Code’s remote HTTP MCP support gives the agent a hosted page reader with no local scraper to install.',
    extracts: ['Clean Markdown from ordinary public pages', 'Focused sections from long pages', 'Schema-v1 JSON for structured processing', 'Source title, URL, author, and dates when available'],
    aiUseCases: ['Read linked documentation before implementing a change', 'Summarize a public RFC or release post', 'Turn a reference page into implementation notes', 'Compare two known public pages with attribution'],
    boundaries: ['One tool call reads one public URL and does not crawl links.', 'Focus is a relevance hint, not a completeness guarantee.', 'Private network URLs and authenticated pages are outside the tool.'],
    keywords: ['Qwen Code fetch URL', 'Qwen Code browse web page', 'Qwen Code MCP fetch', 'Qwen Code URL reader', 'Webstractor page extraction'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '8 min read',
    prerequisites: ['Current Qwen Code CLI', 'A public URL to inspect', 'Tool-capable model configuration'],
    steps: [
      { title: 'Add the server at the right scope', body: 'Use user scope for access across repositories or project scope for a repository-specific setup. The hosted endpoint uses Streamable HTTP.', code: { title: 'Project-scope example', language: 'bash', code: `qwen mcp add --scope project --transport http webstractor ${MCP_URL}` } },
      { title: 'Verify tool discovery', body: 'Restart Qwen Code if it was open, enter /mcp, and inspect the webstractor server. Confirm that extract_public_url appears before giving the agent a larger task.', code: { title: 'Open MCP manager', language: 'bash', code: 'qwen\n# Then enter /mcp' } },
      { title: 'Run a known-URL test', body: 'Ask for Markdown and a narrow focus. Requiring quotes is less reliable than asking for a concise paraphrase with the URL, because the page may contain formatting or generated labels.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into Qwen Code\nUse webstractor extract_public_url to read https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/ in Markdown with focus "HTTP server configuration". Summarize the exact fields and cite the page URL.' } },
    ],
    sections: [
      { eyebrow: 'Output choice', heading: 'Markdown for reasoning, JSON for code paths', paragraphs: ['Markdown keeps headings, paragraphs, lists, and links in a form that fits Qwen Code’s context. Choose JSON if the next step is programmatic—such as extracting dates, semantic types, or feed items.', 'For multi-source tasks, fetch pages one at a time and label each source in the prompt. This makes disagreements and stale pages visible instead of blending them into one untraceable summary.'], bullets: ['Use focus for one topic', 'Omit focus for a complete readable page', 'Always retain the returned source URL'] },
      { eyebrow: 'Troubleshooting', heading: 'When a URL returns little or no text', paragraphs: ['First try an ordinary public documentation page to separate client configuration from source availability. The original page may be login-only, removed, image-only, or hostile to automated readers.', 'If a focused result is too narrow, retry the same URL without focus. If /mcp does not list the tool at all, inspect the active settings scope and any `mcp.allowed` or `mcp.excluded` rules.'] },
    ],
    faq: [
      { question: 'Does Qwen Code need to search before reading a URL?', answer: 'No. When you already know the URL, ask it to call extract_public_url directly.' },
      { question: 'Does the tool execute actions on the website?', answer: 'No. It reads public content and does not log in, submit forms, or automate site workflows.' },
      { question: 'Why use a focus topic?', answer: 'Focus helps a long generic page prioritize a named topic, reducing unrelated context sent to the model.' },
    ],
    references: [{ label: 'Qwen Code MCP documentation', url: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/' }, ...webstractorReferences],
  },
  {
    slug: 'add-web-search-to-kilo-code-with-mcp', platform: 'Kilo Code',
    headline: `How to Add Web Search to Kilo Code with MCP in ${YEAR}`,
    eyebrow: `Kilo Code MCP web search / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Explore Webstractor tools', exampleUrl: MCP_DOCS,
    apiExample: `{
  "mcp": {
    "webstractor": {
      "type": "remote",
      "url": "${MCP_URL}",
      "enabled": true,
      "timeout": 15000
    }
  }
}`,
    quickAnswerTitle: 'Add Webstractor as a Remote (HTTP) MCP server.',
    quickAnswer: 'In Kilo Code, open Settings → MCP, add a Remote (HTTP) server, and enter the hosted endpoint. Kilo tries Streamable HTTP first. Verify the server status, then approve search_web when the agent requests it.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Connect Kilo Code',
    description: `Add source-linked web search to Kilo Code with a remote MCP server. Includes current UI steps, kilo.jsonc, prompts, and troubleshooting.`,
    introduction: 'Kilo Code does not ship with MCP servers preinstalled, but its extension and CLI can connect to remote servers. Webstractor adds a focused discovery tool without a local process or a search-provider key. Kilo’s permission system also lets you keep the tool confirm-first or approve only the read-only search action.',
    extracts: ['Up to 10 relevant public pages', 'Titles, canonical URLs, and result snippets', 'Language, country, site, and PDF filters', 'Markdown or typed JSON result feeds'],
    aiUseCases: ['Research an unfamiliar error before patching', 'Find official docs for a dependency', 'Locate implementation examples on a specific domain', 'Discover public PDF specifications'],
    boundaries: ['Kilo asks for tool approval unless permissions say otherwise.', 'Search snippets should not be treated as the full source.', 'Public search does not include private repositories or authenticated documents.'],
    keywords: ['Kilo Code web search', 'Kilo Code MCP server', 'Kilo MCP web search', 'add MCP to Kilo Code', 'Webstractor Kilo Code'],
    articleKind: 'integration', integrationType: 'search', readTime: '9 min read',
    prerequisites: ['Current Kilo Code extension or CLI', 'A tool-calling model', 'Access to Settings → MCP or a Kilo config file'],
    steps: [
      { title: 'Add a Remote (HTTP) server', body: 'In the VS Code extension, open Settings → MCP, click Add Server, and choose Remote (HTTP). Name it webstractor, enter the endpoint, and leave headers empty. Kilo attempts Streamable HTTP before its legacy SSE fallback.' },
      { title: 'Use project or global JSON when preferred', body: 'Put project configuration in kilo.jsonc or .kilo/kilo.jsonc. Use ~/.config/kilo/kilo.jsonc only when every workspace should have the tool.', code: { title: '.kilo/kilo.jsonc', language: 'jsonc', code: `{
  "mcp": {
    "webstractor": {
      "type": "remote",
      "url": "${MCP_URL}",
      "enabled": true,
      "timeout": 15000
    }
  }
}` } },
      { title: 'Approve and verify one search', body: 'Ask for explicit tool use. When Kilo’s Permission Dock appears, approve once for testing. Use Approve Always only if you want this read-only tool to run without future confirmation.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into Kilo Code\nUse webstractor search_web to find the official Kilo Code MCP configuration docs. Return 5 source URLs, then identify the most authoritative result.' } },
    ],
    sections: [
      { eyebrow: 'Permissions', heading: 'Keep approval narrow', paragraphs: ['Kilo names MCP permission keys as `{server}_{tool}`. If you want automatic approval for only web search, allow the specific `webstractor_search_web` key instead of a wildcard that covers every Webstractor tool.', 'The default confirmation is useful while evaluating model behavior. It shows the arguments—query, result limit, and filters—before the request runs.'], code: { title: 'Optional permission rule', language: 'jsonc', code: `{
  "permission": {
    "webstractor_search_web": "allow"
  }
}` } },
      { eyebrow: 'Troubleshooting', heading: 'Read Kilo’s server status first', paragraphs: ['A failed server indicator usually points to the endpoint, timeout, or network. Confirm that the entry is enabled and uses type `remote`. If a valid server is connected but the tool never runs, check whether its permission is denied.', 'Project configuration takes precedence over global configuration. Remove or fix a stale project entry if it shadows the working global server.'] },
    ],
    faq: [
      { question: 'Does Kilo Code support Webstractor directly?', answer: 'Yes. Kilo supports remote HTTP MCP servers and tries Streamable HTTP first.' },
      { question: 'Do I need to auto-approve web search?', answer: 'No. The default confirm flow works; auto-approval is an optional convenience for a trusted read-only tool.' },
      { question: 'Where should I store the config?', answer: 'Use .kilo/kilo.jsonc for one repository or ~/.config/kilo/kilo.jsonc for all projects.' },
    ],
    references: [{ label: 'Kilo Code MCP setup', url: 'https://kilo.ai/docs/automate/mcp/using-in-kilo-code' }, ...webstractorReferences],
  },
  {
    slug: 'fetch-web-pages-in-kilo-code-with-mcp', platform: 'Kilo Code',
    headline: `How to Fetch Web Pages in Kilo Code with Webstractor MCP in ${YEAR}`,
    eyebrow: `Kilo Code URL extraction / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP guide', exampleUrl: 'https://kilo.ai/docs/automate/mcp/using-in-kilo-code',
    apiExample: `{
  "mcp": {
    "webstractor": {
      "type": "remote",
      "url": "${MCP_URL}",
      "enabled": true
    }
  }
}`,
    quickAnswerTitle: 'Attach one read-only MCP tool to Kilo’s agent.',
    quickAnswer: 'Add the hosted endpoint as a remote server, confirm extract_public_url is available, and give Kilo the exact page URL. Request Markdown plus a focused topic when it needs a specific part of long documentation.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Add URL extraction',
    description: `Fetch and read public URLs inside Kilo Code using Webstractor MCP. Set up remote HTTP, focused Markdown, and safe tool permissions.`,
    introduction: 'Kilo Code can edit a repository, but a linked web page is outside that workspace. A dedicated extraction tool gives it clean public-page context while keeping the operation read-only and visible in the Permission Dock. Use it for a URL already named in an issue, TODO, dependency note, or conversation.',
    extracts: ['Clean page Markdown', 'Optional topic-focused content', 'Normalized schema-v1 JSON entities', 'Canonical URLs and source metadata'],
    aiUseCases: ['Read an issue link before reproducing a bug', 'Extract a migration checklist from official docs', 'Summarize a public technical article beside code', 'Review current terms or product documentation'],
    boundaries: ['Extraction reads one URL and does not follow a site recursively.', 'Authenticated or restricted pages remain unavailable.', 'A source can change; keep the canonical URL beside conclusions.'],
    keywords: ['Kilo Code fetch webpage', 'Kilo Code URL reader', 'Kilo MCP fetch URL', 'Kilo web browsing MCP', 'Webstractor extraction MCP'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '8 min read',
    prerequisites: ['Kilo Code extension or CLI', 'A public page URL', 'Permission to add a project or global MCP server'],
    steps: [
      { title: 'Connect the hosted server', body: 'Open Settings → MCP → Add Server → Remote (HTTP). Use `webstractor` as the name and the hosted /mcp URL. No command, environment variable, or local package is required.', code: { title: 'Remote server values', language: 'json', code: `{
  "name": "webstractor",
  "type": "remote",
  "url": "${MCP_URL}"
}` } },
      { title: 'Confirm the extraction tool is enabled', body: 'Inspect the server in Settings → Agent Behaviour → MCP Servers. The connection must be active and extract_public_url must not be denied by a permission rule.' },
      { title: 'Test one precise read', body: 'Supply an exact HTTPS URL and request attribution. Approve the tool call after checking the URL and focus arguments in the Permission Dock.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into Kilo Code\nUse webstractor extract_public_url to read https://kilo.ai/docs/automate/mcp/using-in-kilo-code as Markdown with focus "remote HTTP configuration". Produce a five-step checklist and cite the source URL.' } },
    ],
    sections: [
      { eyebrow: 'Safe automation', heading: 'Auto-approve the reader, not every remote tool', paragraphs: ['If the page reader becomes part of a repeated workflow, Kilo can allow `webstractor_extract_public_url` while leaving other tools confirm-first. This retains control over the exact URL that leaves the editor.', 'Do not put secrets into a URL. Query strings can be logged by clients and services; the extraction tool is intended for ordinary public pages.'], code: { title: 'Optional targeted permission', language: 'jsonc', code: `{
  "permission": {
    "webstractor_extract_public_url": "allow"
  }
}` } },
      { eyebrow: 'Troubleshooting', heading: 'Test the connection and the URL separately', paragraphs: ['If every call fails, inspect the MCP server indicator and confirm the remote type and endpoint. If only one page fails, try a stable public documentation URL; the first source may be unavailable or restricted.', 'When the output is too short, remove the focus hint. When it is too broad, use a concise topic such as “configuration precedence” rather than a full question.'] },
    ],
    faq: [
      { question: 'Can Kilo Code fetch a link from an issue?', answer: 'Yes, if it is a publicly reachable HTTP or HTTPS URL. Ask Kilo to pass the exact link to extract_public_url.' },
      { question: 'Will it crawl every linked page?', answer: 'No. The tool extracts one supplied URL per call.' },
      { question: 'Can I require approval for every fetch?', answer: 'Yes. Leave the default permission at confirm and inspect each URL in Kilo’s Permission Dock.' },
    ],
    references: [{ label: 'Kilo Code MCP setup', url: 'https://kilo.ai/docs/automate/mcp/using-in-kilo-code' }, ...webstractorReferences],
  },
  {
    slug: 'add-web-search-to-zed-with-mcp', platform: 'Zed',
    headline: `How to Add Web Search to Zed with MCP in ${YEAR}`,
    eyebrow: `Zed Agent MCP web search / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Explore Webstractor MCP', exampleUrl: MCP_DOCS,
    apiExample: `{
  "context_servers": {
    "webstractor": {
      "url": "${MCP_URL}"
    }
  }
}`,
    quickAnswerTitle: 'Add a remote context server in Zed’s AI settings.',
    quickAnswer: 'Open Settings → AI → MCP Servers, choose Add Remote Server, and use the Webstractor endpoint. A green status dot confirms the connection. Mention webstractor in your first Agent Panel request to test search_web.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Connect Zed',
    description: `Add live web search to the Zed Agent Panel with Webstractor MCP. Exact settings JSON, status checks, permissions, and useful prompts.`,
    introduction: 'Zed’s Agent Panel supports remote MCP tools alongside its code-aware features. Webstractor is useful when a development question needs sources beyond the repository: current documentation, a standards page, or a public issue. The integration is a single URL in `context_servers`, with tool approval remaining under Zed’s agent permissions.',
    extracts: ['Ordered public source links and snippets', 'Site, locale, country, and PDF filters', 'Markdown or schema-v1 JSON result feeds', 'A maximum result count chosen per prompt'],
    aiUseCases: ['Research an API while editing its integration', 'Find official docs without leaving the Agent Panel', 'Locate standards or public specifications', 'Gather source links for a technical decision record'],
    boundaries: ['The model can choose not to call a tool unless the prompt is explicit.', 'Search results should be followed by extraction when full evidence is needed.', 'Only public web information is in scope.'],
    keywords: ['Zed web search MCP', 'Zed MCP server', 'Zed Agent web search', 'add web search to Zed', 'Webstractor Zed'],
    articleKind: 'integration', integrationType: 'search', readTime: '8 min read',
    prerequisites: ['A current Zed release', 'An AI provider configured in Zed', 'Access to Agent settings'],
    steps: [
      { title: 'Add a remote MCP server', body: 'Open Settings → AI → MCP Servers, click Add Server, and choose Add Remote Server. Enter webstractor as the name and the hosted endpoint as the URL. No Authorization header is required for public access.' },
      { title: 'Review the generated settings entry', body: 'Zed writes remote MCP servers under `context_servers`. You can inspect or edit it with the `zed: open settings file` action.', code: { title: 'Zed settings.json', language: 'json', code: `{
  "context_servers": {
    "webstractor": {
      "url": "${MCP_URL}"
    }
  }
}` } },
      { title: 'Wait for green, then test', body: 'The dot beside webstractor should turn green and its tooltip should say Server is active. Open the Agent Panel and make the desired tool and output explicit.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into the Zed Agent Panel\nUse the webstractor search_web tool to find the current Zed MCP documentation. Return 5 results with URLs, then explain which source is official.' } },
    ],
    sections: [
      { eyebrow: 'Agent behavior', heading: 'Make source use auditable', paragraphs: ['Zed notes that tool calling varies by model. Mentioning the server name helps the agent select its MCP tools. For stricter behavior, create an Agent profile that enables Webstractor tools and disables conflicting built-in discovery tools.', 'Keep the returned links in the conversation. When a result looks promising, ask the agent to extract that URL before making a code recommendation.'], bullets: ['Name webstractor in the first prompt', 'Require URLs in research output', 'Use a dedicated profile for repeatable tool selection'] },
      { eyebrow: 'Troubleshooting', heading: 'Use the status dot and tool permissions', paragraphs: ['A non-green indicator exposes a tooltip with the connection state. Recheck the URL and remove accidental headers. If the server is active but calls do not happen, inspect `agent.tool_permissions.default`; `deny` blocks MCP tools.', 'In Zed v0.224.0 and later, the default can be confirm, allow, or deny. Keep confirm while validating the integration so each search is visible before it runs.'] },
    ],
    faq: [
      { question: 'Does Zed connect to remote MCP servers directly?', answer: 'Yes. Add Remote Server accepts a URL and writes it under context_servers.' },
      { question: 'Why does Zed ask me to approve the search?', answer: 'The default agent tool permission is confirm. You can change it globally or configure a granular `mcp:webstractor:search_web` rule.' },
      { question: 'Why is the server active but unused?', answer: 'Tool choice depends on the model. Mention the webstractor server and search_web tool explicitly or create a focused Agent profile.' },
    ],
    references: [{ label: 'Zed MCP documentation', url: 'https://zed.dev/docs/ai/mcp' }, ...webstractorReferences],
  },
  {
    slug: 'fetch-web-pages-in-zed-with-mcp', platform: 'Zed',
    headline: `How to Fetch Web Pages in Zed with Webstractor MCP in ${YEAR}`,
    eyebrow: `Zed Agent URL extraction / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP extraction guide', exampleUrl: 'https://zed.dev/docs/ai/mcp',
    apiExample: `{
  "context_servers": {
    "webstractor": { "url": "${MCP_URL}" }
  }
}`,
    quickAnswerTitle: 'Turn a pasted public link into Agent Panel context.',
    quickAnswer: 'Configure Webstractor as a remote context server, confirm its green status indicator, and ask Zed to use extract_public_url on the exact link. Markdown suits code reasoning; JSON suits structured transformations.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Add page extraction',
    description: `Fetch public URLs inside Zed's Agent Panel with Webstractor MCP. Learn focused extraction, tool permissions, validation, and fixes.`,
    introduction: 'A link in a comment or issue does not automatically become useful model context. Zed can call a remote MCP reader that converts the public page into readable content and keeps the source URL attached. This works especially well when you ask the Agent Panel to compare external documentation with the current buffer or repository.',
    extracts: ['Readable Markdown for the Agent Panel', 'Optional focus on a named section', 'Structured JSON when fields matter', 'Canonical URL and public metadata'],
    aiUseCases: ['Check a linked migration guide against current code', 'Read a standards page while implementing a parser', 'Summarize a public issue beside the affected file', 'Compare two vendors’ public API documentation'],
    boundaries: ['The server cannot read workspace files; Zed supplies those separately.', 'Public URL extraction does not authenticate to websites.', 'One extraction request covers one URL, not a full crawl.'],
    keywords: ['Zed fetch web page', 'Zed URL reader MCP', 'Zed Agent browsing', 'Zed extract public URL', 'Webstractor MCP Zed'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '8 min read',
    prerequisites: ['Current Zed with Agent Panel access', 'Configured AI provider', 'A public page to read'],
    steps: [
      { title: 'Connect the remote reader', body: 'From Settings → AI → MCP Servers, choose Add Remote Server. Use the name webstractor and the /mcp endpoint. Zed also lets you make the same edit directly in settings.json.', code: { title: 'Zed settings.json', language: 'json', code: `{
  "context_servers": {
    "webstractor": {
      "url": "${MCP_URL}"
    }
  }
}` } },
      { title: 'Check server and permission state', body: 'Wait for the green Server is active indicator. Keep the default confirm permission while testing, or add a granular rule for `mcp:webstractor:extract_public_url` if your workflow needs automatic reads.' },
      { title: 'Read a source next to the code', body: 'Open the relevant project and ask for a focused read followed by a comparison. The URL in the answer is the audit trail.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into the Zed Agent Panel\nUse webstractor extract_public_url to read https://zed.dev/docs/ai/mcp with focus "tool permissions". Compare the documented behavior with this project’s settings and cite the page.' } },
    ],
    sections: [
      { eyebrow: 'Context design', heading: 'Combine the page with the current buffer deliberately', paragraphs: ['Ask Zed to distinguish facts read from the URL from conclusions drawn from repository code. This reduces the chance that a source statement and a model inference are presented as the same thing.', 'For large pages, a short focus topic reduces unrelated content. Remove focus when the task is an overall summary or when a missing subsection may change the conclusion.'], bullets: ['Name the exact page', 'Identify the repository files to compare', 'Request the source URL in the conclusion'] },
      { eyebrow: 'Troubleshooting', heading: 'A green server does not guarantee every page is readable', paragraphs: ['The green dot confirms MCP connectivity. A per-page failure can still mean the source is private, unavailable, or contains no readable public text. Test a stable documentation page to isolate the problem.', 'If Zed chooses another tool, mention `webstractor extract_public_url` explicitly or configure an Agent profile in which the Webstractor reader is the only external fetch tool.'] },
    ],
    faq: [
      { question: 'Can Zed compare fetched content with my repository?', answer: 'Yes. Zed supplies workspace context and Webstractor supplies the public page; ask the agent to label which conclusions come from each.' },
      { question: 'Can I auto-approve only URL extraction?', answer: 'Yes. Zed supports granular MCP permission keys such as `mcp:webstractor:extract_public_url`.' },
      { question: 'Does Webstractor read localhost documentation?', answer: 'No. It accepts public HTTP or HTTPS URLs, not private network or local addresses.' },
    ],
    references: [{ label: 'Zed MCP documentation', url: 'https://zed.dev/docs/ai/mcp' }, ...webstractorReferences],
  },
  {
    slug: 'add-web-search-to-lobechat-with-mcp', platform: 'LobeChat',
    headline: `How to Add Web Search to LobeChat with MCP in ${YEAR}`,
    eyebrow: `LobeChat Desktop web search / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Explore Webstractor MCP', exampleUrl: MCP_DOCS,
    apiExample: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}`,
    quickAnswerTitle: 'Import Webstractor into LobeChat Desktop as a custom MCP plugin.',
    quickAnswer: 'LobeChat Desktop documents custom MCP import under the default assistant’s plugin settings. Import the JSON configuration, enable the plugin for the assistant, and ask it to use search_web. The local mcp-remote bridge connects LobeChat’s stdio plugin slot to the hosted endpoint.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Connect LobeChat Desktop',
    description: `Add live web search to LobeChat Desktop with Webstractor MCP. Follow the custom-plugin import, validation prompts, and practical fixes.`,
    introduction: 'LobeChat’s assistant experience becomes more useful for research when it can return source URLs instead of answering only from model knowledge. Its documented Desktop workflow imports MCP server JSON through Custom Plugins. The configuration below uses a small local bridge to the hosted Webstractor server, so it requires Node.js but no locally hosted search service.',
    extracts: ['Ordered public web links and snippets', 'Result limits and optional site restriction', 'Locale-aware discovery', 'PDF-only source searches when requested'],
    aiUseCases: ['Build a source-linked research assistant', 'Find official product or developer documentation', 'Collect candidate sources before drafting', 'Search a specific public hostname from chat'],
    boundaries: ['This guide targets LobeChat Desktop’s documented custom-plugin flow.', 'The npx bridge runs locally and therefore requires Node.js.', 'Search accesses public sources only and does not reuse browser logins.'],
    keywords: ['LobeChat web search', 'LobeChat MCP server', 'LobeChat MCP web search', 'LobeChat custom plugin', 'Webstractor LobeChat'],
    articleKind: 'integration', integrationType: 'search', readTime: '9 min read',
    prerequisites: ['LobeChat Desktop', 'Node.js with npx available', 'A tool-capable model selected for the assistant'],
    steps: [
      { title: 'Open custom plugin import', body: 'In LobeChat Desktop, go to Settings → Default Assistant → Plugin Settings → Custom Plugins, then choose Quick Import JSON Configuration. This is the installation path documented in the LobeHub MCP catalog.' },
      { title: 'Import the hosted-server bridge', body: 'Paste the configuration and install it. `mcp-remote` adapts the hosted HTTP endpoint to the local stdio process expected by this import format.', code: { title: 'MCP import JSON', language: 'json', code: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}` } },
      { title: 'Enable the plugin and prove search ran', body: 'Enable webstractor for the assistant, start a new conversation, and request URLs. A source list makes a tool-backed answer distinguishable from an ungrounded response.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into LobeChat\nUse webstractor search_web to find the official LobeChat MCP plugin documentation. Return five URLs and identify which one documents installation.' } },
    ],
    sections: [
      { eyebrow: 'Assistant setup', heading: 'Keep discovery separate from page reading', paragraphs: ['Configure the assistant to use search_web when the user has a question but no URL. Once it finds a relevant page, have it call extract_public_url for full content. This two-step policy keeps search snippets from being mistaken for complete evidence.', 'Require citations in the response and choose a small limit. Broad searches create more context but rarely produce a better chat answer.'], bullets: ['No URL → search_web', 'Known URL → extract_public_url', 'Need full evidence → extract the chosen result'] },
      { eyebrow: 'Troubleshooting', heading: 'Check Desktop, Node.js, and plugin state', paragraphs: ['The custom import instructions apply to the Desktop app. If the process fails to start, run `npx -y mcp-remote https://webstractor.com/mcp` in a terminal to confirm Node.js and network access.', 'If the plugin is installed but unused, enable it for the active assistant and mention the webstractor tool by name in the validation prompt.'] },
    ],
    faq: [
      { question: 'Why does this setup use npx?', answer: 'LobeChat Desktop’s documented custom MCP import uses local process configuration. mcp-remote bridges that process to Webstractor’s hosted HTTP endpoint.' },
      { question: 'Does the bridge host a search server on my Mac?', answer: 'No. It is a transport adapter; retrieval still happens through the hosted Webstractor MCP service.' },
      { question: 'Can LobeChat search one domain?', answer: 'Yes. Ask it to pass that hostname in the search_web site parameter.' },
    ],
    references: [{ label: 'LobeHub MCP catalog and Desktop import instructions', url: 'https://lobehub.com/mcp/lobehub-mcp-hello-world' }, { label: 'LobeHub project repository', url: 'https://github.com/lobehub/lobehub' }, ...webstractorReferences],
  },
  {
    slug: 'fetch-web-pages-in-lobechat-with-mcp', platform: 'LobeChat',
    headline: `How to Fetch Web Pages in LobeChat with Webstractor MCP in ${YEAR}`,
    eyebrow: `LobeChat Desktop URL extraction / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP extraction guide', exampleUrl: 'https://lobehub.com/docs',
    apiExample: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}`,
    quickAnswerTitle: 'Give a LobeChat assistant a public-page reader.',
    quickAnswer: 'Import the Webstractor bridge as a custom MCP plugin in LobeChat Desktop, enable it for the active assistant, and pass an exact public URL to extract_public_url. Ask for Markdown and a source-linked summary.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Add a page reader',
    description: `Fetch public pages in LobeChat Desktop using Webstractor MCP. Includes plugin import, clean Markdown prompts, and troubleshooting.`,
    introduction: 'Pasting a link into chat does not guarantee the model reads its current content. Webstractor provides an explicit read-only extraction tool, while LobeChat Desktop provides the assistant and model interface. The result is best for known public pages: documentation, articles, product pages, social posts, and other supported URLs.',
    extracts: ['Readable Markdown without surrounding page controls', 'Optional focused extraction', 'Normalized JSON entities for structured tasks', 'Source-linked metadata for attribution'],
    aiUseCases: ['Summarize a linked report', 'Read current documentation before answering', 'Compare two public product or article pages', 'Turn a long page into a focused brief'],
    boundaries: ['Only the supplied public URL is read.', 'The plugin does not access private sessions or browser cookies.', 'This custom-plugin process applies to LobeChat Desktop.'],
    keywords: ['LobeChat fetch URL', 'LobeChat webpage reader', 'LobeChat MCP fetch', 'LobeChat browse public page', 'Webstractor LobeChat MCP'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '9 min read',
    prerequisites: ['LobeChat Desktop', 'Node.js and npx', 'A public URL and a tool-capable model'],
    steps: [
      { title: 'Open LobeChat’s JSON importer', body: 'Navigate to Settings → Default Assistant → Plugin Settings → Custom Plugins → Quick Import JSON Configuration.' },
      { title: 'Install the Webstractor bridge', body: 'Import this entry and enable it for the default assistant. The `-y` option lets npx install the adapter without a confirmation prompt.', code: { title: 'Custom plugin JSON', language: 'json', code: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}` } },
      { title: 'Test a known public page', body: 'State that the assistant must use the extraction tool. Ask it to preserve the page URL and distinguish source facts from its summary.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into LobeChat\nUse webstractor extract_public_url to read https://lobehub.com/docs as Markdown with focus "self-hosting". Summarize the relevant options and include the source URL.' } },
    ],
    sections: [
      { eyebrow: 'Prompt design', heading: 'Tell the assistant what to read and why', paragraphs: ['Include the exact URL, preferred output, and a concise focus topic. “Read this page” is workable, but “extract the installation section as Markdown and make a checklist” produces a result that is easier to verify.', 'For comparisons, perform one extraction per URL and ask LobeChat to keep separate source headings. This avoids mixing facts from pages that may have different publication dates.'], bullets: ['Pass the canonical page URL', 'Use Markdown for a model-readable result', 'Request attribution in the final answer'] },
      { eyebrow: 'Troubleshooting', heading: 'Diagnose the adapter before the page', paragraphs: ['If no Webstractor tools appear, reload the plugin configuration and confirm that Node.js can run npx. If the tools appear but one URL fails, try a stable public page to determine whether the source itself is restricted.', 'Image-only PDFs do not contain extractable text without OCR. For normal PDFs, use a public PDF URL; uploaded local files belong to the API upload workflow rather than this URL-only MCP tool.'] },
    ],
    faq: [
      { question: 'Will LobeChat automatically open every pasted URL?', answer: 'Not reliably. Ask it explicitly to use webstractor extract_public_url for the link.' },
      { question: 'Can the tool read pages behind a login?', answer: 'No. It does not receive browser sessions, cookies, or credentials.' },
      { question: 'Can it extract only one topic?', answer: 'Yes. Pass a short focus such as pricing, installation, or limitations.' },
    ],
    references: [{ label: 'LobeHub MCP catalog and Desktop import instructions', url: 'https://lobehub.com/mcp/lobehub-mcp-hello-world' }, { label: 'LobeHub project repository', url: 'https://github.com/lobehub/lobehub' }, ...webstractorReferences],
  },
  {
    slug: 'add-web-search-to-boltai-with-mcp', platform: 'BoltAI',
    headline: `How to Add Web Search to BoltAI with MCP in ${YEAR}`,
    eyebrow: `BoltAI MCP web search / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Explore Webstractor MCP', exampleUrl: MCP_DOCS,
    apiExample: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}`,
    quickAnswerTitle: 'Use a current custom connector or the documented mcp.json bridge.',
    quickAnswer: 'Current BoltAI releases support custom remote MCP connectors. Add the Webstractor endpoint in Settings → Connectors, enable its tools for the agent, and test search_web. If your BoltAI build exposes only the Plugins JSON editor, use the documented mcp-remote configuration.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Connect BoltAI',
    description: `Add source-linked web search to BoltAI with a remote Webstractor MCP connector, including a compatibility fallback and test prompts.`,
    introduction: 'BoltAI can attach MCP tools to individual agents, which is ideal for a research profile that needs current sources without enabling web access everywhere. BoltAI 2.x supports remote connectors and per-tool selection; older plugin documentation uses a local stdio configuration. This guide covers the modern route and a compatible fallback.',
    extracts: ['Ordered web results with source links', 'A configurable result limit up to 10', 'Site, language, country, and PDF filters', 'Readable Markdown or typed JSON feeds'],
    aiUseCases: ['Create a research-only BoltAI agent', 'Find current product documentation', 'Collect sources before drafting in another app', 'Search public PDFs and standards'],
    boundaries: ['Enable only the tools the agent needs.', 'Search output is discovery metadata until the agent reads a result.', 'MCP configuration can contain sensitive values; BoltAI does not sync local mcp.json automatically.'],
    keywords: ['BoltAI web search', 'BoltAI MCP server', 'BoltAI custom connector', 'add web search BoltAI', 'Webstractor BoltAI'],
    articleKind: 'integration', integrationType: 'search', readTime: '9 min read',
    prerequisites: ['Current BoltAI for macOS', 'A tool-capable provider or local model', 'Node.js only if using the legacy plugin bridge'],
    steps: [
      { title: 'Prefer a custom remote connector', body: 'Open Settings → Connectors, add a custom MCP server, name it webstractor, and use the hosted endpoint. BoltAI 2.2 introduced custom remote connectors; no authentication is needed for Webstractor’s public allowance.' },
      { title: 'Use mcp.json on plugin-only versions', body: 'If your version has Settings → Plugins rather than custom connectors, click the plus button, edit the MCP configuration, save, and reload. BoltAI stores this file at ~/.boltai/mcp.json.', code: { title: '~/.boltai/mcp.json', language: 'json', code: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}` } },
      { title: 'Enable search for one agent', body: 'In the agent’s plugin or tool dropdown, enable webstractor and select search_web. BoltAI 2.x supports individual tool selection, so the research agent does not need every server tool.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into BoltAI\nUse webstractor search_web to find the current BoltAI MCP server documentation. Give me 5 URLs with one-line relevance notes.' } },
    ],
    sections: [
      { eyebrow: 'Agent design', heading: 'Create a focused research profile', paragraphs: ['Attach search_web and extract_public_url to a dedicated research agent, then require source links in its instructions. Other BoltAI agents can remain tool-free or use different connectors.', 'This separation reduces accidental tool calls and makes it clear when an answer is based on current public sources rather than model memory.'], bullets: ['Enable search_web for discovery', 'Enable extract_public_url for full-page reading', 'Keep finance or media tools off unless the agent needs them'] },
      { eyebrow: 'Troubleshooting', heading: 'Use the path that matches your BoltAI version', paragraphs: ['Recent BoltAI versions put remote MCP servers under Connectors. The older MCP guide uses Settings → Plugins and a local mcp.json. Update BoltAI if a direct custom connector is unavailable and you do not want the Node.js bridge.', 'If the server appears but no call runs, confirm that the specific search_web tool is enabled for the active agent—not merely installed globally.'] },
    ],
    faq: [
      { question: 'Does BoltAI support remote MCP servers?', answer: 'Yes. BoltAI 2.x supports remote connectors, including custom MCP servers; older builds can use mcp-remote through mcp.json.' },
      { question: 'Can I enable only web search?', answer: 'Yes. Current BoltAI versions allow selecting individual tools from a server for an agent.' },
      { question: 'Why is the plugin installed but unavailable in chat?', answer: 'Enable the server or its search_web tool in the active agent’s plugin dropdown.' },
    ],
    references: [{ label: 'BoltAI MCP server documentation', url: 'https://boltai.com/docs/plugins/mcp-servers' }, { label: 'BoltAI 2.2 remote connectors release', url: 'https://feedback.boltai.com/en/changelog/boltai-220' }, ...webstractorReferences],
  },
  {
    slug: 'fetch-web-pages-in-boltai-with-mcp', platform: 'BoltAI',
    headline: `How to Fetch Web Pages in BoltAI with Webstractor MCP in ${YEAR}`,
    eyebrow: `BoltAI URL extraction / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP extraction guide', exampleUrl: 'https://boltai.com/docs/plugins/mcp-servers',
    apiExample: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}`,
    quickAnswerTitle: 'Add the connector, then enable only the page reader.',
    quickAnswer: 'Connect the hosted MCP endpoint in BoltAI’s Connectors settings and enable extract_public_url for your chosen agent. Pass the exact public page, request Markdown, and ask BoltAI to keep the source URL beside its summary.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Add URL extraction',
    description: `Fetch and summarize public web pages in BoltAI with Webstractor MCP. Includes current connector setup, a legacy fallback, and safe prompts.`,
    introduction: 'BoltAI is often used with selected text from other Mac apps, but a current public URL needs an explicit retrieval step. A Webstractor connector lets a dedicated agent read the page cleanly, without inheriting browser cookies or enabling interactive browser automation. Per-tool selection in BoltAI 2.x keeps the integration limited to the page reader.',
    extracts: ['Readable Markdown from a known page', 'Focused content for a named topic', 'Semantic JSON for structured workflows', 'Canonical URL and available public metadata'],
    aiUseCases: ['Summarize a linked document before writing', 'Read current product documentation', 'Compare public pages from two vendors', 'Turn a long article into source-linked notes'],
    boundaries: ['The connector reads public pages, not content behind a login.', 'One call extracts one URL and does not crawl a site.', 'Local MCP configuration is device-specific and may not sync.'],
    keywords: ['BoltAI fetch webpage', 'BoltAI URL reader', 'BoltAI MCP fetch', 'BoltAI browse website', 'Webstractor BoltAI MCP'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '9 min read',
    prerequisites: ['BoltAI 2.x recommended', 'A tool-capable model', 'Node.js only for the mcp.json fallback'],
    steps: [
      { title: 'Add Webstractor as a remote connector', body: 'Open Settings → Connectors and add the hosted /mcp endpoint as a custom server. Name it webstractor. If your BoltAI version only provides Plugins, use the compatibility configuration below.' },
      { title: 'Configure the plugin fallback if necessary', body: 'Open Settings → Plugins, click plus, paste the entry, save, then Reload Config. This starts a local transport bridge whenever BoltAI activates the server.', code: { title: '~/.boltai/mcp.json', language: 'json', code: `{
  "mcpServers": {
    "webstractor": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}"]
    }
  }
}` } },
      { title: 'Enable the reader and test a public URL', body: 'Select only extract_public_url in the agent’s tools when that is all the profile needs. The test asks for focused Markdown and an attributable result.', code: { title: 'Validation prompt', language: 'bash', code: '# Paste into BoltAI\nUse webstractor extract_public_url to read https://boltai.com/docs/plugins/mcp-servers as Markdown with focus "remote MCP servers". Summarize the current and legacy setup paths and cite the URL.' } },
    ],
    sections: [
      { eyebrow: 'Workflow design', heading: 'Use selected text and fetched pages for different jobs', paragraphs: ['BoltAI’s system-wide selection tools are ideal when the relevant text is already visible in another app. Use Webstractor when the assistant needs to read the current public URL itself, especially when a full heading structure or canonical source matters.', 'For a reusable writing agent, instruct it to separate extracted facts from suggestions and always include the URL in final notes.'], bullets: ['Visible selected text → BoltAI selection workflow', 'Known public link → extract_public_url', 'Unknown source → search_web, then extract'] },
      { eyebrow: 'Troubleshooting', heading: 'Confirm the tool is enabled for this agent', paragraphs: ['BoltAI can install a server without exposing every tool to every agent. Check the active agent’s plugin dropdown and select extract_public_url.', 'For the legacy bridge, run the npx command in Terminal if it fails silently. If only one source fails, test a stable public page before changing MCP configuration.'] },
    ],
    faq: [
      { question: 'Can BoltAI read a public URL without browser access?', answer: 'Yes. extract_public_url retrieves the public page through the hosted MCP server; it does not use your browser session.' },
      { question: 'Which output should I choose?', answer: 'Use Markdown for summaries and reasoning. Use JSON for a workflow that consumes normalized fields.' },
      { question: 'Will the connector sync to another device?', answer: 'Remote connectors may sync through BoltAI Cloud, but local mcp.json configuration is documented as device-local.' },
    ],
    references: [{ label: 'BoltAI MCP server documentation', url: 'https://boltai.com/docs/plugins/mcp-servers' }, { label: 'BoltAI 2.2 remote connectors release', url: 'https://feedback.boltai.com/en/changelog/boltai-220' }, ...webstractorReferences],
  },
  {
    slug: 'build-a-web-search-agent-in-n8n-with-mcp', platform: 'n8n',
    headline: `How to Build a Web Search Agent in n8n with MCP in ${YEAR}`,
    eyebrow: `n8n MCP Client web search / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Explore Webstractor MCP tools', exampleUrl: MCP_DOCS,
    apiExample: `MCP Client Tool
Server Transport: HTTP Streamable
Endpoint: ${MCP_URL}
Authentication: None
Tools to Include: Selected → search_web`,
    quickAnswerTitle: 'Attach an MCP Client Tool to an n8n AI Agent.',
    quickAnswer: 'In n8n, connect an MCP Client Tool sub-node to the AI Agent’s Tool port. Choose HTTP Streamable, enter the hosted Webstractor endpoint, select no authentication, and expose only search_web. Then connect a Chat Model and trigger to test the workflow.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Connect an n8n agent',
    description: `Build an n8n AI agent with source-linked web search using the MCP Client Tool and Webstractor. Includes node settings and tests.`,
    introduction: 'n8n’s MCP Client Tool lets an AI Agent call tools from an external server without wrapping them in separate HTTP Request nodes. A narrow search workflow needs three functional parts: a trigger, a chat model, and an AI Agent whose Tool port is connected to the MCP Client Tool. Selecting only search_web keeps the agent’s tool list small and its behavior easier to predict.',
    extracts: ['Ordered public search results', 'Titles, URLs, and concise snippets', 'Search limits and locale controls', 'Optional site and PDF constraints'],
    aiUseCases: ['Research before drafting a support response', 'Find sources before a content workflow', 'Discover public documentation from a ticket', 'Collect candidate links for a human review step'],
    boundaries: ['The MCP Client Tool is an AI sub-node, not a standalone workflow trigger.', 'Search tool calls consume the normal workflow execution context.', 'Search results should be read before an agent treats snippets as evidence.'],
    keywords: ['n8n web search agent', 'n8n MCP Client Tool', 'n8n MCP web search', 'Webstractor n8n', 'AI agent web search workflow'],
    articleKind: 'integration', integrationType: 'search', readTime: '10 min read',
    prerequisites: ['A current n8n release with MCP Client Tool HTTP Streamable transport', 'An AI Agent and supported Chat Model', 'A manual, chat, webhook, or schedule trigger'],
    steps: [
      { title: 'Create the agent workflow', body: 'Add a trigger, an AI Agent node, and your Chat Model. Connect the model to the Agent’s Chat Model input. Use Chat Trigger for interactive testing or a production trigger that supplies a query field.' },
      { title: 'Attach and constrain the MCP Client Tool', body: 'Add MCP Client Tool as a sub-node on the Agent’s Tool connector. Select HTTP Streamable, set the endpoint, choose Authentication: None, set Tools to Include to Selected, and choose search_web.', code: { title: 'Node parameter checklist', language: 'yaml', code: `serverTransport: HTTP Streamable
endpoint: ${MCP_URL}
authentication: None
toolsToInclude: Selected
selectedTools:
  - search_web` } },
      { title: 'Test with inspectable output', body: 'Pin a representative query during development. In the agent system message, require search_web for current questions and require URLs in the response.', code: { title: 'Test message', language: 'bash', code: '# Send through Chat Trigger\nFind the current n8n MCP Client Tool documentation. Use webstractor search_web and return five sources with URLs.' } },
    ],
    sections: [
      { eyebrow: 'Workflow logic', heading: 'Map user input to a bounded research task', paragraphs: ['The model chooses the tool arguments, so define behavior in the Agent system message: use three to five results for narrow questions, pass a site when the request names a domain, and never invent a source URL.', 'Add a human review or downstream extraction step when the workflow publishes content. Search snippets are useful for selection, but the full source should support material claims.'], code: { title: 'Agent system instruction', language: 'yaml', code: `Use the webstractor search_web tool for questions that require current public sources.
Return source URLs with every researched answer.
Prefer 5 results and restrict by site when the user names a domain.
Do not treat a result snippet as full-page evidence.` } },
      { eyebrow: 'Troubleshooting', heading: 'Check transport before credentials', paragraphs: ['Use HTTP Streamable for the hosted /mcp endpoint. Webstractor public access does not need a credential, so select None rather than creating a placeholder header.', 'If the tool connects but is absent from the agent, verify the sub-node is connected to the Tool port and that search_web is included by the filter. For expressions in sub-nodes, remember n8n resolves them against the first input item.'] },
    ],
    faq: [
      { question: 'Is MCP Client Tool the same as MCP Server Trigger?', answer: 'No. MCP Client Tool lets an n8n agent call an external server. MCP Server Trigger exposes n8n tools to external MCP clients.' },
      { question: 'Which transport should I select?', answer: 'Choose HTTP Streamable for https://webstractor.com/mcp.' },
      { question: 'Should I expose every Webstractor tool?', answer: 'Not for a search-only agent. Select search_web to minimize tool ambiguity, then add extraction separately when needed.' },
    ],
    references: [{ label: 'n8n MCP Client Tool documentation', url: 'https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/' }, ...webstractorReferences],
  },
  {
    slug: 'fetch-web-pages-in-n8n-with-mcp', platform: 'n8n',
    headline: `How to Fetch Web Pages in n8n with Webstractor MCP in ${YEAR}`,
    eyebrow: `n8n MCP URL extraction / ${YEAR}`, sourcePath: '/docs/mcp/', sourceLinkLabel: 'Read the MCP extraction guide', exampleUrl: 'https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/',
    apiExample: `MCP Client Tool
Server Transport: HTTP Streamable
Endpoint: ${MCP_URL}
Authentication: None
Tools to Include: Selected → extract_public_url`,
    quickAnswerTitle: 'Let the AI Agent read one public URL through its Tool port.',
    quickAnswer: 'Connect MCP Client Tool to an n8n AI Agent, use HTTP Streamable with the Webstractor endpoint, and expose only extract_public_url. Map a validated public URL into the prompt, request Markdown, and store the returned source URL with downstream output.',
    ctaPath: '/docs/mcp/', ctaLabel: 'Build the n8n reader',
    description: `Fetch public web pages in an n8n AI workflow using Webstractor MCP. Configure the Client Tool, URL input, output, and errors.`,
    introduction: 'An n8n AI Agent can read a URL as part of a workflow without hand-building extraction requests. The MCP Client Tool exposes a documented, typed tool to the model, while Webstractor returns clean page content. The workflow still needs guardrails: validate the incoming URL, tell the agent when to use the reader, and preserve the source in whatever system receives the result.',
    extracts: ['Markdown from a supplied public URL', 'Focused content for a short topic', 'Schema-v1 JSON for typed branching', 'Canonical source metadata'],
    aiUseCases: ['Summarize a URL submitted through a form', 'Read a documentation link from a ticket', 'Prepare source-linked content briefs', 'Normalize public product or article pages before routing'],
    boundaries: ['The MCP tool reads remote public URLs, not n8n binary uploads.', 'Validate caller-supplied fields before placing them in an agent prompt.', 'Private pages, crawling, and authenticated sessions are outside this workflow.'],
    keywords: ['n8n fetch webpage', 'n8n MCP URL extraction', 'n8n AI Agent web page', 'n8n MCP Client Tool URL', 'Webstractor n8n extraction'],
    articleKind: 'integration', integrationType: 'fetch', readTime: '10 min read',
    prerequisites: ['Current n8n with MCP Client Tool', 'AI Agent and Chat Model nodes', 'A trigger that supplies one public URL'],
    steps: [
      { title: 'Prepare and validate the URL input', body: 'Use a Form, Webhook, or upstream node to provide one absolute public HTTP or HTTPS URL. Validate its shape before it reaches the Agent; do not concatenate credentials or private data into query strings.' },
      { title: 'Configure the MCP reader', body: 'Connect MCP Client Tool to the AI Agent’s Tool port. Select HTTP Streamable, use no authentication, and include only extract_public_url. This prevents the same agent from choosing search when the workflow already has a URL.', code: { title: 'Node parameter checklist', language: 'yaml', code: `serverTransport: HTTP Streamable
endpoint: ${MCP_URL}
authentication: None
toolsToInclude: Selected
selectedTools:
  - extract_public_url` } },
      { title: 'Tell the agent how to handle the page', body: 'Reference the incoming URL in the prompt, choose Markdown for reading, and ask for the source URL in structured downstream output. Test with a stable public page before using variable production input.', code: { title: 'Agent prompt expression', language: 'yaml', code: `Use webstractor extract_public_url to read this public URL as Markdown:
{{ $json.url }}

Focus on: {{ $json.focus || 'the main content' }}
Return a concise summary and the canonical source URL.` } },
    ],
    sections: [
      { eyebrow: 'Production design', heading: 'Keep extraction and business actions on separate branches', paragraphs: ['Let the MCP reader return evidence before nodes send email, update a CRM, or publish content. A review or validation node between those stages prevents a malformed or irrelevant page from triggering an irreversible action.', 'If a workflow needs stable routing fields, instruct the tool to return JSON. If a model only needs to read and summarize, Markdown avoids an unnecessary parsing layer.'], bullets: ['Fetch one page', 'Validate the result and source', 'Then perform downstream actions'] },
      { eyebrow: 'Troubleshooting', heading: 'Inspect node wiring, transport, and item behavior', paragraphs: ['The MCP Client Tool must connect through the AI Agent’s Tool port, not the main execution line. Choose HTTP Streamable for the /mcp endpoint and Authentication: None.', 'n8n sub-node expressions resolve against the first input item. If a batch contains multiple URLs, split or loop items deliberately instead of assuming the sub-node will receive a different URL for each item.'] },
    ],
    faq: [
      { question: 'Can MCP Client Tool fetch a local PDF file from n8n?', answer: 'No. extract_public_url reads public URLs. PDF binary upload is available through the Webstractor API, not this MCP URL tool.' },
      { question: 'Should the n8n agent receive all tools?', answer: 'No. A known-URL workflow should expose extract_public_url alone unless another explicit capability is required.' },
      { question: 'How do I process multiple URLs?', answer: 'Loop or split items explicitly. n8n sub-node expressions resolve against the first input item, so do not assume automatic per-item substitution.' },
    ],
    references: [{ label: 'n8n MCP Client Tool documentation', url: 'https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/' }, ...webstractorReferences],
  },
];
