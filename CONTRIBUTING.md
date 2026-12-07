# Contributing to the Network of Terms

First off, thank you for taking the time to contribute!

## Committing changes

This repository follows [Semantic Versioning](https://semver.org). Tags and [releases](/releases) are
[created automatically](.github/workflows/release.yml) based on commit messages. So please make sure to follow
the [Conventional Commits specification](https://www.conventionalcommits.org/en/v1.0.0/#summary) when committing
changes.

The packages published to npm have the placeholder version `0.0.0-development` in their `package.json`. Their
current version is the latest git tag, and the release workflow writes the new version only into the published package.
Nx Release by default commits new versions back to the repository, but we follow how Nx releases
[its own packages](https://github.com/nrwl/nx/blob/master/nx.json) instead: without a release commit. A release commit
changes the lockfile, which makes Nx treat every project as affected in the next run and so release all Docker apps
each time.

## Adding a terminology source

Please see the [catalog package](packages/catalog/).
