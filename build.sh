#!/usr/bin/env bash
# Builds the site into public/. Wrangler runs this before every deploy
# (see "build" in wrangler.jsonc), including Cloudflare Workers Builds.
set -euo pipefail

HUGO_VERSION="0.162.1"   # matches the version the committed public/ was built with

# the PaperMod theme is a git submodule
if [ -f .gitmodules ]; then
  git submodule update --init --recursive
fi

# use a pinned Hugo Extended so local and Cloudflare builds match
HUGO_DIR="${HOME}/.cache/hugo-bin/${HUGO_VERSION}"
HUGO="${HUGO_DIR}/hugo"
if [ ! -x "${HUGO}" ]; then
  mkdir -p "${HUGO_DIR}"
  curl -fsSL "https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}/hugo_extended_${HUGO_VERSION}_linux-amd64.tar.gz" \
    | tar -xz -C "${HUGO_DIR}" hugo
fi

"${HUGO}" version
"${HUGO}" --gc --cleanDestinationDir
