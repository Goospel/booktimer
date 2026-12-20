#!/usr/bin/env bash
# REQ-25 (slim-guards design 2026-12-17 v4 · §8.2 · §8.4 · §12 PR-7 · §13 risks 1-3)
#
# Every Bash/PowerShell call used to start all 9 project PreToolUse hooks (exec form, no `if`) --
# 9 PowerShell processes per shell call. 8 of them now carry a harness `if` filter so they start
# only when the command can be theirs:
#   *commit*  require-tests-before-commit · check-commit-message · require-bundle-build ·
#             require-css-comment-safe · require-troubleshooting-toc
#   *push*    block-main-push · require-changelog-no-dup
#   *rebase* + *pull*   require-single-changelog-commit-before-rebase
# block-npm-over-junction keeps NO filter -- exec form as before (user decision 2026-12-20: the design's
# shell-form pre-check would break the T-262 exec-form invariant, test-settings-hook-paths REQ-01 and
# test-block-npm-over-junction REQ-11).
#
# The risk (design §13-1): a filter that is not a superset of the hook's own verdict drops the guard
# SILENTLY. So this test does not trust a hand-made list: it reruns the hooks' own tests with
# `powershell.exe` wrapped (an exported bash function), records every input a hook answered with
# exit 2 (deny), and feeds each one, in its original case, back through the filters read from settings.json.
# A deny path added to a hook later enters here with its test case and turns this red with it.
#
# Filter semantics, from the REQ-11 probe (goospel-claude-config PR #304, CLI 2.1.314):
#   Bash(...) globs are case-SENSITIVE · PowerShell(...) globs are case-insensitive.
#   Known limit (accepted by the approved design): the hooks' regexes ignore case, so `git COMMIT`
#   matches a hook but not Bash(*commit*). git subcommands are case-sensitive, so it does not run either --
#   while `help.autocorrect` is off (with `-c help.autocorrect=immediate`, `git Commit` runs: review 2026-12-20).
#
#   [REQ-25]        every deny input of each of the 8 hooks passes its filter, under Bash and PowerShell
#   [REQ-25 ls]     `ls` starts none of the 8 hooks (the filter exists at all)
#   [REQ-25 form]   8 hooks: exec form + `if` + unique args tail per entry (`-Via bash*` / `-Via ps*`);
#                   the harness drops duplicate hook commands (design §13-3), so no two entries repeat;
#                   every entry keeps the hook timeout (tests 1800 · bundle 600 -- a missing one = harness
#                   default, shorter than the gate budget, and a hook timeout fails OPEN: T-235)
#   [REQ-25 npm]    block-npm-over-junction: one entry, no `if`, args unchanged
#   [ctrl]          every one of the 10 test files reached the wrapper; one fixed deny sent the
#                   `env VAR=x timeout N powershell.exe` way is captured; capture saw denies for all 8 hooks
#                   incl. a literal from test-block-main-push; a fixture filter `Bash(*COMMIT*)` IS reported
#                   as missing (the checker can fail)
# Run from the repo root. Heavy (it reruns 10 hook test files, ~9-10 min): run it alone. The Bash tool moves
# a command to the background after 180 s. Main session: run_in_background and wait for the notification.
# Subagent: a background task never wakes you -- start it detached with output to a file and poll that file
# in short foreground waits (under 180 s each) until the last line is the exit summary.

SETTINGS="${SETTINGS:-.claude/settings.json}"   # overridable: run against a mutated copy
TESTS_DIR="${TESTS_DIR:-.claude/hooks/tests}"
FAILED=0
TMPS=()
cleanup() { for f in "${TMPS[@]}"; do rm -rf "$f" 2>/dev/null; done; }
trap cleanup EXIT

check() {
    local label="$1" expected="$2" got="$3"
    if [ "$got" = "$expected" ]; then echo "PASS: $label"; else echo "FAIL: $label (expected $expected, got $got)"; FAILED=1; fi
}

[ -f "$SETTINGS" ] || { echo "FAIL: $SETTINGS not found -- run from the repo root"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "FAIL: node not in PATH (no SKIP: a skipped guard guards nothing)"; exit 1; }

