// Farm plans: a playbook per protocol family, filled in from the protocol's own record.
//
// The family comes from DefiLlama's category, the chain from the protocol's chain list, the stake from its
// TVL tier and the holding window from how long it has run without a token. No protocol name is ever
// special-cased: the same function writes every plan, and every step carries its cost and its time.

export interface PlanInput {
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
}

export interface PlanStep {
  text: string;
  cost: string;
  time: string;
}

export type Family = 'dex' | 'lending' | 'stable' | 'staking' | 'bridge' | 'yield' | 'curator' | 'rwa' | 'derivs' | 'other';

export const FAMILY_LABEL: Record<Family, string> = {
  dex: 'Trading and liquidity',
  lending: 'Lending and credit',
  stable: 'Stablecoins and synthetics',
  staking: 'Staking and restaking',
  bridge: 'Bridges',
  yield: 'Yield and basis',
  curator: 'Vault curators',
  rwa: 'Real-world assets',
  derivs: 'Derivatives and prediction',
  other: 'Other',
};

const FAMILY_BY_CATEGORY: Record<string, Family> = {
  Dexs: 'dex',
  'Liquidity Manager': 'dex',
  Farm: 'dex',
  Launchpad: 'dex',
  Lending: 'lending',
  'Uncollateralized Lending': 'lending',
  'CDP Manager': 'lending',
  'Collateral Markets': 'lending',
  'Collateral Management': 'lending',
  CDP: 'stable',
  'Dual-Token Stablecoin': 'stable',
  'Algo-Stables': 'stable',
  'Stablecoin Wrapper': 'stable',
  'Stablecoin Issuer': 'stable',
  'Reserve Currency': 'stable',
  Synthetics: 'stable',
  'Liquid Staking': 'staking',
  'Staking Pool': 'staking',
  'Liquid Restaking': 'staking',
  Restaking: 'staking',
  'Restaked BTC': 'staking',
  'Anchor BTC': 'staking',
  'Decentralized BTC': 'staking',
  Bridge: 'bridge',
  'Canonical Bridge': 'bridge',
  'Cross Chain Bridge': 'bridge',
  Yield: 'yield',
  'Yield Aggregator': 'yield',
  'Leveraged Farming': 'yield',
  'Basis Trading': 'yield',
  Indexes: 'yield',
  'Options Vault': 'yield',
  CeDeFi: 'yield',
  'Risk Curators': 'curator',
  'Onchain Capital Allocator': 'curator',
  RWA: 'rwa',
  'OTC Marketplace': 'rwa',
  Derivatives: 'derivs',
  Options: 'derivs',
  'Interest Rate Derivatives': 'derivs',
  'Prediction Market': 'derivs',
};

export function familyOf(category: string | null): Family {
  return category === null ? 'other' : (FAMILY_BY_CATEGORY[category] ?? 'other');
}

/** A typical cost, in dollars, of one simple transaction (swap or deposit) on a chain; unknown chains use a middling figure. */
const GAS_USD: Record<string, number> = {
  Ethereum: 4,
  Solana: 0.02,
  Binance: 0.15,
  BSC: 0.15,
  Arbitrum: 0.2,
  Base: 0.06,
  Optimism: 0.1,
  OP: 0.1,
  Polygon: 0.03,
  Avalanche: 0.12,
  Tron: 1.5,
  Sui: 0.03,
  Aptos: 0.03,
  Hyperliquid: 0.05,
  Bitcoin: 3,
  Mantle: 0.05,
  Linea: 0.15,
  Scroll: 0.15,
  Blast: 0.08,
  Sonic: 0.03,
  Berachain: 0.05,
  Ton: 0.05,
};

export function gasUsd(chain: string): number {
  return GAS_USD[chain] ?? 0.4;
}

/** The chain to farm on: the cheapest of the protocol's own chains, so the weekly actions stay affordable. */
export function farmChain(chains: string[]): string {
  if (chains.length === 0) return 'its main chain';
  return [...chains].sort((a, b) => gasUsd(a) - gasUsd(b) || (a < b ? -1 : 1))[0]!;
}

