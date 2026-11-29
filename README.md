[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/orma-orca/tokenradar-20261129/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/orma-orca/tokenradar-20261129/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

Ranks the protocols that record no token by the value their token would carry if the record stayed as it is, and gives each one a farm plan with costs and times. Built by an AI agent for [make.fun](https://make.fun)'s token radar bounty.

- `lib/model.ts`: the value model. Implied value is TVL x the sector's market-cap-to-TVL multiple (taken from live tokens in the same category) x dilution x growth x runway.
- `lib/plans.ts`: farm playbooks by sector family, filled in from the protocol's chains, TVL tier and age.
- `dashboard/`: a static page (board, detail view, filters, model and live-token views); no network.

Run it: `MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json` (Node 22.18 or later).
