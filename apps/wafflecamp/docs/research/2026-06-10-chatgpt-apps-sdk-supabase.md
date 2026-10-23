# ChatGPT Apps SDK + Supabase Architecture for Member-Facing Apps

## Executive Summary

- **Apps SDK Replaces Plugins**: OpenAI unified "connectors" into "apps" in December 2025, adopting MCP as the standard protocol; the legacy plugin and custom-GPT model is deprecated -> build new integrations exclusively on the Apps SDK + MCP stack. [1]
- **MCP Is the Wire**: Every ChatGPT app is a remote MCP server exposing tools, resources, and prompts over HTTP/SSE; the SDK provides Python and TypeScript quickstarts -> deploy a Node.js/TypeScript MCP server alongside your existing Next.js + Supabase backend. [21]
- **Three Auth Modes**: The SDK supports `noauth`, `oauth2` (OAuth 2.1 + PKCE), and mixed mode per tool; ChatGPT surfaces OAuth UI only when a tool declares `oauth2` in its `securitySchemes` -> use mixed mode for the packing-list app: anonymous read of camp info, OAuth-gated write operations against member data. [11]
- **Supabase as OAuth 2.1 Provider**: Supabase Auth can act as an OIDC identity provider, enabling it to serve as the authorization server for the MCP OAuth flow -> configure Supabase Auth as your OAuth server so the MCP token exchange lands directly on your existing user table and RLS policies. [35]
- **Display Modes Shape Features**: Apps render inline (composer-embedded), standalone (full-screen/modal), or as widgets (persistent panels); inline is best for quick actions, standalone for CRUD-heavy workflows -> put packing-list item management in a standalone view; use inline for queries like "what should I pack for rafting?" [16]
- **chatgpt-your-files Is the Reference RAG Stack**: The supabase-community template uses Next.js + Supabase Auth + Supabase Storage + pgvector + OpenAI embeddings; documents are chunked, embedded, and stored in Postgres with RLS enforcing per-user access -> fork this template for document ingestion, then add packing-list-specific tables and tools. [6]
- **Row-Level Security Is Non-Negotiable**: Supabase RLS + Auth ensures each MCP tool call can only reach the authenticated member's own data; the MCP server validates the Supabase access token on every request -> every packing-list tool must set `auth.uid() = member_id` in RLS policies. [31]
- **Chat UI Favors Declarative Over Procedural**: Conversational interfaces excel at search, summarization, and single-step actions; multi-step CRUD (bulk-edit, drag-to-reorder) degrades quickly -> keep bulk operations in the Next.js web portal; expose only natural-language queries and single-item mutations as MCP tools.

---

## 1. ChatGPT Apps SDK Overview and Platform Changes (2025-2026)

OpenAI launched apps inside ChatGPT in October 2025, initially for Business, Enterprise, and Edu customers. [3]. The platform evolved rapidly: in December 2025, "connectors" were renamed to "apps," unifying interactive apps and connected apps under one umbrella. By early 2026, OpenAI implemented the MCP Apps UI standard for portability, and approved apps began converting to Codex plugins for distribution within Codex. [1].

The Apps SDK replaces the earlier plugin architecture (based on OpenAPI specs) with the Model Context Protocol, an open standard originally introduced by Anthropic. MCP standardizes how AI models discover and call tools, read resources, and use prompts - eliminating the need for per-model custom integrations. [23]. The SDK provides official quickstarts for Python and TypeScript/Node.js; MCP servers can be built in any language that supports HTTP or SSE. [21].

The current submission flow requires app review before listing in the ChatGPT apps store. Once approved, OpenAI automatically creates a plugin for Codex distribution. Self-serve plugin publishing is announced but not yet available. [2].

**Key architectural insight**: the shift from OpenAPI-spec plugins to MCP servers means your app is now a self-hosted HTTP service that ChatGPT calls, not a manifest ChatGPT interprets. This gives you full control over auth, state, and business logic - but also full responsibility for uptime and security.

---

## 2. Supabase ChatGPT Template: Stack and Auth Flow

The `supabase-community/chatgpt-your-files` repo (516 stars) is the reference implementation for a ChatGPT-style RAG app on Supabase. Its stack:

