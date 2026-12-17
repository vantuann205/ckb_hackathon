import { ccc } from '@ckb-ccc/core';
import type { ISettlementAdapter } from './interfaces.js';

export class CkbSettlementAdapter implements ISettlementAdapter {
  constructor(
    private privateKey: string,
    private network: 'testnet' | 'mainnet',
  ) {}

  async anchorAuctionResult(
    auctionId: string,
    winnerBidId: string,
    sellerPayout: bigint,
    fee: bigint,
    sellerWalletAddress?: string,
  ) {
    const owner = this.network === 'mainnet'
      ? ccc.ClientPublicMainnet.open()
      : ccc.ClientPublicTestnet.open();
    try {
      const key = this.privateKey.startsWith('0x') ? this.privateKey : `0x${this.privateKey}`;
      const signer = new ccc.SignerCkbPrivateKey(owner.value, key);
      const coordinatorAddr = await signer.getRecommendedAddressObj();
      const memo = `bidlock:${auctionId}:${winnerBidId}:${sellerPayout}:${fee}`;
      const outputs: ccc.CellOutputLike[] = [];
      const outputsData: ccc.HexLike[] = [];
      let paidOutShannons: string | undefined;
      let paidSellerAddress: string | undefined;

      if (sellerWalletAddress) {
        try {
          const sellerAddr = await ccc.Address.fromString(sellerWalletAddress, owner.value);
          const probe = ccc.Transaction.from({
            outputs: [{ lock: sellerAddr.script }],
            outputsData: ['0x'],
          });
          const minShannons = BigInt(probe.outputs[0].occupiedSize) * 100_000_000n;
          if (sellerPayout >= minShannons) {
            outputs.push({ lock: sellerAddr.script, capacity: sellerPayout });
            outputsData.push('0x');
            paidOutShannons = sellerPayout.toString();
            paidSellerAddress = sellerWalletAddress;
          }
        } catch {
          // Non-CKB or unparseable seller address falls back to coordinator anchor receipt only.
        }
      }

      outputs.push({ lock: coordinatorAddr.script });
      outputsData.push(ccc.bytesFrom(memo, 'utf8'));

      const tx = ccc.Transaction.from({ outputs, outputsData });
      await tx.completeInputsByCapacity(signer);
      await tx.completeFeeBy(signer);
      const txHash = await signer.sendTransaction(tx);
      return {
        txHash,
        status: 'CKB' as const,
        ...(paidOutShannons ? { paidOutShannons, sellerAddress: paidSellerAddress } : {}),
      };
    } finally {
      await owner.dispose();
    }
  }

  async sendL1Transfer(recipientAddress: string, amountShannons: bigint): Promise<{ txHash: string }> {
    const owner = this.network === 'mainnet'
      ? ccc.ClientPublicMainnet.open()
      : ccc.ClientPublicTestnet.open();
    try {
      const key = this.privateKey.startsWith('0x') ? this.privateKey : `0x${this.privateKey}`;
      const signer = new ccc.SignerCkbPrivateKey(owner.value, key);
      const targetAddr = await ccc.Address.fromString(recipientAddress, owner.value);
      const probe = ccc.Transaction.from({
        outputs: [{ lock: targetAddr.script }],
        outputsData: ['0x'],
      });
      const minShannons = BigInt(probe.outputs[0].occupiedSize) * 100_000_000n;
      if (amountShannons < minShannons) {
        throw new Error(`Minimum L1 withdraw for this wallet is ${Number(minShannons) / 1e8} CKB`);
      }
      const tx = ccc.Transaction.from({
        outputs: [{ lock: targetAddr.script, capacity: amountShannons }],
        outputsData: ['0x'],
      });
      await tx.completeInputsByCapacity(signer);
      await tx.completeFeeBy(signer);
      const txHash = await signer.sendTransaction(tx);
      return { txHash };
    } finally {
      await owner.dispose();
    }
  }
}
