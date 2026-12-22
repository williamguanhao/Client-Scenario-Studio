#!/usr/bin/env bash
# Builds the single-file demo and opens it in your default browser. No server needed.
set -euo pipefail
cd "$(dirname "$0")"
node build.mjs
open "dist/client-scenario-studio.html"