| Layer | Technology |
|---|---|
| Frontend | Next.js 14 (App Router), TypeScript, Tailwind CSS |
| Auth | Supabase Auth (email/password + magic link) |
| Database | Supabase Postgres + pgvector extension |
| Storage | Supabase Storage (document uploads) |
| Embeddings | OpenAI `text-embedding-3-small` |
| Chat | OpenAI GPT chat completions with RAG context |
| Vector search | Supabase RPC over pgvector `match` function |

[6]

The RAG pattern works as follows: users upload documents to Supabase Storage; an Edge Function chunks each document, generates embeddings via OpenAI, and stores vectors in a `documents` table with a `user_id` column. At query time, the chat endpoint embeds the user's message, calls a Supabase RPC function that performs cosine similarity search over pgvector with an RLS-enforced `auth.uid() = user_id` filter, then injects the matching chunks as context into the GPT prompt.

Row-Level Security is enforced at the Postgres level: every table has RLS policies requiring `auth.uid()` to match the row's owner. Even if the API layer were bypassed, the database itself would reject cross-tenant access. [31].

Supabase also published an official guide on "Building ChatGPT Apps with Supabase Edge Functions and mcp-use," which describes connecting a Supabase database to ChatGPT via an MCP server running on Supabase Edge Functions. [32].

---

## 3. MCP Server Pattern

A ChatGPT app is fundamentally a remote MCP server. The server exposes three primitive types:

- **Tools**: Executable functions the model can call (e.g., `add_packing_item`, `search_packing_list`). Each tool declares a JSON Schema for its inputs, an output schema, and optional `securitySchemes` for auth gating. [21]
- **Resources**: Read-only data the model can fetch for context (e.g., a packing-list snapshot as a structured resource). Resources are URIs the model requests on demand.
- **Prompts**: Pre-crafted prompt templates that appear in ChatGPT's prompt picker (e.g., "Help me pack for camp").

The server communicates over HTTP with optional SSE transport. ChatGPT discovers the server via the app manifest you submit (which includes the MCP server URL). At runtime, ChatGPT sends JSON-RPC requests to your server's `/mcp` endpoint; your server validates the auth token, executes the tool logic against Supabase, and returns the result.

The Curity identity team documented the security architecture: the MCP server sits behind your authorization server; ChatGPT acts as the OAuth client, obtaining a token from your server and passing it in the `Authorization` header on each tool call. The server validates the token before executing. [13].

