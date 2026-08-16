# Design

## DES-001: GIT_ASKPASS credential injection (`skill-installer-utils.ts`)

New module-internal helper:

```ts
interface GithubCloneAuth {
  args: string[];            // ["-c", "credential.helper="]
  env: NodeJS.ProcessEnv;    // GIT_ASKPASS, GIT_TERMINAL_PROMPT,
                             // CLONE_GIT_USERNAME, CLONE_GIT_TOKEN
  cleanup(): Promise<void>;
}
async function createGithubCloneAuth(url: string): Promise<GithubCloneAuth | null>
```

- Token source: `readGithubTokenSetting(initDatabase())` wrapped in
  try/catch (DB unavailable → no injection). Reuses the canonical token
  reader hook and the existing `\r\n\x00-x1f` validation.
- Host gate: parsed URL hostname must equal `github.com` (lowercase) and
  protocol `https:`. Everything else returns null.
- Askpass script (static, no secrets):

  ```sh
  #!/bin/sh
  case "$1" in
    Username*) printf '%s\n' "$CLONE_GIT_USERNAME" ;;
    Password*) printf '%s\n' "$CLONE_GIT_TOKEN" ;;
    *) exit 1 ;;
  esac
  ```

  written to `<mkdtemp 0700>/askpass.sh`, mode 0700, answers from env so
  the token never touches disk or argv.
- `gitClone`/`gitListRemoteBranches` prepend `auth.args` to the git argv
  and pass `env: { ...process.env, ...auth.env }` to spawn. Cleanup runs
  from the `close` handler (fires on success, failure, and post-kill) and
  defensively from the timeout `failWith` path; it is idempotent
  (`fs.rm recursive force` + catch).
- Why ASKPASS over URL embedding: URL embedding (`x-access-token:t@host`)
  leaks the token into `ps` argv and the cloned `.git/config`; env vars are
  per-process private on macOS and askpass keeps the URL clean so the
  existing `sanitizeSkillPackageSourceUrl` diagnostics stay accurate.

## DES-002: Copy updates

- `settings.githubTokenDesc`: add that the token also authenticates private
  Skill repository imports via git clone (environment-only delivery).
- `settings.githubTokenScopeHint`: private repositories need classic `repo`
  scope or fine-grained Contents read-only; public-only usage still works
  with no scope.
- `skill.remoteStoreInvalidRepoHint`: mention private repos appear as
  not-found without a token / with insufficient scope.

## Affected Modules

| Module | Change |
| --- | --- |
| `apps/desktop/src/main/services/skill-installer-utils.ts` | auth helper + wiring in `gitClone`, `gitListRemoteBranches` |
| `apps/desktop/src/renderer/i18n/locales/*.json` (7) | 3 copy strings updated |

## Trade-offs / Risks

- Disabling credential helpers during injected clones changes behavior for
  users who relied on osxkeychain-stored GitHub credentials; the PAT
  setting becomes the single documented path, which is deterministic in
  GUI launches (keychain prompts cannot be answered from the spawned git).
- GUI SSH launches remain unauthenticated (no SSH_AUTH_SOCK) — documented
  as-is; HTTPS + PAT is the supported private-repo path.

## Verification

- TEST-001: injection behavior — argv contains `-c credential.helper=`,
  env contains `GIT_ASKPASS`/token vars, script executable and answering
  Username/Password from env, cleanup removes the temp dir on success and
  failure, token absent from argv and diagnostics.
- TEST-002: unchanged behavior — no token / non-github host / SSH URL
  produce identical spawn argv and no injected env keys.
- TEST-003: locale keys present and updated in all 7 locales.