HOOK8="block-main-push require-tests-before-commit check-commit-message require-bundle-build require-css-comment-safe require-troubleshooting-toc require-changelog-no-dup require-single-changelog-commit-before-rebase"
HOOK_TESTS="test-block-main-push test-check-commit-message test-commit-gate-selfstaging test-require-bundle-build test-require-css-comment-safe test-require-tests-timeout test-require-troubleshooting-toc test-require-changelog-no-dup test-require-single-changelog-commit-before-rebase test-hook-target-cwd"

# ── 1. collect deny inputs from the hooks' own tests ─────────────────────────
LOG=$(mktemp); TMPS+=("$LOG")
REC=$(mktemp --suffix=.js); TMPS+=("$REC")
cat > "$REC" <<'JS'
// node rec.js <hook> <stdin-file> <log>: append {hook, command} as one JSON line
const fs = require('fs');
let cmd = null;
try { cmd = JSON.parse(fs.readFileSync(process.argv[3], 'utf8').replace(/^\uFEFF/, '')).tool_input.command; } catch (e) {}
fs.appendFileSync(process.argv[4], JSON.stringify({ hook: process.argv[2], command: cmd }) + '\n');
JS
CALLS=$(mktemp); TMPS+=("$CALLS")
export REQ25_HOOKS=" $HOOK8 " REQ25_LOG="$(cygpath -w "$LOG")" REQ25_REC="$(cygpath -w "$REC")" REQ25_CALLS="$CALLS"
powershell.exe() {
    local a h=""
    for a in "$@"; do case "$a" in *.ps1) a="${a//\\//}"; h="${a##*/}"; h="${h%.ps1}" ;; esac; done
    case "$REQ25_HOOKS" in *" $h "*) ;; *) command powershell.exe "$@"; return $? ;; esac
    echo "$REQ25_TAG" >> "$REQ25_CALLS"
    local tmp rc; tmp=$(mktemp); cat > "$tmp"
    command powershell.exe "$@" < "$tmp"; rc=$?
    [ "$rc" = 2 ] && node "$REQ25_REC" "$h" "$(cygpath -w "$tmp")" "$REQ25_LOG"
    rm -f "$tmp"; return $rc
}
# `timeout 90 powershell.exe ...` execs the binary and skips the function: keep the limit, route through bash
timeout() {
    local d="$1"; shift
    if [ "$1" = powershell.exe ]; then command timeout "$d" bash -c 'powershell.exe "$@"' _ "${@:2}"; else command timeout "$d" "$@"; fi
}
# `env VAR=x timeout 60 powershell.exe ...` execs the outer timeout and skips both functions: apply the
# assignments in a subshell and call the function instead (options like -i/-u fall back to the real env)
env() {
    local -a as=(); while [ $# -gt 0 ] && [[ "$1" == [A-Za-z_]*=* ]]; do as+=("$1"); shift; done
    case "$1" in timeout|powershell.exe) ( [ ${#as[@]} -gt 0 ] && export "${as[@]}"; "$@" ) ;; *) command env "${as[@]}" "$@" ;; esac
}
export -f powershell.exe timeout env
for t in $HOOK_TESTS; do
    [ -f "$TESTS_DIR/$t.sh" ] || { echo "FAIL: $TESTS_DIR/$t.sh not found"; FAILED=1; continue; }
    REQ25_TAG="$t" bash "$TESTS_DIR/$t.sh" < /dev/null > /dev/null 2>&1
    echo "    (ran $t.sh: exit $? · hooked calls $(grep -cx "$t" "$CALLS"))"
done
# fixed ctrl: one known deny sent the `env VAR=x timeout N powershell.exe` way must reach the capture.
# Per-file counts cannot see a test file whose calls only PARTLY bypass the wrapper (review 2 of PR #1520).
CTRL_LOG=$(mktemp); TMPS+=("$CTRL_LOG")
CTRL_JSON=$(printf '{"tool_input":{"command":"git push origin main"},"cwd":"%s"}' "$(cygpath -w "$PWD" | sed 's/\\/\\\\/g')")
printf '%s' "$CTRL_JSON" | REQ25_LOG="$(cygpath -w "$CTRL_LOG")" REQ25_TAG=ctrl-env \
    env REQ25_CTRL=1 timeout 60 powershell.exe -NoProfile -File .claude/hooks/block-main-push.ps1 >/dev/null 2>&1
ctrl_env="rc=$? logged=$(grep -c '"hook":"block-main-push"' "$CTRL_LOG")"
unset -f powershell.exe timeout env
reached=0; for t in $HOOK_TESTS; do grep -qx "$t" "$CALLS" && reached=$((reached+1)); done

# ── 2. evaluate the filters in settings.json ─────────────────────────────────
EVAL=$(mktemp --suffix=.js); TMPS+=("$EVAL")
cat > "$EVAL" <<'JS'
// node eval.js <settings.json> <deny-log>  -> lines: DENY/MISS/LSFIRE/FORM/NPM/LIT
const fs = require('fs');
const PH = '${CLAUDE_PROJECT_DIR}/.claude/hooks/';
const HOOK8 = { 'require-tests-before-commit': ['commit'], 'check-commit-message': ['commit'],
  'require-bundle-build': ['commit'], 'require-css-comment-safe': ['commit'], 'require-troubleshooting-toc': ['commit'],
  'block-main-push': ['push'], 'require-changelog-no-dup': ['push'],
  'require-single-changelog-commit-before-rebase': ['rebase', 'pull'] };
const NPM = 'block-npm-over-junction';
const TIMEOUT = { 'require-tests-before-commit': 1800, 'require-bundle-build': 600 };   // every entry, both tools
const settings = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const denies = fs.readFileSync(process.argv[3], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const out = [];
const entries = [];   // {hook, matcher, h}
(settings.hooks.PreToolUse || []).forEach(g => (g.hooks || []).forEach(h => {
  if (h.type !== 'command' || !Array.isArray(h.args)) return;
  const i = h.args.indexOf('-File'); const p = i >= 0 ? String(h.args[i + 1]) : '';
  if (!p.startsWith(PH)) return;
  entries.push({ hook: p.slice(PH.length).replace(/\.ps1$/, ''), matcher: g.matcher || '', h });
}));
const globRe = (glob, ci) => new RegExp('^' + glob.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', ci ? 'is' : 's');
const fires = (hook, tool, cmd) => entries.some(e => {
  if (e.hook !== hook || !new RegExp('^(?:' + e.matcher + ')$').test(tool)) return false;
  if (e.h.if === undefined) return true;
  const m = /^(\w+)\(([\s\S]*)\)$/.exec(e.h.if);
  if (!m) return false;
  return m[1] === tool && globRe(m[2], tool === 'PowerShell').test(cmd);
});
for (const hook of Object.keys(HOOK8)) {
  const ds = denies.filter(d => d.hook === hook && typeof d.command === 'string');
  out.push(`DENY ${hook} ${ds.length}`);
  for (const d of ds) for (const tool of ['Bash', 'PowerShell'])
    if (!fires(hook, tool, d.command)) out.push(`MISS ${hook} ${tool} ${JSON.stringify(d.command)}`);
  for (const tool of ['Bash', 'PowerShell']) if (fires(hook, tool, 'ls')) out.push(`LSFIRE ${hook} ${tool}`);
  // form
  const es = entries.filter(e => e.hook === hook);
  for (const tool of ['Bash', 'PowerShell']) {
    const want = HOOK8[hook].map(t => `${tool}(*${t}*)`).sort();
    const got = es.filter(e => typeof e.h.if === 'string' && e.h.if.startsWith(tool + '(')).map(e => e.h.if).sort();
    if (JSON.stringify(want) !== JSON.stringify(got)) out.push(`FORM ${hook} ${tool} if: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`);
  }
  for (const e of es) {
    if (TIMEOUT[hook] !== undefined && e.h.timeout !== TIMEOUT[hook]) out.push(`FORM ${hook} ${e.h.if}: timeout want ${TIMEOUT[hook]} got ${JSON.stringify(e.h.timeout)}`);
    const a = e.h.args, tail = e.h.if && e.h.if.startsWith('Bash(') ? 'bash' : 'ps';
    if (e.h.if === undefined) out.push(`FORM ${hook} entry without if`);
    else if (e.h.command !== 'powershell.exe' || a.length !== 5 || a[0] !== '-NoProfile' || a[3] !== '-Via' || !String(a[4]).startsWith(tail))
      out.push(`FORM ${hook} ${e.h.if}: want args [-NoProfile, -File, <path>, -Via, ${tail}*] got ${JSON.stringify(a)}`);
  }
}
// harness dedupes identical hook commands (design §13-3): every PreToolUse command entry must be unique
const seen = new Map();
(settings.hooks.PreToolUse || []).forEach(g => (g.hooks || []).forEach(h => {
  const k = JSON.stringify([g.matcher, h.command, h.args]);
  if (seen.has(k)) out.push(`FORM duplicate entry ${k}`); seen.set(k, 1);
}));
const npm = entries.filter(e => e.hook === NPM);
out.push(npm.length === 1 && npm[0].h.if === undefined && JSON.stringify(npm[0].h.args) === JSON.stringify(['-NoProfile', '-File', PH + NPM + '.ps1'])
  ? 'NPM ok' : `NPM ${JSON.stringify(npm.map(e => ({ if: e.h.if, args: e.h.args })))}`);
out.push(`LIT ${denies.some(d => d.hook === 'block-main-push' && d.command === 'git push origin main') ? 'yes' : 'no'}`);
console.log(out.join('\n'));
JS
res=$(node "$(cygpath -w "$EVAL")" "$(cygpath -w "$SETTINGS")" "$(cygpath -w "$LOG")")
printf '%s\n' "$res" | grep -E '^(DENY|MISS|LSFIRE|FORM|NPM)' | head -60 | sed 's/^/    /'

check "[ctrl] all 10 hook test files reached the wrapper (none bypassed the capture)" 10 "$reached"
check "[ctrl] a deny sent as 'env VAR=x timeout N powershell.exe' is captured (env wrapper in place)" "rc=2 logged=1" "$ctrl_env"
nz=0; for h in $HOOK8; do n=$(printf '%s\n' "$res" | sed -n "s/^DENY $h //p"); [ "${n:-0}" -gt 0 ] 2>/dev/null && nz=$((nz+1)); done
check "[ctrl] capture saw deny inputs for all 8 hooks" 8 "$nz"
check "[ctrl] capture holds the literal 'git push origin main' from test-block-main-push" yes "$(printf '%s\n' "$res" | sed -n 's/^LIT //p')"
check "[REQ-25] every deny input of the 8 hooks passes its filter (Bash case-sensitive, PowerShell not)" 0 "$(printf '%s\n' "$res" | grep -c '^MISS ')"
check "[REQ-25 ls] ls starts none of the 8 filtered hooks" 0 "$(printf '%s\n' "$res" | grep -c '^LSFIRE ')"
check "[REQ-25 form] 8 hooks: exec form + if + unique -Via tail, no duplicate entries" 0 "$(printf '%s\n' "$res" | grep -c '^FORM ')"
check "[REQ-25 npm] block-npm-over-junction: no filter -- exec form kept (user decision 2026-12-20)" ok "$(printf '%s\n' "$res" | sed -n 's/^NPM //p')"

# ── ctrl: the checker can fail -- a wrong-case Bash filter must be reported ─────
FIX=$(mktemp --suffix=.json); TMPS+=("$FIX")
cat > "$FIX" <<'EOF'
{"hooks":{"PreToolUse":[{"matcher":"Bash|PowerShell","hooks":[
 {"type":"command","command":"powershell.exe","args":["-NoProfile","-File","${CLAUDE_PROJECT_DIR}/.claude/hooks/check-commit-message.ps1","-Via","bash"],"if":"Bash(*COMMIT*)"},
 {"type":"command","command":"powershell.exe","args":["-NoProfile","-File","${CLAUDE_PROJECT_DIR}/.claude/hooks/check-commit-message.ps1","-Via","ps"],"if":"PowerShell(*COMMIT*)"}]}]}}
EOF
fres=$(node "$(cygpath -w "$EVAL")" "$(cygpath -w "$FIX")" "$(cygpath -w "$LOG")")
fm=$(printf '%s\n' "$fres" | grep -c '^MISS check-commit-message Bash '); fp=$(printf '%s\n' "$fres" | grep -c '^MISS check-commit-message PowerShell ')
check "[ctrl] fixture Bash(*COMMIT*) is reported missing; PowerShell(*COMMIT*) is not (case rule applied)" "yes 0" "$([ "$fm" -gt 0 ] && echo yes || echo no) $fp"

exit $FAILED
