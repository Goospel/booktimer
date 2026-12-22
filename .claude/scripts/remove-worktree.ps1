#!/usr/bin/env pwsh
# remove-worktree.ps1 - safely remove a git worktree, cutting the node_modules junction FIRST.
#
# Why: a worktree's frontend/node_modules and miniapp/node_modules are Windows JUNCTIONs
#   pointing at the MAIN worktree's node_modules (see link-node-modules.ps1, N-132). A plain
#   `git worktree remove` / rm -rf follows that junction and DELETES THE TARGET's contents
#   (main node_modules emptied 137 -> 0, troubleshooting T-110). This script cuts the
#   junction LINK ONLY (target preserved) before removing the worktree, so the main repo
#   keeps its dependencies.
#
# Guards (refuse with exit 3): non-existent path, not a worktree root, the MAIN worktree,
#   a path not registered as a worktree of this repo, or a current directory inside the
#   target (you cannot delete the folder your shell stands in).
#
# After removal it also fast-forwards the MAIN worktree's main branch (git pull), so the
# local main catches up to the merge that just landed on origin. This is best-effort and
# only runs when the main worktree is idle on main and clean (see step 10); -NoPull skips it.
#
# Usage:
#   powershell -File .claude/scripts/remove-worktree.ps1 <worktree-path>
#   ... -DryRun       show what would happen, change nothing
#   ... -Force        pass --force to git worktree remove (dirty/untracked worktree)
#   ... -KeepBranch   do not delete the local branch after removing
#   ... -NoPull       do not fast-forward the main worktree's main after removal
#
# Run this from OUTSIDE the target worktree (e.g. the main worktree).
# Exit: 0 ok, 2 usage, 3 guard violation, 1 git failure.
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Path,
  [switch]$DryRun,
  [switch]$Force,
  [switch]$KeepBranch,
  [switch]$NoPull
)

# git writes to stderr on normal "not a repo" probes; under a caller's
# $ErrorActionPreference='Stop' that native stderr is turned into a terminating
# error (N-006 / T-004). Force Continue in our own scope so our explicit guards
# (not PowerShell exceptions) decide control flow. Caller's preference is restored
# automatically when this child-scope script returns.
$ErrorActionPreference = 'Continue'

# node_modules dirs that link-node-modules.ps1 junctions into a worktree - all must be cut.
# shortcut: 'miniapp' stays to cut old junctions in worktrees made before the 2026-12 folder removal - drop it once no worktree in `git worktree list` has miniapp\node_modules
$NodeModulesDirs = @('frontend', 'miniapp')

function info($m) { Write-Host "[remove-worktree] $m" }
function fail($m, $code) { Write-Host "[remove-worktree] ERROR: $m"; exit $code }

