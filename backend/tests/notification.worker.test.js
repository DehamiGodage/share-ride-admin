import { EventEmitter } from 'node:events';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { Booking } from '../src/modules/rides/rides.model.js';
import { publishQueuedCancellations } from '../src/modules/rides/notification.worker.js';

const booking = { _id: 'booking', rideId: 'ride', bookingCode: 'BK-1', passengerId: 'passenger', driverId: 'driver', seats: 2, notificationsSent: [{ id: 'event-passenger', recipientId: 'passenger', event: 'booking.cancelled', status: 'queued', at: new Date() }] };
function mockChannel(unrouted = false) {
  vi.spyOn(Booking, 'find').mockReturnValue({ limit: () => ({ lean: async () => [booking] }) });
  vi.spyOn(Booking, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
  const channel = new EventEmitter();
  channel.publish = vi.fn((exchange, key, body, options) => {
    if (unrouted) channel.emit('return', { properties: { messageId: options.messageId } });
  });
  channel.waitForConfirms = vi.fn().mockResolvedValue(undefined);
  return channel;
}
afterEach(() => vi.restoreAllMocks());
describe('Cancellation notification delivery', () => {
  it('publishes the notification service event envelope and updates status only after confirmation', async () => {
    const channel = mockChannel();
    await publishQueuedCancellations(channel, 'rideshare.events');
    const event = JSON.parse(channel.publish.mock.calls[0][2]);
    expect(event).toMatchObject({ eventType: 'booking.cancelled', recipientUserId: 'passenger', data: { status: 'CANCELLED', requestedSeats: 2 } });
    expect(Booking.updateOne).toHaveBeenCalledWith(expect.anything(), { $set: { 'notificationsSent.$.status': 'published' } });
  });
  it('keeps unrouted events queued for retry', async () => {
    const channel = mockChannel(true);
    await expect(publishQueuedCancellations(channel, 'rideshare.events')).rejects.toThrow('Notification queue is unavailable');
    expect(Booking.updateOne).not.toHaveBeenCalled();
  });
});
