const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { WebSocket } = require('ws')
const { WebSocketReceiver, WebSocketReceiverConfig } = require('../../lib/receivers/websocket')
const { OpCode } = require('../../lib/constants')

const flush = () => new Promise(resolve => setImmediate(resolve))

// Deliberately separate close() from the close event so a heartbeat can
// fall in the gap, without relying on network timing.
function fixture(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const receiver = new WebSocketReceiver(new WebSocketReceiverConfig({ reconnectDelay: 100 }))
    const bot = { logger: { debug() {}, info() {}, warn() {}, error() {} } }
    const session = {
        sessionRecord: { seq: 7 },
        getBot: () => bot,
        updateSessionRecord(record) { Object.assign(this.sessionRecord, record) },
    }
    const sockets = []
    t.mock.method(receiver, 'connect', async () => {
        const socket = Object.assign(new EventEmitter(), {
            readyState: WebSocket.OPEN,
            sent: [],
            closes: [],
            send(data, callback) {
                const op = JSON.parse(data).op
                this.sent.push(op)
                if (op === OpCode.HEARTBEAT) this.writeCallback = callback
                else callback?.()
            },
            close(code) {
                this.readyState = WebSocket.CLOSING
                this.closes.push(code)
            },
            packet(op, t, d) { this.emit('message', JSON.stringify({ op, t, d })) },
        })
        sockets.push(socket)
        receiver.handler.ws = socket
        receiver.setupWebSocketConnection(socket)
    })
    return { receiver, session, sockets }
}

async function ready(t) {
    const { receiver, session, sockets } = fixture(t)
    await receiver.start(session)
    const [socket] = sockets
    socket.packet(OpCode.DISPATCH, 'READY', { user: {}, session_id: 'local' })
    assert.deepEqual(socket.sent, [OpCode.HEARTBEAT])
    return { receiver, session, socket, sockets }
}

test('gateway reconnect cancels both timers before close and resumes just once', async t => {
    const { receiver, socket, sockets } = await ready(t)
    const oldWrite = socket.writeCallback
    socket.packet(OpCode.RECONNECT)
    assert.deepEqual(socket.closes, [4009])
    assert.equal(receiver.heartbeatTimer, null)
    assert.equal(receiver.heartbeatTimeoutTimer, null)
    t.mock.timers.tick(50000)
    assert.deepEqual(socket.sent, [OpCode.HEARTBEAT])
    assert.deepEqual(socket.closes, [4009])
    assert.equal(sockets.length, 1)

    socket.emit('close', 4009, Buffer.alloc(0))
    t.mock.timers.tick(100)
    await flush()
    assert.equal(sockets.length, 2)
    const next = sockets[1]
    next.packet(OpCode.HELLO, null, { heartbeat_interval: 45000 })
    next.packet(OpCode.DISPATCH, 'RESUMED')
    next.packet(OpCode.HEARTBEAT_ACK)
    oldWrite(new Error('late failure on previous socket'))
    await flush()
    t.mock.timers.tick(45000)
    assert.deepEqual(next.sent, [OpCode.RESUME, OpCode.HEARTBEAT, OpCode.HEARTBEAT])
    assert.deepEqual(next.closes, [])
})

for (const cause of ['peer closing', 'invalid session', 'heartbeat timeout']) {
    test(cause + ' stops further heartbeats while waiting for close', async t => {
        const { receiver, socket } = await ready(t)
        if (cause === 'peer closing') {
            socket.packet(OpCode.HEARTBEAT_ACK)
            socket.readyState = WebSocket.CLOSING
        } else if (cause === 'invalid session') {
            socket.packet(OpCode.INVALID_SESSION)
        }
        t.mock.timers.tick(50000)
        await flush()
        assert.deepEqual(socket.sent, [OpCode.HEARTBEAT])
        assert.deepEqual(socket.closes, cause === 'peer closing' ? [] : [4000])
        assert.equal(receiver.heartbeatTimer, null)
        assert.equal(receiver.heartbeatTimeoutTimer, null)
    })
}

for (const failure of ['throw', 'callback']) {
    test('heartbeat write failure via ' + failure + ' closes the socket without an unhandled rejection', async t => {
        const { receiver, socket } = await ready(t)
        socket.packet(OpCode.HEARTBEAT_ACK)
        socket.send = (_, callback) => {
            const error = new Error('write failed')
            if (failure === 'throw') throw error
            queueMicrotask(() => callback?.(error))
        }
        t.mock.timers.tick(45000)
        await flush()
        assert.deepEqual(socket.closes, [4000])
        assert.equal(receiver.heartbeatTimer, null)
        assert.equal(receiver.heartbeatTimeoutTimer, null)
    })
}
