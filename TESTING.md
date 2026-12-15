# Testing

[Documentation](DOCUMENTATION.md)

## Full local suite

```sh
npm test
```

In an ordinary checkout `npm test` (`tests/run_all.sh`) runs `scripts/test-headless`,
which executes the Woodpecker `plugin` pipeline in its pinned container with
rootless Podman (or Docker): an owned headless labwc compositor, no network
during validation, and no host display, audio, D-Bus or runtime socket. Nothing
is drawn on, or attached to, your desktop. Inside that container it runs focused Python catalog/registry, snapshot, action, package, settings
storage, network validation, metrics parsing, cache, backup, cross-process
contention, filesystem-failure, and integration tests. It then runs JavaScript
model and contract tests, Python compile checks, QML lint and formatting checks,
and `omarchy plugin validate`.
It also enforces security boundaries, release metadata, local documentation
links, preview presence, and GitHub issue-form structure.

It then runs every canonical QML runtime harness through the owned fixture.

- `npm run test:portable` (`tests/run_all.sh --portable`) runs the Python,
  JavaScript, policy and issue-form checks only, without Qt, `omarchy plugin
  validate` or a desktop. The git hooks use this mode.
- `npm run test:headless -- all` adds the `repository` and `site` pipelines;
  `devenv` and `compatibility` are also selectable.
- `P2P_RUNTIME_TESTS=always` additionally runs the session harnesses on the
  current Wayland display. They are visible there; the default is `never`, and
  `auto` is accepted as `never`. Nothing is auto-detected from the desktop. The
  container cannot see your display, so this needs prepared imports:
  `P2P_RUNTIME_TESTS=always bash scripts/with-qml-imports.sh "$OMARCHY_PATH/shell" npm test`.

If rootless Podman reports an invalid pause-process state, run
`podman system migrate` once.

Integration coverage is grouped by discovery, control, backups, and
settings/cache. Static QML ownership contracts live in `contracts.test.js`.

The Qt 6 Quickshell runtime harnesses can also be run directly, visibly, from a
graphical Omarchy session:

```sh
tests/run_qml_runtime.sh
```

Harness sources live under `tests/qml/`; the runner links them beside the
production components in an isolated temporary directory before launch. The
harnesses exercise real QML component behavior, process integration,
settings persistence, refresh and watcher lifecycles, user interaction,
privacy boundaries, native QML list delivery, and plugin-load smoke paths. `tests/run_qml_runtime.sh` is
the canonical harness inventory; adding or removing a runtime test there avoids
maintaining a second enumerated list in documentation. Headless validation
reports an explicit skip instead of implying runtime behavior was exercised.

`scripts/lint-qml` stages the same component and JavaScript import layout for
static validation. It loads the local, Commons and Ui qmldirs explicitly because
their module URIs differ from the source directory layout. Qt's `-i` option
replaces implicit local qmldir discovery, so all three contexts are required.

The required CI checks use Omarchy v4.0.1. The weekly Woodpecker `compatibility`
pipeline runs the behavior, qmlformat, strict QML import and plugin archive
checks against v4.0.1 and the current `quattro` branch, each with that
revision's own validator. The canary prepares `quattro` without the reviewed
source pins (`prepare-qml-imports.py --canary`), so it reports real upstream
drift; a canary failure does not fail the pipeline. Repository CI also runs Actionlint, link checks,
and a Lighthouse audit that requires an accessibility score of 1.00.

## Clean archive validation

Before release, validate exactly what Git will publish:

```sh
validation_dir=$(mktemp -d)
git archive HEAD | tar -x -C "$validation_dir"
omarchy plugin validate "$validation_dir"
```

After control, discovery, settings, or layout changes, install the checkout,
restart Omarchy Shell, inspect its logs, and exercise only actions that can be
safely reversed. Keep private mode enabled when collecting report material.
Run `npm run verify:live` for read-only IPC discovery, payload, version, and
invalid-input checks against an installed plugin.

## Restricted Docker discovery

`tests/restricted_discovery_test.py` isolates all Docker, sudo, socket, and
installer boundaries. It checks secret omission, canonical aliases, fixed GET
requests, payload/time bounds, observation-only controls, and unchanged direct
runtime discovery. No privileged command or live container is controlled by tests.

After an explicitly authorized helper installation, verify root ownership and
modes, a successful no-argument invocation, rejection of extra arguments, and a
privacy-filtered live status scan. A helper exit status of 1 means unavailable
Docker data; 2 means invalid invocation. This verification is read-only.

## Authorized Docker controls

