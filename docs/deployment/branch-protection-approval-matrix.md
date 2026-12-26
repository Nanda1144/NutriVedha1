# GitHub Branch Protection and Approval Matrix

**Repository:** `Nanda1144/NutriVedha1`  
**Verified:** 26 December 2026 via unauthenticated GitHub REST API  
**Scope:** Read-only verification; no branch protection, ruleset, or repository settings were changed.

## 1. Active rulesets

| Ruleset | ID | Target | Enforcement | Required approvals | Merge methods |
|---|---|---|---|---|---|
| Develop branch protection | `27916281` | `refs/heads/develop` | Active | 1 | Merge, squash, rebase |
| Production branch protection | `29796902` | `refs/heads/main` | Active | 2 | Merge, squash, rebase |

Both rulesets include these rules:

- Deletion blocked.
- Force push / non-fast-forward updates blocked.
- Pull request required before merging.
- Stale approving reviews dismissed when new commits are pushed.
- Extra approval required for unattributed changes.
- No specific required reviewers configured.
- No code-owner review required.
- No last-push approval required.
- No required review-thread resolution.
- No required status checks or required deployments are configured in the active rulesets.
- No signed-commit requirement is configured in the active rulesets.

## 2. Branch matrix

| Branch | Protected | Ruleset / approval gate | Required approvals |
|---|---|---|---|
| `main` | Yes | Production branch protection `29796902` | 2 |
| `develop` | Yes | Develop branch protection `27916281` | 1 |
| `feat/member1-identity-gateway-user` | No | Feature branch; protected through PR into protected branches | None on branch itself |
| `feat/member2-clinical-provider` | No | Feature branch; protected through PR into protected branches | None on branch itself |
| `feat/member3-fitness-commerce` | No | Feature branch; protected through PR into protected branches | None on branch itself |
| `feat/member4-admin-ops` | No | Feature branch; protected through PR into protected branches | None on branch itself |
| `member4-work` | No | Unprotected branch | None |

## 3. Verification notes and caveats

- The branch list API reports `protected: true` for `main` and `develop`; both map to active rulesets above.
- GitHub's legacy branch-protection endpoint (`/branches/{branch}/protection`) can report `protected: false` or 404 when rulesets are used instead of classic branch protection. Treat the active rulesets as the authoritative controls for these branches.
- The public ruleset API response does not show `bypass_actors`. Repository administrators must confirm in GitHub Settings → Rules → Rulesets that no unintended organization, team, app, or repository-admin bypass permits merges without satisfying the required approvals.
- Because `main` requires two approvals, a production PR needs two approving reviewers other than its author under GitHub's default review rules. Confirm the collaborator roster has enough eligible reviewers before release.
- Because no required status checks are configured in the rulesets, automated build/test/audit gates are not technically enforced by GitHub at merge time. Add required checks or enforce them manually in the release process.

## 4. Recommended release workflow

1. Push feature work to a feature branch and open a PR to `develop`; obtain at least one approval and pass backend build/tests, frontend builds, and dependency audit.
2. Merge `develop` into `main` through a separate release PR; obtain at least two approvals.
3. Do not force-push or delete `develop` or `main`; both are blocked by active rulesets.
4. Obtain a second approval after any new push that dismisses stale reviews.
5. Before production approval, confirm ruleset bypass actors and status-check requirements in the repository UI.
