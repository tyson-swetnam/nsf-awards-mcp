#!/usr/bin/env bash
# Check the docs/ OKF bundle the way .github/workflows/pages.yml does.
#
#   scripts/check-docs.sh            validate the bundle (needs python3 + PyYAML)
#   scripts/check-docs.sh --build    also build the site with GitHub Pages' Jekyll
#                                    image into _site/ (needs Docker)
#
# The OKF reference validator is fetched from the spec repository at the same
# pinned commit that CI uses, and cached under ${TMPDIR:-/tmp}.
set -euo pipefail

cd "$(dirname "$0")/.."

OKF_REF=$(sed -n 's/^  OKF_REF: *//p' .github/workflows/pages.yml)
JEKYLL_IMAGE=ghcr.io/actions/jekyll-build-pages:v1.0.13
VALIDATOR="${TMPDIR:-/tmp}/okf-validate-${OKF_REF:0:12}.py"

if [ ! -s "$VALIDATOR" ]; then
  curl -fsSL "https://raw.githubusercontent.com/open-knowledge-format/open-knowledge-format/${OKF_REF}/skills/okf-generate/scripts/validate.py" \
    -o "$VALIDATOR"
fi

echo "== OKF validation (validator @ ${OKF_REF:0:12})"
python3 "$VALIDATOR" docs --strict

echo "== Liquid syntax check"
if grep -rnE '\{\{|\{%' docs --include='*.md'; then
  echo "Liquid syntax found in docs/*.md; Jekyll would execute it" >&2
  exit 1
fi
echo "none found"

if [ "${1:-}" = "--build" ]; then
  echo "== Jekyll build ($JEKYLL_IMAGE)"
  rm -rf _site
  docker run --rm \
    -v "$PWD:/github/workspace" \
    -e GITHUB_WORKSPACE=/github/workspace \
    -e INPUT_SOURCE=docs \
    -e INPUT_DESTINATION=_site \
    -e INPUT_VERBOSE=false \
    -e INPUT_TOKEN= \
    -e GITHUB_REPOSITORY=tyson-swetnam/nsf-awards-mcp \
    -e GITHUB_API_URL=https://api.github.com \
    "$JEKYLL_IMAGE"

  echo "== Rendered link check"
  if grep -rnoE 'href="[^"#:]*\.md(#[^"]*)?"' _site --include='*.html'; then
    echo "Links to missing .md files in the built site" >&2
    exit 1
  fi
  echo "ok: site built in _site/"
fi
