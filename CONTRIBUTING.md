# Contributing to UGO

Thanks for helping. A few rules keep the project small and easy to read.

## Before you start

- For anything larger than a small fix, open an issue first and describe the problem.
- Keep pull requests focused: one change, with the tests that prove it.

## Setup

```sh
make install
make run
```

## Checks

Run everything before opening a pull request:

```sh
make test   # pytest, ruff, web tests and build
```

## Code style

- Small modules, one responsibility each. Helpers live next to the code they serve.
- Comments explain *why*, never *what*. No commented-out code.
- No compatibility layers for formats or engines UGO no longer supports.
- User-facing text is Italian and uses the formal *Lei*.

## Voices and media

Do not add voices, portraits or music of real people, or recordings you do not have the
right to redistribute. Voice references must come from someone who agreed to be cloned.

## License

By contributing you agree that your contribution is released under the [MIT License](LICENSE).
