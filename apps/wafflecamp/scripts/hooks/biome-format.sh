#!/bin/bash
# PostToolUse hook: auto-format edited files with Biome
# Runs after Edit/Write tools to prevent formatting CI failures

# Read hook input from stdin
INPUT=$(cat)

# Extract file path from tool_input.file_path
FILE_PATH=$(echo "$INPUT" | node -e "
  const input = require('fs').readFileSync(0, 'utf8');
  try {
    const data = JSON.parse(input);
    const fp = data.tool_input?.file_path || '';
    process.stdout.write(fp);
  } catch { process.exit(0); }
" 2>/dev/null)

# Skip if no file path or not a formattable file
if [ -z "$FILE_PATH" ]; then
  exit 0
fi

# Only format .ts, .tsx, .js, .jsx, .json files (skip generated/non-source)
case "$FILE_PATH" in
  *.ts|*.tsx|*.js|*.jsx|*.json) ;;
  *) exit 0 ;;
esac

# Skip generated files
case "$FILE_PATH" in
  *node_modules*|*.next*|*dist/*) exit 0 ;;
esac

# Verify file exists and is a regular file
if [ ! -f "$FILE_PATH" ]; then
  exit 0
fi

# Run Biome format (write mode, suppress errors)
# Use -- option terminator to prevent dash-prefixed filenames from being interpreted as flags
npx biome check --write -- "$FILE_PATH" > /dev/null 2>&1 || true