`tests/authorized_controls_test.py` simulates every mutation and covers policy,
per-service allowlists, full target preflight, stale identities, partial failure,
cancellation, root serialization and the caller pidfd guard. QML harnesses exercise
authorization progress, controls and restricted logs/configuration. Tests never
invoke a real control helper or change a live container.

After installation, use `pkaction` to inspect the exact policy and `pkcheck`
without interaction before and after a validation-only `--check` request to prove
authorization is not retained. A non-interactive challenge returns status 2 and
the `auth_admin` decision detail; status 0 would mean authorization is already
granted. Identify the checked subject by PID, process start time, and UID. `--check restart SERVICE FULL_CONTAINER_ID` requires
native authentication but sends only inspect requests. Real start/stop/restart
smoke tests require explicit authorization to disrupt a named live service.

## Refreshing screenshots

Capture the real live panel, settings examples, bar widget, and marketplace
preview on an empty workspace:

```sh
scripts/capture-screenshots --monitor DP-1 --workspace 10
```

Use `--verify` to exercise capture and restoration without publishing assets,
and `--report FILE` to write a machine-readable result. Screenshot publication
is transactional: incomplete updates roll back, while recovery helpers retain
and prune interrupted state safely.

The script snapshots the existing configuration, forces `privacyFilter: true`
in both durable and shell settings, reconciles and verifies the private state,
captures tightly cropped images, strips PNG metadata, and restores the exact
prior settings and workspace. It refuses to capture if either privacy check
fails. Review every image before committing it as an additional safeguard.

## Plugin suite policy

Run the shared policy checker from the P2P Services checkout to compare all
four sibling repositories:

```sh
scripts/check-plugin-suite
```

Pass one or more repository paths to check a smaller set. The canonical test
runner checks the current repository automatically.
It also checks the shared CI contract: the vendored step reader and drift check,
tagged `.woodpecker` image pins, the canary's unreviewed import preparation, and
one shared tooling revision across every checked repository.

## Woodpecker plugin validation

