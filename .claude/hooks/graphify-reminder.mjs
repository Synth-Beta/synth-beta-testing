// PreToolUse: before the first code search or read, tell the agent to query the graph. Once per session and per subagent.
// Node, not python3: on Windows python3 can be the Microsoft Store stub, which fails silently.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CODE = /\.(tsx?|jsx?|mjs|cjs|py|sql|swift|kt|sh)$/i
const SEARCH = /(^|[\s;&|(])(grep|rg|find|fd|ack|ag|select-string)\s/i

export function isCodeLookup(tool, input = {}) {
  if (tool === 'Grep' || tool === 'Glob') return true
  if (tool === 'Read') return CODE.test(input.file_path ?? '')
  return SEARCH.test(input.command ?? '') && !/\bgraphify\b/.test(input.command)
}

if (process.argv[2] === '--test') {
  const { equal } = await import('node:assert/strict')
  equal(isCodeLookup('Bash', { command: 'cd src && grep -rn foo .' }), true)
  equal(isCodeLookup('PowerShell', { command: 'ls | Select-String foo' }), true)
  equal(isCodeLookup('Bash', { command: 'npm run build' }), false)
  equal(isCodeLookup('Bash', { command: 'graphify query "find x"' }), false)
  equal(isCodeLookup('Read', { file_path: 'C:\\x\\src\\Auth.tsx' }), true)
  equal(isCodeLookup('Read', { file_path: 'C:\\x\\notes.md' }), false)
  console.log('ok')
} else {
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'))
    const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()
    const id = `${event.session_id}-${event.agent_id ?? 'main'}`.replace(/[^\w-]/g, '')
    const seen = join(tmpdir(), `graphify-reminder-${id}`)
    if (isCodeLookup(event.tool_name, event.tool_input) && existsSync(join(root, 'graphify-out/graph.json')) && !existsSync(seen)) {
      writeFileSync(seen, '')
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext:
        'This repo has a code graph. For questions about how code works or connects, run `graphify query "<question>"`, `graphify explain "<symbol>"` or `graphify path "<A>" "<B>"` before searching or reading widely. Before changing a shared function or component, run `graphify affected "<symbol>"` to list what could break; for a database table, text-search its name instead. Then read the current source of the files it names. Go straight to search for exact strings or a file you already know. Put this rule in any subagent prompt that explores code.' } }))
    }
  } catch (error) {
    // Never block a tool call over a reminder, but do not hide the failure.
    console.error(`graphify-reminder: ${error.message}`)
  }
}
