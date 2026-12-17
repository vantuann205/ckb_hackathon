export type InvoiceStatus = 'OPEN' | 'ACCEPTED' | 'SETTLED' | 'CANCELLED' | 'EXPIRED';

export interface IHoldInvoiceAdapter {
  createHoldInvoice(amount: bigint, memo: string, expiresAt: Date): Promise<{
    paymentHash: string; paymentRequest: string; preimageCiphertext: Buffer;
  }>;
  createRegularInvoice?(amount: bigint, memo: string, expiresAt: Date): Promise<{
    paymentHash: string; paymentRequest: string;
  }>;
  getInvoiceStatus(paymentHash: string): Promise<InvoiceStatus | null>;
  settleHoldInvoice(paymentHash: string, encryptedPreimage: Buffer): Promise<void>;
  cancelHoldInvoice(paymentHash: string): Promise<void>;
}

export interface ISettlementAdapter {
  anchorAuctionResult(
    auctionId: string,
    winnerBidId: string,
    sellerPayout: bigint,
    fee: bigint,
    sellerWalletAddress?: string,
  ): Promise<{ txHash: string; status: 'MOCK' | 'CKB'; paidOutShannons?: string; sellerAddress?: string }>;
  sendL1Transfer?(recipientAddress: string, amountShannons: bigint): Promise<{ txHash: string }>;
}