$norm = { param($p) ($p -replace '/', '\').TrimEnd('\') }

# 1. target path must exist
if (-not (Test-Path $Path)) { fail "path not found: $Path" 3 }
$abs = & $norm (Resolve-Path $Path).Path

# 2. must be a git worktree ROOT (not just any folder, not a subdir)
$top = (git -C $abs rev-parse --show-toplevel 2>$null)
if (-not $top) { fail "not inside a git repo: $abs" 3 }
$topNorm = & $norm (Resolve-Path $top).Path
if ($topNorm -ine $abs) { fail "path is not a worktree root (repo top = $topNorm)" 3 }

# 3. locate the main worktree; refuse to remove it
$commonDir = (git -C $abs rev-parse --path-format=absolute --git-common-dir 2>$null)
if (-not $commonDir) { fail "cannot resolve git-common-dir for: $abs" 3 }
$mainDir = & $norm (Resolve-Path (Split-Path -Parent $commonDir)).Path
if ($abs -ieq $mainDir) { fail "refusing to remove the MAIN worktree: $abs" 3 }

# 4. confirm $abs is a registered worktree of this repo
$isRegistered = $false
foreach ($line in (git -C $mainDir worktree list --porcelain 2>$null)) {
  if ($line -like 'worktree *') {
    $wp = ($line -replace '^worktree ', '')
    $wpResolved = (Resolve-Path $wp -ErrorAction SilentlyContinue)
    if ($wpResolved -and ((& $norm $wpResolved.Path) -ieq $abs)) { $isRegistered = $true }
  }
}
if (-not $isRegistered) { fail "not a registered worktree of this repo: $abs" 3 }

# 5. cwd guard: cannot remove the folder the current shell stands in (or under)
$cwd = & $norm (Get-Location).Path
if ($cwd -ieq $abs -or $cwd.ToLower().StartsWith(($abs.ToLower() + '\'))) {
  fail "current directory is inside the target; run from elsewhere (e.g. the main worktree): $abs" 3
}

# 6. remember the branch (for optional deletion after removal)
$branch = (git -C $abs rev-parse --abbrev-ref HEAD 2>$null)

# 7. cut every node_modules junction FIRST (link only -> target preserved)
foreach ($d in $NodeModulesDirs) {
  $nm = Join-Path $abs "$d\node_modules"
  if (-not (Test-Path $nm)) { continue }
  $item = Get-Item $nm -Force
  if ($item.LinkType -eq 'Junction') {
    info "junction at $d/node_modules -> $($item.Target)"
    if ($DryRun) { info "(dry-run) would cut junction link (target preserved)" }
    else { [IO.Directory]::Delete($nm); info "junction cut (link only; target preserved)" }
  }
  else {
    info "$d/node_modules is a real folder (not a junction) - left for git to handle"
  }
}

# 8. remove the worktree
if ($DryRun) {
  $msg = "(dry-run) would run: git worktree remove `"$abs`""
  if ($Force) { $msg += ' --force' }
  info $msg
}
else {
  $rmArgs = @('-C', $mainDir, 'worktree', 'remove', $abs)
  if ($Force) { $rmArgs += '--force' }
  git @rmArgs
  if ($LASTEXITCODE -ne 0) {
    fail "git worktree remove failed (worktree has changes? retry with -Force): $abs" 1
  }
  info "worktree removed: $abs"
}

# 9. delete the local branch (optional, safe -d only)
if (-not $KeepBranch -and $branch -and $branch -ne 'HEAD') {
  if ($DryRun) { info "(dry-run) would delete local branch (if merged): $branch" }
  else {
    git -C $mainDir branch -d $branch 2>$null
    if ($LASTEXITCODE -ne 0) {
      info "branch '$branch' not fully merged - kept (use 'git branch -D $branch' to force)"
    }
    else { info "local branch deleted: $branch" }
  }
}

# 10. refresh the MAIN worktree's main branch (best-effort; never disrupt active work).
#     After a merged worktree is removed, the local main is usually behind origin/main
#     (the merge landed on the remote). Bring it current - but only when the main worktree
#     is idle on main and clean, and only via fast-forward. Any failure here is non-fatal:
#     the removal (this script's real job) already succeeded.
if (-not $NoPull) {
  if ($DryRun) {
    info "(dry-run) would fast-forward main worktree's main (if on main + clean + upstream): $mainDir"
  }
  else {
    $mb = (git -C $mainDir rev-parse --abbrev-ref HEAD 2>$null)
    git -C $mainDir diff --quiet 2>$null;          $treeDirty = ($LASTEXITCODE -ne 0)
    git -C $mainDir diff --cached --quiet 2>$null;  if ($LASTEXITCODE -ne 0) { $treeDirty = $true }
    git -C $mainDir rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>$null | Out-Null
    $hasUpstream = ($LASTEXITCODE -eq 0)
    if ($mb -notin @('main', 'master')) {
      info "main worktree is on '$mb' (not main) - skipping refresh (won't switch branches)"
    }
    elseif ($treeDirty) {
      info "main worktree has uncommitted changes - skipping refresh (won't pull over your edits)"
    }
    elseif (-not $hasUpstream) {
      info "main worktree's '$mb' has no upstream - skipping refresh (offline/local-only)"
    }
    else {
      $before = (git -C $mainDir rev-parse --short HEAD 2>$null)
      git -C $mainDir pull --ff-only 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) {
        $after = (git -C $mainDir rev-parse --short HEAD 2>$null)
        if ($before -eq $after) { info "main already up to date ($after)" }
        else { info "main refreshed (fast-forward): $before..$after" }
      }
      else {
        info "main pull skipped (diverged or offline) - left as-is; run 'git pull' manually"
      }
    }
  }
}

if ($DryRun) { info "dry-run complete (no changes)." } else { info "done." }
exit 0
