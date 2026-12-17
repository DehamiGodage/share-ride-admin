
import { StatusChip } from '../../../shared/components';

const rides = [
  {
    id: 'RIDE-001',
    driver: 'Driver A',
    route: 'Colombo → Kandy',
    departure: '09:00 AM',
    bookings: '3 / 4',
    status: 'confirmed',
  },
  {
    id: 'RIDE-002',
    driver: 'Driver B',
    route: 'Jaffna → Colombo',
    departure: '10:30 AM',
    bookings: '2 / 3',
    status: 'pending',
  },
  {
    id: 'RIDE-003',
    driver: 'Driver C',
    route: 'Colombo → Galle',
    departure: '12:00 PM',
    bookings: '4 / 4',
    status: 'confirmed',
  },
  {
    id: 'RIDE-004',
    driver: 'Driver D',
    route: 'Kandy → Nuwara Eliya',
    departure: '01:30 PM',
    bookings: '1 / 4',
    status: 'pending',
  },
];

export default function UpcomingRides() {
  return (
    <div className="ops-table-wrap">
      <table className="ops-table">
        <thead>
          <tr>
            <th>Ride ID</th>
            <th>Driver</th>
            <th>Route</th>
            <th>Departure</th>
            <th>Bookings</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {rides.map((ride) => (
            <tr key={ride.id}>
              <td>{ride.id}</td>
              <td>{ride.driver}</td>
              <td>{ride.route}</td>
              <td>{ride.departure}</td>
              <td>{ride.bookings}</td>
              <td>
                <StatusChip
                    entity="ride"
                    status={ride.status}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