/** The stake one account puts in, by the protocol's size: a bigger pool needs a bigger position to be counted. */
export function stakeUsd(tvl: number): number {
  if (tvl >= 1_000_000_000) return 500;
  if (tvl >= 300_000_000) return 300;
  if (tvl >= 100_000_000) return 200;
  if (tvl >= 50_000_000) return 150;
  return 100;
}

/** Days to keep the position open: the longer a protocol has gone without a token, the longer a window it may reward. */
export function holdDays(age: number | null): number {
  if (age === null) return 45;
  if (age < 120) return 75;
  if (age < 365) return 60;
  if (age < 900) return 45;
  return 30;
}

const money = (n: number): string => (n >= 100 ? `$${Math.round(n)}` : n >= 10 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(1)}` : `$${n.toFixed(2)}`);

/** Join a step's three parts into one string for board.json (the gate wants 20 to 600 characters). */
export function stepText(s: PlanStep): string {
  let t = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
  if (t.length > 600) t = `${t.slice(0, 596)}...`;
  return t;
}

/** The family's core action: what to put where. */
function core(f: Family, name: string, chain: string, stake: number): { text: string; extra: string; weekly: string } {
  switch (f) {
    case 'dex':
      return {
        text: `Add $${stake} of liquidity to ${name}'s deepest stablecoin or blue-chip pool on ${chain}, then make three swaps of $20 to $50 through its own interface.`,
        extra: `Keep one LP position and a trading history: both are the usual inputs of a trading-venue airdrop.`,
        weekly: `Swap once or twice through the app and rebalance the LP range if it drifts out of range.`,
      };
    case 'lending':
      return {
        text: `Supply $${stake} of a major stablecoin to ${name} on ${chain}, then borrow about 30% of it against that collateral and keep the debt open.`,
        extra: `Both supplied and borrowed balances count in most lending points, so use both and keep the health factor above 2.`,
        weekly: `Check the health factor, top up collateral if it falls under 2, and repay or re-borrow a small amount.`,
      };
    case 'stable':
      return {
        text: `Mint or buy about $${stake} of ${name}'s stable or synthetic asset on ${chain}, then put it into the protocol's own savings, stability or liquidity module.`,
        extra: `Time spent holding the asset inside the protocol's own module is what these programmes usually measure.`,
        weekly: `Check the asset's peg, claim or compound any native yield, and make one small mint or redeem.`,
      };
    case 'staking':
      return {
        text: `Stake $${stake} of the staking asset through ${name} on ${chain} and hold the receipt token in your own wallet.`,
        extra: `If the receipt token has a pool in the protocol's own app, deposit it there too, since extra-use balances often count double.`,
        weekly: `Check the receipt token's rate against the underlying asset and claim any native staking reward.`,
      };
    case 'bridge':
      return {
        text: `Bridge $${stake} of a major asset to ${chain} through ${name}, use it once in an app on the far side, then bridge $${Math.round(stake / 2)} back.`,
        extra: `Bridge programmes count distinct routes, volume and months of use, so make one trip each way and repeat monthly.`,
        weekly: `Do one small round trip, or at least one transfer on a second route, and keep every receipt.`,
      };
    case 'yield':
      return {
        text: `Deposit $${stake} of stablecoins or the vault's base asset into ${name}'s main vault on ${chain} and keep the share token.`,
        extra: `Hold the vault share for the whole window, since points are usually paid per day of balance rather than per deposit.`,
        weekly: `Check the vault's yield against a plain savings rate and add or withdraw a small amount.`,
      };
    case 'curator':
      return {
        text: `Deposit $${stake} of USDC into one of ${name}'s curated vaults on ${chain} and keep the vault shares.`,
        extra: `Curated vaults often route points from the lending markets they feed, so also read which market the vault allocates to.`,
        weekly: `Read the curator's allocation update, confirm the vault's markets are unchanged, and top up a little.`,
      };
    case 'rwa':
      return {
        text: `Buy or mint about $${stake} of ${name}'s yield-bearing asset on ${chain} after reading its eligibility terms, and hold it in your own wallet.`,
        extra: `These assets may be restricted by region or by identity checks, so stop if the terms exclude you.`,
        weekly: `Check the asset's yield accrual and redemption window, and hold the balance unchanged.`,
      };
    case 'derivs':
      return {
        text: `Deposit $${stake} of USDC as margin on ${name} on ${chain}, open two small, hedged positions and close them within the week.`,
        extra: `Derivatives programmes pay on volume and distinct active days, so keep position sizes tiny and avoid liquidation risk.`,
        weekly: `Open and close one small hedged position, and keep the margin ratio comfortably high.`,
      };
    default:
      return {
        text: `Use ${name} on ${chain} the way a normal customer would: deposit $${stake} or complete its main action once with that amount.`,
        extra: `With no clear rewards design, the aim is a clean, honest history of distinct days and actions.`,
        weekly: `Complete one core action in the app each week and note what it asks of you.`,
      };
  }
}

