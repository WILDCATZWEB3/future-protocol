#!/usr/bin/env bash
set -euo pipefail
echo "Initialize protocol via @future-protocol/sdk:"
echo "  client.initializeProtocol(treasuryPubkey, 50)"
echo "  client.initializeRegistry(1)"
echo "  client.registerStandard('FSA-1', 1, 'https://future-protocol.dev/schemas/fsa-1.schema.json')"