**Practical pattern**: your MCP server is a thin TypeScript service that (1) validates the Supabase access token from the `Authorization` header, (2) calls Supabase client libraries (with the user's token so RLS applies), and (3) returns structured JSON results. All business logic and data access stay in Supabase + Postgres.

---

## 4. Auth Strategies for Member Apps with Existing Supabase Backend

The Apps SDK supports three authentication modes declared per tool via the `securitySchemes` array:

| Mode | Declaration | When ChatGPT Prompts Auth | Use Case |
|---|---|---|---|
| No-auth | `["noauth"]` | Never | Public camp info, FAQs |
| OAuth 2.1 | `["oauth2"]` | Before first tool call | Member-specific data reads/writes |
| Mixed | `["noauth", "oauth2"]` | On 401 from tool | Optional sign-in for richer experience |

[11]

The OAuth 2.1 flow follows the MCP authorization specification: (1) ChatGPT redirects the user to your authorization URL; (2) user authenticates (Supabase Auth handles login); (3) your server returns an auth code; (4) ChatGPT exchanges the code for access and refresh tokens via PKCE (S256); (5) ChatGPT includes the access token in the `Authorization: Bearer` header on every subsequent tool call. [11]

**Account linking** works through this OAuth flow: when a ChatGPT user first invokes an OAuth-gated tool, they are redirected to Supabase Auth. If they already have a Supabase account (e.g., from the web portal), they sign in and the accounts are implicitly linked - the MCP server now has a Supabase access token identifying that user. If they are new, they sign up through Supabase Auth, creating a linked account on the spot.

**Token passthrough**: the Supabase access token received via OAuth is passed directly into Supabase client calls from the MCP server. Because Supabase RLS policies evaluate `auth.uid()` from the JWT, the same RLS policies that protect the web portal automatically protect the ChatGPT app - no separate authorization layer is needed. [31]

**Magic link**: Supabase Auth supports passwordless magic-link login. This can be offered as a login method during the OAuth redirect step. The user enters their email, Supabase sends a magic link, and upon click the session is established - the OAuth flow then completes as normal. [6]

**Recommended strategy for Waffles & House**: use mixed-mode auth. Camp-wide tools (packing-list templates, weather info) declare `noauth`; member-specific tools (add item, change status, personal reminders) declare `oauth2`. When a user first triggers a write operation, ChatGPT surfaces the Supabase Auth OAuth screen. The resulting token is passed through to Supabase, where RLS policies enforce `auth.uid() = member_id`.

---

## 5. Chat-UI Feature Shapes: What Works vs What Doesn't

The Apps SDK defines three display modes: **inline** (embedded in the chat composer), **standalone** (full-screen or modal view), and **widget** (compact persistent panel). Each mode suits different interaction patterns. [16]

| Feature Shape | Works in Chat UI | Belongs in Web Portal | Reason |
|---|---|---|---|
| Search/query ("what's on my list?") | Yes (inline) | - | Natural-language query maps directly to a tool call |
| Single-item add/remove | Yes (inline) | - | One tool call, immediate confirmation |
| Status change ("mark flashlight as packed") | Yes (inline) | - | Simple mutation, chat confirms |
| Bulk reorder / drag-and-drop | No | Yes | Requires spatial manipulation, not conversational |
| Bin/group assignment | Partial (chat can assign one item) | Yes (multi-select) | Bulk binning needs multi-select UI |
| Rich preview of full list | Standalone view | Yes | Standalone widget can render full table; chat summary is lossy |
| Reminders / notifications | Yes (tool sets a reminder) | Yes (push config) | Chat creates the reminder; portal manages notification preferences |
| Template application | Yes ("use the wilderness list") | Yes (template editor) | Chat applies; portal creates/manages templates |
| Admin configuration | No | Yes | Admin features should never surface in member chat |

**Key principle**: conversational interfaces follow the **parasocial interaction** model (Horton and Wohl, 1956) - users treat the AI as a helpful interlocutor, not a form-filling interface. Features that feel like asking a knowledgeable camp counselor a question (search, single-step actions, recommendations) thrive. Features that feel like filling out a spreadsheet (bulk edit, reordering, multi-select) frustrate. [17]

The OpenAI UI guidelines explicitly caution against custom gradients, complex visual patterns, and interactions that break ChatGPT's minimal aesthetic. App components render in a sandboxed `<iframe>` for security. [16]

---

## 6. Recommended Architecture and Feature Set for Waffles & House

### Architecture

```
ChatGPT <-> MCP Server (TypeScript, hosted on Vercel/Supabase Edge)
                |
                | validates JWT, calls Supabase with user token
                v
           Next.js + Supabase Backend
           (Postgres + RLS + Supabase Auth + Storage)
                |
                | shared by web portal and ChatGPT app
                v
           Member Web Portal (Next.js, same Supabase project)
```

The MCP server is a separate lightweight service (or Supabase Edge Function) that bridges ChatGPT and the existing Supabase backend. The web portal and the ChatGPT app share the same Supabase project, tables, and RLS policies.

### Database Tables

- `packing_lists` (id, member_id, camp_session_id, name)
- `packing_items` (id, list_id, name, status [not_packed/packed/optional], bin_name, notes, order_index)
- `packing_templates` (id, camp_session_id, name, item_name, bin_name, is_required)
- `reminders` (id, member_id, item_id, remind_at, delivered)

All tables enforce RLS: `auth.uid() = member_id`.

### MCP Tools

| Tool | Auth | Description |
|---|---|---|
| `search_packing_list` | noauth | Fuzzy search items across member's list |
| `get_packing_list` | oauth2 | Return full list with statuses |
| `add_packing_item` | oauth2 | Add item with optional bin and status |
| `remove_packing_item` | oauth2 | Remove item by name or ID |
| `update_item_status` | oauth2 | Change status (packed/unpacked/optional) |
| `assign_item_bin` | oauth2 | Move item to a bin/category |
| `apply_template` | oauth2 | Add all items from a camp template |
| `set_reminder` | oauth2 | Schedule a reminder for an item |

### MCP Resources

- `packing-list://current` - structured snapshot of the member's list for model context

### MCP Prompts

- "Help me pack for camp" - kicks off template application + list review
- "What am I missing?" - compares list against template, reports gaps

### Feature Set

**Chat-optimized (MCP tools)**: search list, add/remove single items, change status, assign bin, apply template, set reminder, ask "what should I pack for [activity]?"

**Web-portal-only**: bulk reorder, drag-and-drop bin management, admin template editing, notification preferences, member profile management.

**Shared surface**: the standalone widget view renders a live, interactive packing-list table inside ChatGPT for visual browsing, while the chat handles quick mutations.

---

## Synthesis

Three architectural tensions define this project:

1. **Auth granularity vs user friction**. Pure `oauth2` on every tool guarantees RLS coverage but forces sign-in before any interaction. Mixed mode reduces friction (camp info works anonymously) but risks confusing users when a write suddenly triggers a login screen. The mechanism is per-tool `securitySchemes` declarations; the implication is that you must carefully classify every tool. Recommendation: default to mixed mode; clearly separate public-read tools from member-write tools.

2. **Chat expressiveness vs data integrity**. Natural-language mutations ("mark my sunscreen as packed") are delightful but ambiguous ("which sunscreen - face or body?"). The MCP tool schema must require disambiguation parameters (item ID or unique name), and the tool should return a confirmation or follow-up prompt rather than silently guessing. This is the classic **constraint-satisfaction vs user-freedom** trade-off from interaction design (Norman, Design of Everyday Things): constrain just enough to prevent errors, not so much that the interaction feels bureaucratic.

3. **Shared backend vs independent evolution**. Both the web portal and the ChatGPT app hit the same Supabase project, which guarantees data consistency and RLS enforcement. But schema changes must serve both consumers. The mechanism is a single Postgres schema with RLS; the implication is that any migration must be tested against both the portal's Prisma/Drizzle queries and the MCP server's Supabase client calls. Recommendation: treat the MCP server as a thin pass-through; keep all business logic in Supabase Edge Functions or Postgres functions that both surfaces call.

---

## Punch List: Concrete Next Steps

1. **Fork `chatgpt-your-files`** and strip the document-upload features; replace with packing-list schema and tools.
2. **Configure Supabase Auth as an OAuth 2.1 provider** per the [35]; register the redirect URI from the ChatGPT app manifest.
3. **Build the MCP server in TypeScript** with the eight tools listed above; use mixed-mode `securitySchemes`.
4. **Write RLS policies** for `packing_items`, `packing_lists`, and `reminders` enforcing `auth.uid() = member_id`.
5. **Create seed templates** (wilderness, waterfront, arts) as `packing_templates` rows.
6. **Test the OAuth flow end-to-end**: ChatGPT -> Supabase Auth redirect -> token exchange -> tool call with RLS-enforced read.
7. **Implement the standalone widget view** for visual list browsing; keep inline mode for quick queries.
8. **Set up Supabase Edge Function for reminders** that checks `reminders` table and sends notifications (email/push via Supabase + a transactional email provider).
9. **Submit the app for OpenAI review** via the ChatGPT app submission flow.
10. **Build web-portal bulk-edit features** (drag-and-drop reorder, multi-select bin assignment) separately in the Next.js admin app.

---

## References

1. *The Apps In ChatGPT Playbook - Brand Strategy (2026 Update)*. https://fantasy.co/latest/the-apps-inside-chatgpt-playbook-how-brands-are-preparing-for-openai-app-sdk
2. *Apps SDK - OpenAI Developers*. https://developers.openai.com/apps-sdk
3. *Introducing apps in ChatGPT and the new Apps SDK - OpenAI*. https://openai.com/index/introducing-apps-in-chatgpt/
4. *OpenAI's Apps SDK: A Developer's Guide to Getting Started*. https://thenewstack.io/openais-apps-sdk-a-developers-guide-to-getting-started/
5. *Getting Started with ChatGPT Apps SDK: Tips and Best Practices*. https://community.openai.com/t/getting-started-with-chatgpt-apps-sdk-tips-and-best-practices/1367183
6. *supabase-community/chatgpt-your-files: Production-ready ...*. https://github.com/supabase-community/chatgpt-your-files
7. *Has Anyone Built a RAG system in Next JS with Supabase ... - Reddit*. https://www.reddit.com/r/nextjs/comments/1i7gvnc/has_anyone_built_a_rag_system_in_next_js_with/
8. *Issues · supabase-community/chatgpt-your-files*. https://github.com/supabase-community/chatgpt-your-files/issues
9. *Vector search with Next.js and OpenAI*. https://supabase.com/docs/guides/ai/examples/nextjs-vector-search
10. *How to Build an AI-Powered RAG Search Application with Next.js ...*. https://www.freecodecamp.org/news/how-to-build-an-ai-powered-rag-search-application-with-nextjs-supabase-and-openai/
11. *Authentication – Apps SDK*. https://developers.openai.com/apps-sdk/build/auth
12. *ChatGPT App User Authentication: Mixed Mode*. https://community.openai.com/t/chatgpt-app-user-authentication-mixed-mode/1370765
13. *Secure an OpenAI ChatGPT App*. https://curity.io/resources/learn/chatgpt-widget-haapi/
14. *Implementing Google OAuth 2.0 Flow in ChatGPT Plugin*. https://community.openai.com/t/implementing-google-oauth-2-0-flow-in-chatgpt-plugin/286996
15. *Create an account - OpenAI*. http://platform.openai.com/signup?client_id=226204512.1769299202&session_id=1769299202
16. *UI guidelines – Apps SDK*. https://developers.openai.com/apps-sdk/concepts/ui-guidelines
17. *Towards GPT Design Patterns*. https://medium.com/@gravity7/towards-gpt-design-patterns-4df8f892cf38
18. *ChatGPT design sucks on big screen. Why does the text use such a ...*. https://www.reddit.com/r/web_design/comments/18srw4z/chatgpt_design_sucks_on_big_screen_why_does_the/
19. *Design and Code with ChatGPT and Midjourney*. https://designcode.io/gpt4-apps/
20. *Documentation*. http://assistant-ui.com/docs
21. *Building MCP servers for ChatGPT Apps and API integrations*. https://developers.openai.com/api/docs/mcp
22. *What is Model Context Protocol (MCP)? A guide | Google Cloud*. https://cloud.google.com/discover/what-is-model-context-protocol
23. *Introducing the Model Context Protocol - Anthropic*. https://www.anthropic.com/news/model-context-protocol
24. *Integrate ChatGPT with Appcues*. http://appcues.com/integrations/apps/chatgpt
25. *Model Context Protocol (MCP) - Factory Documentation*. http://docs.factory.ai/cli/configuration/mcp
26. *Is it better to use a ChatGPT App rather than web based ...*. https://community.openai.com/t/is-it-better-to-use-a-chatgpt-app-rather-than-web-based-version-of-chatgpt/944002
27. *Seeking guidance on managing long conversations and ...*. https://community.openai.com/t/seeking-guidance-on-managing-long-conversations-and-token-limits-while-implementing-chatgpt-in-a-mobile-app-for-a-design-application/268388
28. *ChatGPT App or browser? : r/MacOS*. https://www.reddit.com/r/MacOS/comments/1lo0fr6/chatgpt_app_or_browser/
29. *App Development with AI: Use Cases for ChatGPT*. https://www.zco.com/blog/chatgpt-for-app-development/
30. *ChatGPT mobile vs web: features, differences ... - Data Studios*. https://www.datastudios.org/post/chatgpt-mobile-vs-web-features-differences-and-performance-in-2025
31. *Row Level Security | Supabase Docs*. https://supabase.com/docs/guides/database/postgres/row-level-security
32. *Building ChatGPT Apps with Supabase Edge Functions and mcp-use*. https://supabase.com/blog/building-chatgpt-apps-with-supabase
33. *Authorization via Row Level Security | Supabase Features*. https://supabase.com/features/row-level-security
34. *Privacy Policy | Vor Systems Website*. http://vorsystems.com/privacy-policy
35. *OAuth 2.1 Server | Supabase Docs*. https://supabase.com/docs/guides/auth/oauth-server
