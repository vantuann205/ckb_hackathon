import type { WebSocket } from 'ws';

export class RoomEvents {
  private rooms = new Map<string, Set<WebSocket>>();

  add(auctionId: string, socket: WebSocket) {
    const sockets = this.rooms.get(auctionId) ?? new Set<WebSocket>();
    sockets.add(socket);
    this.rooms.set(auctionId, sockets);
    socket.on('close', () => {
      sockets.delete(socket);
      if (!sockets.size) this.rooms.delete(auctionId);
    });
  }

  activeRoomIds(): string[] { return [...this.rooms.keys()]; }

  publish(auctionId: string, type: string, payload: Record<string, unknown> = {}) {
    const message = JSON.stringify({ type, auctionId, payload, at: new Date().toISOString() });
    for (const socket of this.rooms.get(auctionId) ?? []) {
      if (socket.readyState === socket.OPEN) socket.send(message);
    }
  }
}
