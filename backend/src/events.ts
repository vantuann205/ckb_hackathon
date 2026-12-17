import type { WebSocket } from 'ws';

const MAX_SOCKETS_PER_ROOM = 500;

export class RoomEvents {
  private rooms = new Map<string, Set<WebSocket>>();

  add(auctionId: string, socket: WebSocket) {
    const sockets = this.rooms.get(auctionId) ?? new Set<WebSocket>();
    if (sockets.size >= MAX_SOCKETS_PER_ROOM) {
      socket.close(1013, 'Room connection limit reached');
      return;
    }
    sockets.add(socket);
    this.rooms.set(auctionId, sockets);
    const cleanup = () => {
      sockets.delete(socket);
      if (!sockets.size) this.rooms.delete(auctionId);
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }

  activeRoomIds(): string[] { return [...this.rooms.keys()]; }

  publish(auctionId: string, type: string, payload: Record<string, unknown> = {}) {
    const sockets = this.rooms.get(auctionId);
    if (!sockets?.size) return;
    const message = JSON.stringify({ type, auctionId, payload, at: new Date().toISOString() });
    for (const socket of sockets) {
      if (socket.readyState === socket.OPEN) {
        socket.send(message);
      } else if (socket.readyState === socket.CLOSING || socket.readyState === socket.CLOSED) {
        sockets.delete(socket);
      }
    }
    if (!sockets.size) this.rooms.delete(auctionId);
  }
}
