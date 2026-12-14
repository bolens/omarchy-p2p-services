# Contributing

[Documentation](DOCUMENTATION.md)

Thanks for helping improve P2P Services. Keep changes focused, local-first, and
consistent with Omarchy Shell conventions.

The [website guide](https://bolens.github.io/omarchy-p2p-services/#guide) is the
canonical home for user behavior. Update it with user-visible changes and link
to it from repository docs instead of duplicating operational guidance.

## Development

Clone the repository and install the checkout through Omarchy when testing live
integration. Do not test control or removal behavior against services whose
configuration you cannot restore.

Run `npm test` for the full CI gate in an isolated headless container (rootless
Podman or Docker), and `npm run hooks:install` once after cloning. The
pre-commit hook validates the staged release payload and runs the portable
suite; set `PLUGIN_PREPUSH_HEADLESS=1` to run the full gate before each push.
Session, live-system and service-control checks remain explicit.

Run the validation matrix in [TESTING.md](TESTING.md). Add tests for behavior,
parsing, process handling, privacy, and privilege boundaries. Never include
credentials, private endpoints, usernames, paths, or unredacted diagnostics.

Open a pull request that explains the problem, chosen behavior, and validation.
Discuss large interface or security changes in an issue first. See
[ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), and
[RELEASING.md](RELEASING.md) before changing their respective contracts.

## Reproducible tools

Use the [development environment guide](docs/development-environments.md) for devenv and local Docker, Podman, or Apple container validation. Desktop integration remains an explicit host check.

## Devcontainer

See [the devcontainer guide](.devcontainer/README.md) for the repository toolchain,
setup, checks and platform limits.
