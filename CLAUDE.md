## TOP SECRET — consumer Admin hamburger tab

The Expo/web consumer hamburger **Admin** item is hard-allowlisted to **pesceelauren@gmail.com / @lauren only** (`packages/synth-shared/src/secretAdminAccess.ts`). Do not expand it to other admins or users. See `.cursor/rules/secret-admin-menu.mdc`.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Before changing or deleting a shared function, component or type, run `graphify affected "<symbol>"` (add `--depth 1` for direct dependents only). Check every dependent it lists, then confirm with a text search: the graph can miss dynamic calls and string references.
- Before changing a database table or column, text-search its name across app code and `supabase/`. `graphify affected` misses most table usage and can wrongly report no dependents.
- If a name matches several nodes or none, retry with `path::symbol` or the node id that `graphify explain` prints.
- Use the local `graphify` CLI for current code. The hosted graphify MCP server indexes GitHub and can be weeks behind: compare its `commitSha` with `git rev-parse HEAD` before trusting it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
