const { Server } = require('socket.io');
const config = require('../config/env');
const { sessionUserId } = require('../middleware/auth');

let io = null;

function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: config.corsOrigin, credentials: true } });

  io.use(async (socket, next) => {
    try {
      socket.userId = await sessionUserId(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.userId}`);
  });

  return io;
}

function emitToUser(userId, event, payload) {
  if (io && userId) io.to(`user:${userId}`).emit(event, payload);
}

/** True while the user has the app open. */
function isConnected(userId) {
  return !!io?.sockets.adapter.rooms.has(`user:${userId}`);
}

module.exports = { initRealtime, emitToUser, isConnected };
