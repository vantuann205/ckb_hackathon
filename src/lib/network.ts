export type NetworkMode = 'testnet' | 'mainnet';

export type CoordinatorPeerInfo = {
  pubkey: string;
  peerId: string;
  nodeName: string;
  wsMultiaddr: string;
  minChannelFundingShannons: string;
};

export type NetworkInfo = {
  network: NetworkMode;
  fiberCurrency: 'Fibt' | 'Fibb' | 'Fibd';
  ckbRpcUrl: string;
  explorerBaseUrl: string;
  fiberMode: 'rpc' | 'mock';
  settlementMode: 'ckb' | 'mock';
  coordinator: CoordinatorPeerInfo | null;
};

export const DEFAULT_NETWORK: NetworkMode =
  process.env.NEXT_PUBLIC_CKB_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';

export const DEFAULT_NETWORK_INFO: NetworkInfo = {
  network: DEFAULT_NETWORK,
  fiberCurrency: DEFAULT_NETWORK === 'mainnet' ? 'Fibb' : 'Fibt',
  ckbRpcUrl: DEFAULT_NETWORK === 'mainnet' ? 'https://mainnet.ckb.dev/' : 'https://testnet.ckbapp.dev/',
  explorerBaseUrl:
    DEFAULT_NETWORK === 'mainnet' ? 'https://explorer.nervos.org' : 'https://pudge.explorer.nervos.org',
  fiberMode: 'mock',
  settlementMode: 'mock',
  coordinator: null,
};

export const DEFAULT_WSS_BOOTNODES: Record<NetworkMode, string[]> = {
  testnet: [
    '/dns4/thrall.fiber.channel/tcp/443/wss/p2p/Qmes1EBD4yNo9Ywkfe6eRw9tG1nVNGLDmMud1xJMsoYFKy',
    '/dns4/onyxia.fiber.channel/tcp/443/wss/p2p/QmdyQWjPtbK4NWWsvy8s69NGJaQULwgeQDT5ZpNDrTNaeV',
  ],
  mainnet: [],
};

export function explorerTxUrl(txHash: string, explorerBaseUrl = DEFAULT_NETWORK_INFO.explorerBaseUrl): string {
  return `${explorerBaseUrl.replace(/\/$/, '')}/transaction/${txHash}`;
}

export function explorerAddressUrl(address: string, explorerBaseUrl = DEFAULT_NETWORK_INFO.explorerBaseUrl): string {
  return `${explorerBaseUrl.replace(/\/$/, '')}/address/${address}`;
}
