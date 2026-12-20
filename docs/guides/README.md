# Converting PDF Manuals to Markdown

The PDF manuals in the `pdf/` subfolder can be converted to Markdown using [markitdown](https://github.com/microsoft/markitdown) and [uv](https://docs.astral.sh/uv/).

## Prerequisites

- Install [uv](https://docs.astral.sh/uv/):

  ```sh
  curl -LsSf https://astral.sh/uv/install.sh | sh
  ```

- Python is provided automatically by uv — no separate Python or `venv` needed.

## Converting

Single file:

```sh
uvx markitdown pdf/DBP41-EN_MAN.pdf | tr -d '\f' > DBP41-EN_MAN.md
```

All PDFs in the `pdf/` folder:

```sh
for pdf in pdf/*.pdf; do uvx markitdown "$pdf" | tr -d '\f' > "$(basename "${pdf%.pdf}").md"; done
```

`uvx` runs markitdown in a temporary environment and caches dependencies — no manual `venv` or `pip install` is needed. `tr -d '\f'` strips form-feed characters (page breaks) that PDF extraction may leave in the output. The generated `.md` files are versioned in Git alongside the PDFs.