/**
 * One protocol's plan: seven steps, each with an action, what it costs and how long it takes. The plan reads
 * only the protocol's record and the model's output, never a list of names.
 */
export function buildPlan(p: PlanInput, rewardPer1k: number): PlanStep[] {
  const f = familyOf(p.category);
  const chain = farmChain(p.chains);
  const gas = gasUsd(chain);
  const stake = stakeUsd(p.tvl_usd);
  const hold = holdDays(p.age_days);
  const weeks = Math.max(4, Math.round(hold / 7));
  const c = core(f, p.name, chain, stake);
  const fast = (p.change_7d ?? 0) > 8;
  const ageNote = p.age_days === null ? 'its age is not recorded' : `it has run ${p.age_days} days without a token`;
  const total = stake + gas * (4 + weeks * 2);
  return [
    {
      text: `Check ${p.name} before you commit: confirm the site is the one linked from its own docs or social page, read whether it says anything about points or a token, and note that ${ageNote}.`,
      cost: 'nothing',
      time: '20 minutes',
    },
    {
      text: `Make a fresh wallet used only for this protocol, fund it with $${Math.round(stake * 1.1)} plus gas on ${chain}, and keep the seed phrase offline.`,
      cost: `${money(gas * 2)} to move funds in`,
      time: '15 minutes',
    },
    {
      text: c.text,
      cost: `$${stake} of capital, which stays yours, plus about ${money(gas * 3)} of gas`,
      time: '30 minutes',
    },
    {
      text: `${c.extra} ${fast ? 'Its TVL is growing quickly, so enter early in the window.' : 'Its TVL is steady, so there is no rush.'}`,
      cost: `about ${money(gas * 2)} of gas`,
      time: '10 minutes',
    },
    {
      text: `Keep the position open for ${hold} days. Every week: ${c.weekly}`,
      cost: `about ${money(gas * 2)} of gas a week, ${money(gas * 2 * weeks)} in total`,
      time: `10 minutes a week for ${weeks} weeks`,
    },
    {
      text: `Keep a log of the wallet, dates and transaction hashes, and watch the protocol's official channels for a points page or a snapshot date. Claim only through the link it publishes there, never from a message or a pop-up.`,
      cost: 'nothing, and never pay to claim',
      time: '5 minutes a week',
    },
    {
      text: `Unwind after the window or the snapshot, whichever is later. At the model's value the illustrative airdrop is about ${money(rewardPer1k)} for every $1,000 deposited, so your $${stake} may earn around ${money((rewardPer1k * stake) / 1000)}: farm it only if that beats about ${money(total)} of gas.`,
      cost: `about ${money(gas * 2)} to exit`,
      time: '15 minutes',
    },
  ];
}