[Woodpecker](https://woodpecker.bolens.dev/repos) runs the plugin archive,
ShellCheck, behavior, strict QML controls and complete canonical headless runtime
suite on pull requests and pushes to `main`. Its pinned toolchain and v4.0.1
imports also serve retained GitHub callers. Preparation runs
`bash scripts/woodpecker-plugin.sh --prepare` to fetch only immutable public
imports. Preparation fetches the pinned Omarchy revision with a blob-filtered
cone checkout of the complete `shell` and `bin` trees. It verifies the required
objects and working files before offline validation. Lazy fetching is disabled
during that validation. The required `--offline` phase runs as container user
10042 with networking disabled. The image supplies the Qt toolchain and plugin
test tools. Neither phase receives publishing secrets.

The required plugin check is `ci/woodpecker/pr/plugin`. Pull requests and
`main` are validated only by Woodpecker. The hosted `ci.yml` is a reusable
release gate: signed releases call it with `release_validation: true` before
publication. Pages, signed release publication, Spec Kit update proposals,
labels and maintainer assignment keep their GitHub workflows, because they need
GitHub tokens. Native success does not prove live desktop behavior. No release
is created by validation CI.

The `devenv` pipeline runs `devenv test` in the pinned Nix image on every pull
request and push to `main`, returning early when no environment input changed
so the required status always reports. macOS devenv and the Docker development
and editor images need macOS or a Docker daemon, which the unprivileged native
agents lack; the non-required `Development environment (hosted platforms)`
workflow keeps those. Review native workflow image pins monthly and after
security releases; Dependabot's Dockerfile coverage does not discover
`.woodpecker/` image references.

## Woodpecker site accessibility

The native `site` workflow builds the existing Pages payload, runs its structure
tests, then runs `node scripts/audit-site.mjs` in the pinned official
Puppeteer/Chrome image. It requires an accessibility score exactly 1. The helper
awaits its own loopback HTTP listener and Chrome DevTools readiness, uses ephemeral
ports, and closes only its owned browser, profile, and server. It receives no
secrets or extra host capabilities.

Require `ci/woodpecker/pr/site` alongside the other native checks. The hosted
release gate retains its own browser audit. Forks still require native approval
and receive no publishing secrets. Review the browser-image digest pin alongside
the other native image pins; Dependabot does not update Woodpecker YAML.

## Strict QML import preparation

Inside the qualified CI toolchain, use the same preparation entry point as the
native and retained hosted gates:

```sh
bash scripts/with-qml-imports.sh "$OMARCHY_PATH/shell" bash tests/run_all.sh
```

Use the clean `shell` subtree from Omarchy commit
`13f18b2cb7286fb54f87daf571a031aa6af3d8f0`. The source profile checks every one of
its 175 files, including Git blob hashes and executable modes, before copying it
into an owned temporary directory. It backports the upstream
[`b83d3df` palette qualification](https://github.com/omacom/omarchy/commit/b83d3df0840504299d3099ebf391eb8110527edd)
and gives the eleven existing anonymous token objects named component types.
Every field body and readonly slot is preserved. The installed shell is unchanged.
Unknown source contents fail preparation. Only the compatibility canary uses
`--canary`, which skips the source pins and palette backport, still names the
token groups, and marks its receipt `"reviewed": false`.

The tooling helper verifies the exact Quickshell/Qt package versions and all 72
Quickshell import files. Its private metadata copy resolves source-backed core
Margins, PopupAnchor, ObjectModel and flag typedefs. It also marks only the exact
PanelWindowInterface declaration creatable for tooling: the pinned
[interface fallback](https://github.com/quickshell-mirror/quickshell/blob/4f508be500dea6e5732cc3d50382a0048b17e7b1/src/window/panelinterface.hpp)
is replaced at runtime by the concrete PanelWindow backend registered by the
[Wayland plugin](https://github.com/quickshell-mirror/quickshell/blob/4f508be500dea6e5732cc3d50382a0048b17e7b1/src/wayland/init.cpp).
This corrects [upstream tooling issue543](https://github.com/quickshell-mirror/quickshell/issues/543)
in the private, hash-verified copy without disabling the uncreatable-type check
or changing installed metadata.
`QML_TOOLING_IMPORT_ROOT` selects that copy first with `qmllint --bare` and explicit
system imports. Runtime engines use the real installed package metadata.

The policy rejects warnings. Real-linter controls must accept a supported nested
font field and reject an invalid property, nested field and type with the expected
diagnostic. A successful subprocess with the wrong diagnostic does not pass.
Preparation, source lint and these controls are separate from the explicit QML
runtime suite; a static pass does not prove live desktop behavior. Run runtime
harnesses only with owned HOME/XDG roots and an isolated display appropriate to
the harnesses. Window tests require a real layer-shell compositor, not the
offscreen backend. See the QML warning validation feature's
[acceptance plan](specs/005-qml-warning-validation/plan.md).

If Qt 6.12 `qmllint` fails with empty text output, repeat its exact command with
`--json -` to read the structured diagnostics. Keep the same inputs, policy and
import arguments. Loop-analysis diagnostics can remain in the structured result
when Qt's text output is empty; an empty log never overrides a failing exit code.
Acceptance requires the complete target inventory and zero structured diagnostics.

## Required native QML validation

Woodpecker prepares only the immutable public Omarchy source in its first step.
The required plugin step then runs as container user 10042 with networking
disabled. It validates the source and tooling profiles, portable checks, strict
QML lint and real invalid controls before running every harness registered in
`tests/run_qml_runtime.sh` through `scripts/qml-runtime-fixture.py`. Optional
desktop-test selection variables do not skip this owned runtime gate.

Woodpecker 3.x reads `network_mode: none` as a direct step field; placing it
under `backend_options.docker` is ignored by the agent. Docker backend options
retain the ordinary `10042:10042` user. The server must accept the legacy
step-level field in its workflow schema. Verify the actual plugin container has
`HostConfig.NetworkMode=none` and no attached workflow network before claiming
offline acceptance; YAML lint and source assertions alone do not prove this.
Preparation and cloning retain their network access and public immutable inputs.

The fixture uses private HOME/XDG roots, canonical default typography and the
packaged font resolver. Window tests use a software headless compositor; Privacy
tests also use an isolated PipeWire registry without hardware nodes. Protocol
roundtrips establish readiness. Existing harness deadlines and natural exits
remain required; Privacy shutdown also checks the owned configuration is absent.
No host display, audio socket, device, Docker socket or privilege is required.

Each result retains its raw output in CI logs. Only exact, source-bound warnings
from explicitly asserted negative tests may pass; additional Qt, binding, type
or deprecation warnings fail. The palette contract checks all 87 declared token
fields plus eleven inherited object names, stable identities, readonly owners,
permitted child writes and reactive restoration. A missing harness, marker or
cleanup result fails validation.

## IPC monitor lifecycle and geometry fixtures

The real IPC transport case creates two widgets in reverse focus order around
one production Service-owned hub. It checks typed replies, rejected requests,
missing/foreign/conflicting focus without actions, focus changes, real member
destruction and the unchanged handler identity. The owned helper audit requires
exactly two settings reconciliations and two event reads, all accepted.

Filter and message geometry fixtures use owned layer-shell panels with keyboard
focus disabled. Actual window frames gate layout assertions after changes; they
do not activate an editable focus or change the four-second case deadlines.
These are geometry tests. Physical desktop keyboard interaction remains separate.

## Native repository checks

The credential-free `repository` workflow adds the existing shared Source lint,
workflow security, changelog, HTML/XML and documentation-link policies on each
PR, main push and manual native run. It builds/tests the site for link discovery;
the separate `site` workflow retains the actual Lighthouse accessibility audit.
Privacy-specific issue-form, release metadata and docs checks remain mandatory
where applicable. Run `bash scripts/woodpecker-repository.sh` in the documented
Linux tooling container to reproduce the public-tool bootstrap and checks.

The GitHub Source lint, Changelog, Spec Kit validation and compatibility
workflows are retired in favor of these pipelines. Protected `main` requires
`ci/woodpecker/pr/plugin`, `ci/woodpecker/pr/site`,
`ci/woodpecker/pr/repository` and `ci/woodpecker/pr/devenv`. Preserve `ci.yml`'s
reusable release-validation interface and all release and Pages deployment
boundaries.

### Native workflow groups and local commands

| Workflow | Group | Local entrypoint | PR status |
|---|---|---|---|
| `plugin.yml` | Portable plugin, strict Qt/QML and owned runtime/IPC | `scripts/woodpecker-plugin.sh --prepare` then `--offline` in its qualified container | `ci/woodpecker/pr/plugin` |
| `site.yml` | Site build/test and real accessibility browser audit | `npm run build:site`, `npm run test:site`, `node scripts/audit-site.mjs` in its qualified browser container | `ci/woodpecker/pr/site` |
| `repository.yml` | Source/workflow policy, Spec Kit and document integrity | `scripts/woodpecker-repository.sh --policy` and `--documents`; default `--all` runs both | `ci/woodpecker/pr/repository` |
| `devenv.yml` | Native devenv shell | `scripts/woodpecker-devenv.sh` in the pinned Nix image | `ci/woodpecker/pr/devenv` |
| `compatibility.yml` | Omarchy v4.0.1 and `quattro` canary (cron `compatibility`, manual) | `scripts/woodpecker-compatibility.sh <ref>` | none (scheduled) |

`scripts/test-headless [PIPELINE|all]` runs these steps locally: it reads each
step's image, commands, environment, user, network and failure policy from
`.woodpecker/*.yml` with `scripts/woodpecker-steps.py`, so it cannot drift from
CI. `all` runs every pipeline that reports on pull requests. The `devenv` step
adds `backend/` and `p2p-control` to the shared input paths with `DEVENV_INPUTS`.

The shared CI files (`test-headless`, the step reader, the compatibility and
devenv scripts, and QML import preparation) are vendored from
[bolens/.github `omarchy-plugin/`](https://github.com/bolens/.github/blob/65a002e76991d70133cfa26b27139b1f19c81113/docs/omarchy-plugin-ci.md).
The repository pipeline fails if a copy differs from the pinned tooling
revision; change them there, never here. Tagged `.woodpecker` image pins are
refreshed weekly by the `Woodpecker images` workflow; the qualified
`omarchy-plugin-ci` image is digest-only and changes only by qualification.

Workflow filenames own status identity; descriptive kebab-case step names group
checks within each workflow. The new repository group publishes no artifacts or
releases. Existing plugin/site status aliases and separate GitHub release/Pages
authorities stay unchanged. Run local commands from the repository root.

## Runner scheduling

The four required Woodpecker checks share two concurrent slots per repository.
On pull requests, plugin and site steps skip work only for recognized unrelated
paths. Mixed, missing or invalid file lists run the gate. Repository policy
always runs. The pinned Harbor layers seed devenv and policy wheels without
sharing writable directories. GitHub selects the remaining Docker and macOS
matrix directly by path. Manual runs exercise both platforms.

## Native platform qualification

Intel mac01 runs the repository's repo-check script and environment with
a hash-pinned Darwin 26.05 Nixpkgs input. The locked rolling package set
and devenv CLI exclude Intel Darwin. GitHub tests the exact locked environment
on Apple Silicon. Docker builds use the dedicated disposable build01 guest.
Both native workflows run on main pushes. For review builds, promote a
reviewed head to its immutable packaging branch. Docker runs on that push.
Dispatch only macos with MAC01_QUALIFY=1 on the same branch for Intel tests.
No direct PR event targets a local runner.
