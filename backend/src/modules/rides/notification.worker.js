import amqp from 'amqplib';
import { Booking } from './rides.model.js';

const INTERVAL_MS = 15000;

// The notification consumer deduplicates eventId / recipientUserId, so retrying
// a confirmed publish after an interrupted database update is safe.
export async function publishQueuedCancellations(channel, exchange) {
  const bookings = await Booking.find({ notificationsSent: { $elemMatch: { event: 'booking.cancelled', status: 'queued' } } }).limit(100).lean();
  for (const booking of bookings) {
    for (const notice of booking.notificationsSent || []) {
      if (notice.event !== 'booking.cancelled' || notice.status !== 'queued' || !notice.recipientId) continue;
      const event = {
        eventId: notice.id, eventType: 'booking.cancelled', timestamp: new Date(notice.at).toISOString(),
        recipientUserId: notice.recipientId, title: 'Booking cancelled', body: `Booking ${booking.bookingCode} has been cancelled by an administrator.`,
        data: { bookingId: String(booking._id), rideId: String(booking.rideId), passengerId: booking.passengerId, driverId: booking.driverId, requestedSeats: booking.seats, status: 'CANCELLED' },
      };
      let unrouted = false;
      const onReturn = message => { if (message.properties.messageId === event.eventId) unrouted = true; };
      channel.on('return', onReturn);
      try {
        channel.publish(exchange, event.eventType, Buffer.from(JSON.stringify(event)), { persistent: true, mandatory: true, messageId: event.eventId });
        await channel.waitForConfirms();
      } finally {
        channel.off('return', onReturn);
      }
      if (unrouted) throw new Error('Notification queue is unavailable.');
      await Booking.updateOne({ _id: booking._id, notificationsSent: { $elemMatch: { id: notice.id, status: 'queued' } } }, { $set: { 'notificationsSent.$.status': 'published' } });
    }
  }
}

export function startCancellationNotifications() {
  const url = process.env.RABBITMQ_URL;
  if (!url) return () => {};
  const exchange = process.env.RABBITMQ_EXCHANGE || 'rideshare.events';
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    let connection;
    try {
      connection = await amqp.connect(url, { timeout: 5000 });
      connection.on('error', () => {});
      const channel = await connection.createConfirmChannel();
      channel.on('error', () => {});
      await channel.assertExchange(exchange, 'topic', { durable: true });
      await publishQueuedCancellations(channel, exchange);
    } catch (error) {
      console.warn('[notifications] Cancellation delivery pending:', error.code || error.name);
    } finally {
      if (connection) await connection.close().catch(() => {});
      running = false;
    }
  }
  const timer = setInterval(tick, INTERVAL_MS);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
