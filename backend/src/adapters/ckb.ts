import { ccc } from '@ckb-ccc/core';
import type { ISettlementAdapter } from './interfaces.js';

export class CkbSettlementAdapter implements ISettlementAdapter {
  constructor(
    private privateKey: string,
    private network: 'testnet' | 'mainnet',
  ) {}

  async anchorAuctionResult(auctionId: string, winnerBidId: string,
    sellerPayout: bigint, fee: bigint) {
    const owner = this.network === 'mainnet'
      ? ccc.ClientPublicMainnet.open()
      : ccc.ClientPublicTestnet.open();
    try {
      const key = this.privateKey.startsWith('0x') ? this.privateKey : `0x${this.privateKey}`;
      const signer = new ccc.SignerCkbPrivateKey(owner.value, key);
      const address = await signer.getRecommendedAddressObj();
      const memo = `bidlock:${auctionId}:${winnerBidId}:${sellerPayout}:${fee}`;
      const tx = ccc.Transaction.from({
        outputs: [{ lock: address.script }],
        outputsData: [ccc.bytesFrom(memo, 'utf8')],
      });
      await tx.completeInputsByCapacity(signer);
      await tx.completeFeeBy(signer);
      const txHash = await signer.sendTransaction(tx);
      return { txHash, status: 'CKB' as const };
    } finally {
      await owner.dispose();
    }
  }
}
